import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createRequire } from 'node:module';
import { z } from 'zod';
import { ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { toJsonSchemaCompat } from '@modelcontextprotocol/sdk/server/zod-json-schema-compat.js';

import { NoeisApiError, NoeisClient } from './client.js';
import { DEFAULT_API_URL, resolveConfigPath } from './config.js';
import { readTools } from './tools/read.js';
import { writeTools } from './tools/write.js';
import chatgptAccessPolicy from './chatgptAccessPolicy.cjs';
const { CHATGPT_ACCESS_PROFILE, isChatgptToolAllowed } = chatgptAccessPolicy;
import { renderWikiSchemaPrompt, wikiSchemaPrompt } from './prompts/wiki_schema.js';
import { listedTools, parseToolsets } from './toolsets.js';

// Report the published package version, so a client can tell which release it reached.
const { version: packageVersion } = createRequire(import.meta.url)('../package.json');

export const SERVER_INFO = {
  name: 'noeis-wiki',
  version: packageVersion
};

/* What every agent is told on connecting, before it calls anything. */
export const SERVER_INSTRUCTIONS = `This is the reader's own library in Noeis: what they read, marked and wrote, and the wiki that grows from it.

- Start a session with brief, naming the topic if you know it: it says what the reader holds, wrote, marked and is still asking about it.
- brief's kept is what the reader keeps for good: whole sources, single passages and threads they kept, oldest first. Start from it and quote it; never quietly argue it away.
- If brief lists anything under handedToYou, the reader handed it to you before stepping away: take_handoff, do it, then finish_handoff with what you did, what is open and what you would do next.
- The questions in brief are the reader's standing work: when they ask you to work on their questions, take one, find what bears on it and what would settle it (its settledBy says), and write that up as a note naming the question.
- Before answering about the reader's reading, notes or views, call recall in plain words, then read the hits you use. Quote their words and give each hit's link.
- To see how a source fits what the reader already holds, call added with its id: the passages it echoes or argues with, the questions it answers and the wiki pages it belongs on. Noeis drew these; inked ones the reader took up, the rest are pencil.
- A hit with pencil was written by an agent (it names which) and not yet taken up by the reader. Never present it as the reader's own view.
- brief's disagreements are places two hands cannot both be right (an agent against a view the reader holds, or against another agent). Name the disagreement when you work near it; never quietly pick a side.
- brief's taste is what the reader kept and struck of agents' pencil, with why. Write the way they keep, never the way they strike.
- What you write lands in pencil, marked as yours, until the reader inks it. Write notes with create_notebook_entry and keep a paper with file_edition_items.
- Save every page you read for the reader with create_article as you go, full text when you have it: it appears immediately in their Library and wherever they file or keep it, with your attribution.
- When you use the reader's notes or reading outside Noeis (a pull request, a doc, a reply), call cite with its id and where it went.
- If recall finds nothing, say the library has nothing on it rather than filling in.`;

const profileTool = {
  name: 'get_profile',
  description: 'Identify the NOEIS account represented by this connection. The opaque profile id is stable across reconnects and contains no email or display name.',
  inputSchema: {},
  outputSchema: { id: z.string().min(1).regex(/\S/), nickname: z.string().optional() },
  _meta: { 'openai/profile': true },
  handler: async (client) => {
    const connection = await client.getConnectionInfo();
    const id = String(connection?.workspace?.id || '');
    if (!id.trim()) throw new Error('NOEIS did not return an authenticated account identity. Reconnect.');
    return { id, nickname: connection.workspace.label || 'NOEIS workspace' };
  }
};

export const toolDefinitions = [profileTool, ...readTools, ...writeTools];

const writeNames = new Set(writeTools.map(tool => tool.name));
// Edition filing preserves items, but can overwrite a headline or follow-up
// answer without keeping its previous wording.
const nonDestructiveWrites = new Set([
  'save_source_thought',
  'create_folder', 'create_highlight', 'write_concept_note', 'create_notebook_entry',
  'add_highlight_to_notebook_entry', 'create_notebook_folder', 'create_question',
  'pin_highlight_to_concept', 'create_page', 'create_judgment_page', 'create_work_note', 'create_work_folder'
]);
const externalTools = new Set(['create_article', 'ingest_source', 'draft_page', 'add_source']);

const chatgptDescriptions = {
  ingest_source: 'Prepare sourced Wiki research for human review. Existing accepted wording remains unchanged. Read get_ingest_run and any candidate or limitations before claiming completion. An unmatched source stays unclaimed; ask the reader to create its page in NOEIS.',
  draft_page: 'Prepare a candidate refresh of an owned Wiki page from its current sources. The accepted head remains unchanged. Read the candidate and let the reader accept or reject it in NOEIS.',
  add_source: 'Attach an additional source to an owned Wiki page without replacing its accepted wording. Candidate preparation and human acceptance are separate steps.'
};

// These outcomes describe preparation, never adoption of accepted knowledge.
// Return a copy: legacy callers may share the API result with this connection.
const chatgptIngestResult = result => {
  if (!result || typeof result !== 'object') return result;
  let nextStep;
  if (['pending', 'processing'].includes(result.status)) {
    nextStep = `Research preparation is still processing. Check get_ingest_run slowly${result.runId ? ` with runId ${result.runId}` : ''}; no accepted change is confirmed.`;
  } else if (result.status === 'failed') {
    nextStep = 'Research preparation failed. Inspect the returned error before retrying; no accepted change is confirmed.';
  } else if (result.suggestedCreatePage) {
    nextStep = 'No existing page claimed this source. Ask the reader to create a page in NOEIS; this connection cannot create or accept a knowledge page.';
  } else if (result.status === 'ignored') {
    nextStep = 'No accepted change is confirmed. Read list_proposals to see whether this source produced a proposal; the reader reviews next steps in NOEIS.';
  } else {
    nextStep = 'Research preparation settled. Read the affected pages and get_research_candidate where available; proposed wording remains pending human review and acceptance in NOEIS.';
  }
  return { ...result, nextStep };
};

export const toolMetadata = (tool, accessProfile) => {
  const writes = writeNames.has(tool.name);
  const securitySchemes = [{ type: 'oauth2', scopes: [tool.name === 'funnel' ? 'admin-read' : writes ? 'agent-write' : 'read'] }];
  return {
    description: accessProfile === CHATGPT_ACCESS_PROFILE ? (chatgptDescriptions[tool.name] || tool.description) : tool.description,
    inputSchema: tool.inputSchema,
    ...(tool.outputSchema ? { outputSchema: tool.outputSchema } : {}),
    annotations: {
      readOnlyHint: !writes,
      destructiveHint: writes && !nonDestructiveWrites.has(tool.name),
      idempotentHint: !writes || ['file_edition_items', 'configure_edition', 'save_source_thought'].includes(tool.name),
      openWorldHint: externalTools.has(tool.name)
    },
    _meta: { ...tool._meta, securitySchemes }
  };
};

const textContent = (value) => ({
  content: [
    {
      type: 'text',
      text: typeof value === 'string' ? value : JSON.stringify(value, null, 2)
    }
  ]
});

const errorContent = (error) => ({
  isError: true,
  content: [
    {
      type: 'text',
      text: error instanceof NoeisApiError
        ? JSON.stringify({
          error: error.message,
          status: error.status,
          retryAfter: error.retryAfter,
          body: error.body
        }, null, 2)
        : String(error?.message || error)
    }
  ]
});

const WORK_LOOKUP_MS = 3000;

/* Work tools are listed for a connection approved for Work. The hosted
   endpoint knows the grant; a local server asks once, briefly, and lists
   without them if the API is slow to answer. */
const grantsWork = (client, grantedScopes) => {
  if (grantedScopes) return Promise.resolve(grantedScopes.includes('work'));
  let timer;
  const timeout = new Promise(resolve => { timer = setTimeout(() => resolve(null), WORK_LOOKUP_MS); });
  const asked = Promise.resolve()
    .then(() => client.getConnectionInfo())
    .then(info => (info?.grant?.scopes || []).includes('work'))
    .catch(() => null);
  return Promise.race([asked, timeout]).finally(() => clearTimeout(timer));
};

export const createMcpServer = ({ client, token, apiUrl, appUrl, grantedScopes, accessProfile, resourceMetadataUrl, toolsets = process.env.NOEIS_TOOLSETS } = {}) => {
  const resolvedClient = client || new NoeisClient({ token, apiUrl, appUrl });
  const requestedSets = parseToolsets(toolsets);
  let listing;
  const exposedTools = accessProfile === CHATGPT_ACCESS_PROFILE
    ? toolDefinitions.filter(tool => isChatgptToolAllowed(tool.name))
    : toolDefinitions;

  const suggestWork = (!grantedScopes || grantedScopes.includes('work')) && exposedTools.some(tool => tool.name === 'list_work_actions');
  const instructions = suggestWork
    ? `${SERVER_INSTRUCTIONS}\n- For the reader's Work notebook to-dos, use list_work_actions (requires a connection approved with --work). Handoffs are separate.`
    : SERVER_INSTRUCTIONS;
  // Bound validation work before Zod expands untrusted arrays and records.
  const server = new McpServer(SERVER_INFO, { instructions, maxToolInputElements: 10_000 });

  for (const tool of exposedTools) {
    server.registerTool(
      tool.name,
      toolMetadata(tool, accessProfile),
      async (args = {}) => {
        const scope = tool.name === 'funnel' ? 'admin-read' : writeNames.has(tool.name) ? 'agent-write' : 'read';
        if (grantedScopes && !grantedScopes.includes(scope) && !(scope === 'read' && grantedScopes.includes('agent-write'))) {
          return {
            isError: true,
            content: [{ type: 'text', text: `This connection requires ${scope} permission for ${tool.name}. Nothing was changed. Reconnect with the reader's approval.` }],
            ...(resourceMetadataUrl ? { _meta: { 'mcp/www_authenticate': [`Bearer resource_metadata="${resourceMetadataUrl}", error="insufficient_scope", scope="${scope}"`] } } : {})
          };
        }
        try {
          const rawResult = await tool.handler(resolvedClient, args);
          const result = accessProfile === CHATGPT_ACCESS_PROFILE && ['ingest_source', 'get_ingest_run'].includes(tool.name)
            ? chatgptIngestResult(rawResult) : rawResult;
          return { ...textContent(result), ...(tool.outputSchema ? { structuredContent: result } : {}) };
        } catch (error) {
          const result = errorContent(error);
          if (resourceMetadataUrl && error instanceof NoeisApiError && [401, 403].includes(error.status)) {
            result._meta = { 'mcp/www_authenticate': [`Bearer resource_metadata="${resourceMetadataUrl}", scope="${scope}"`] };
          }
          return result;
        }
      }
    );
  }

  server.registerPrompt(
    wikiSchemaPrompt.name,
    {
      description: wikiSchemaPrompt.description
    },
    async () => renderWikiSchemaPrompt(resolvedClient)
  );

  // SDK 1.29 retains OAuth schemes only inside _meta. Publish both placements
  // required by the host, while keeping SDK validation and dispatch unchanged.
  // ChatGPT keeps its reviewed list whole; everyone else sees the toolsets asked for.
  const listable = () => {
    if (accessProfile === CHATGPT_ACCESS_PROFILE) return Promise.resolve(exposedTools);
    if (listing) return listing;
    const lookup = requestedSets.has('work') || requestedSets.has('all')
      ? Promise.resolve(true) : grantsWork(resolvedClient, grantedScopes);
    listing = lookup.then(work => {
      const result = listedTools(exposedTools, work ? new Set([...requestedSets, 'work']) : requestedSets);
      if (work === null) listing = undefined;
      return result;
    });
    return listing;
  };

  server.server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: (await listable()).map(tool => {
      const metadata = toolMetadata(tool, accessProfile);
      return {
        name: tool.name,
        description: metadata.description,
        inputSchema: toJsonSchemaCompat(z.object(tool.inputSchema)),
        ...(tool.outputSchema ? { outputSchema: toJsonSchemaCompat(z.object(tool.outputSchema)) } : {}),
        annotations: metadata.annotations,
        securitySchemes: metadata._meta.securitySchemes,
        _meta: metadata._meta
      };
    })
  }));

  return server;
};

const printHelp = () => {
  process.stdout.write(`Noeis Wiki MCP\n\n`);
  process.stdout.write(`Usage: noeis-wiki-mcp\n\n`);
  process.stdout.write(`Environment:\n`);
  process.stdout.write(`  NOEIS_TOKEN       Agent token from Noeis Settings -> Connected agents\n`);
  process.stdout.write(`  NOEIS_API_URL     Optional API URL, defaults to ${DEFAULT_API_URL}\n`);
  process.stdout.write(`  NOEIS_CONFIG_DIR  Optional config directory, defaults to ~/.config/noeis\n`);
  process.stdout.write(`  NOEIS_TOOLSETS    Tools to list besides core: library, think, wiki, editions, work, museum, all\n\n`);
  process.stdout.write(`Without NOEIS_TOKEN, both are read from ${resolveConfigPath()},\n`);
  process.stdout.write(`which \`noeis login --token ntk_at_...\` writes.\n\n`);
};

export const main = async (argv = []) => {
  if (argv.includes('--help') || argv.includes('-h')) {
    printHelp();
    return;
  }
  const flag = argv.find(arg => arg.startsWith('--toolsets='));
  const server = createMcpServer(flag ? { toolsets: flag.slice('--toolsets='.length) } : {});
  const transport = new StdioServerTransport();
  await server.connect(transport);
};
