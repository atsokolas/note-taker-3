const Anthropic = require('@anthropic-ai/sdk');

// Claude, called directly. The rest of the text client speaks the chat
// completions shape, so this file translates a request into the Messages API
// and the answer back, and nothing above it has to know which upstream spoke.

const DEFAULT_ANTHROPIC_TEXT_MODEL = 'claude-sonnet-5';

let cached = { token: '', client: null };
const clientFor = (token) => {
  if (cached.token !== token) cached = { token, client: new Anthropic({ apiKey: token, maxRetries: 1 }) };
  return cached.client;
};

const parseArguments = (value) => {
  try {
    return JSON.parse(value || '{}');
  } catch (_error) {
    return {};
  }
};

// An image travels in the chat completions shape as a data URL; Claude takes
// the same bytes as base64 with their media type.
const DATA_URL = /^data:([^;,]+);base64,(.+)$/s;
const contentFor = content => (Array.isArray(content) ? content.map((part) => {
  const image = part?.type === 'image_url' && DATA_URL.exec(part.image_url?.url || '');
  return image ? { type: 'image', source: { type: 'base64', media_type: image[1], data: image[2] } } : part;
}) : content);

// System turns become the system prompt; an assistant turn's tool calls become
// tool_use blocks; a tool turn becomes the tool_result that answers it by id.
const toMessagesRequest = (messages = []) => ({
  system: messages.filter(message => message.role === 'system').map(message => message.content).join('\n\n'),
  messages: messages.filter(message => message.role !== 'system').map((message) => {
    if (message.role === 'tool') {
      return { role: 'user', content: [{ type: 'tool_result', tool_use_id: message.tool_call_id, content: message.content }] };
    }
    if (message.tool_calls) {
      return {
        role: 'assistant',
        content: [
          ...(message.content ? [{ type: 'text', text: message.content }] : []),
          ...message.tool_calls.map(call => ({
            type: 'tool_use',
            id: call.id,
            name: call.function?.name,
            input: parseArguments(call.function?.arguments)
          }))
        ]
      };
    }
    return { role: message.role, content: contentFor(message.content) };
  })
});

const toolsFor = (tools = []) => tools.map(({ function: fn }) => ({
  name: fn.name,
  description: fn.description || '',
  input_schema: fn.parameters || { type: 'object', properties: {} }
}));

const toolChoiceFor = (choice) => {
  if (!choice) return undefined;
  if (choice.function?.name) return { type: 'tool', name: choice.function.name };
  return { type: choice === 'required' ? 'any' : choice };
};

// Every stop that is an answer, whole or cut at a limit. Anything else (a
// refusal, a failed schema, a stop reason newer than this file) is not one.
const FINISH_REASONS = {
  end_turn: 'stop',
  stop_sequence: 'stop',
  max_tokens: 'length',
  model_context_window_exceeded: 'length',
  tool_use: 'tool_calls'
};

const toChatCompletion = (message) => {
  const text = message.content.filter(block => block.type === 'text').map(block => block.text).join('');
  const toolCalls = message.content.filter(block => block.type === 'tool_use').map(block => ({
    id: block.id,
    type: 'function',
    function: { name: block.name, arguments: JSON.stringify(block.input || {}) }
  }));
  return {
    id: message.id,
    model: message.model,
    choices: [{
      message: { role: 'assistant', content: text, ...(toolCalls.length ? { tool_calls: toolCalls } : {}) },
      finish_reason: FINISH_REASONS[message.stop_reason]
    }],
    usage: message.usage
  };
};

// Sampling and reasoning hints are left behind: current Claude models refuse
// temperature. Thinking stays off, so the token caps each route sets go to the
// answer, until ANTHROPIC_EFFORT is set: then Claude thinks at that effort.
// Models from Sonnet 5.6 on cannot turn thinking off and need it set.
// Streamed and collected so long drafts never hit a response timeout. The
// cache breakpoint follows the last block, so each step of a tool loop reads
// the turns before it from cache instead of paying for them again.
const thinkingFor = (effort = String(process.env.ANTHROPIC_EFFORT || '').trim()) => (effort
  ? { thinking: { type: 'adaptive' }, output_config: { effort } }
  : { thinking: { type: 'disabled' } });

const requestAnthropic = async ({ token, model, timeoutMs, payload = {}, signal }) => {
  const tools = Array.isArray(payload.tools) && payload.tools.length ? toolsFor(payload.tools) : null;
  const { system, messages } = toMessagesRequest(payload.messages);
  try {
    const message = await clientFor(token).messages.stream({
      model,
      max_tokens: payload.max_tokens || 1024,
      cache_control: { type: 'ephemeral' },
      ...(system ? { system } : {}),
      messages,
      ...thinkingFor(),
      ...(tools ? { tools, tool_choice: toolChoiceFor(payload.tool_choice) || { type: 'auto' } } : {})
    }, { signal, timeout: timeoutMs }).finalMessage();
    // These arrive as a 200, sometimes after partial text.
    if (!FINISH_REASONS[message.stop_reason]) throw Object.assign(new Error(`Claude stopped without an answer (${message.stop_reason}).`), { status: 502 });
    return { body: toChatCompletion(message), model, provider: '' };
  } catch (error) {
    const aborted = signal?.aborted || error instanceof Anthropic.APIUserAbortError;
    const status = aborted ? 499 : error instanceof Anthropic.APIConnectionTimeoutError ? 504 : Number(error?.status) || 502;
    const detail = String(error?.error?.error?.message || error?.message || 'anthropic request failed');
    const failure = new Error(detail);
    failure.status = status;
    failure.payload = { error: status === 429 ? 'RATE_LIMITED' : 'UPSTREAM_FAILED', detail, message: detail, provider: '', model, upstream: 'anthropic' };
    throw failure;
  }
};

/* The open web, asked once: Claude's web search tool, one search, and the
   pages it found (title, address, age), never its prose. A search that
   fails or finds nothing is an empty list. */
const WORLD_RESULTS = 3;
const searchWeb = async ({ token, model, query }) => {
  const message = await clientFor(token).messages.create({
    model,
    max_tokens: 1024,
    output_config: { effort: 'low' },
    tools: [{ type: 'web_search_20260209', name: 'web_search', max_uses: 1 }],
    messages: [{ role: 'user', content: `Search the web once for: ${query}\nThen reply with one word: done.` }]
  }, { timeout: 30000 });
  return message.content
    .filter(block => block.type === 'web_search_tool_result' && Array.isArray(block.content))
    .flatMap(block => block.content)
    .filter(result => result.type === 'web_search_result' && /^https?:\/\//.test(result.url || ''))
    .slice(0, WORLD_RESULTS)
    .map(({ title, url, page_age: age }) => ({ title: title || url, url, age: age || '' }));
};

module.exports = {
  DEFAULT_ANTHROPIC_TEXT_MODEL,
  requestAnthropic,
  searchWeb,
  __testables: { toMessagesRequest, toChatCompletion, toolChoiceFor }
};
