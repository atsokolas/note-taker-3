import { createHash, randomUUID } from 'node:crypto';
import { DEFAULT_API_URL, resolveAuth } from './config.js';

export { DEFAULT_API_URL };

const trimTrailingSlash = (value = '') => String(value || '').replace(/\/+$/g, '');

const INGEST_WAIT_MS = 20000;
const INGEST_POLL_MS = 1000;
const UNSETTLED_INGEST_STATUSES = new Set(['pending', 'processing']);

/* What the run leaves undone, in the caller's own vocabulary. A URL or pasted
   text can never auto-create a page, so `ignored` is the ordinary ending for
   one, not a failure — and the API already says which page would hold it. */
const ingestNextStep = (run = {}) => {
  const affected = Array.isArray(run.affectedPageIds) ? run.affectedPageIds.length : 0;
  if (affected) return `Processed against ${affected} existing page${affected === 1 ? '' : 's'}. Read the pages and any research candidates to verify the result; proposed changes still require the existing human review policy.`;
  if (run.suggestedCreatePage) {
    return 'No page claimed this source. To keep it, call create_page with the suggestedCreatePage title and pass its source as initialSourceRef.';
  }
  if (run.status === 'ignored') return 'Filed as a low-confidence proposal instead of a page. Review it with list_proposals.';
  if (run.status === 'failed') return `Ingest failed: ${run.errorMessage || 'no reason given'}.`;
  return '';
};

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// A connection's far end, as the hit recall would have given for it.
const hitOf = ({ type, id, articleId }) => (type === 'highlight' ? { kind: type, id: articleId, highlightId: id } : { kind: type, id });

const pickId = (value) => {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'object') return String(value.id || value._id || '');
  return String(value);
};


const cleanText = (value = '') => String(value || '').replace(/\s+/g, ' ').trim();

const snippetFromPage = (page = {}, query = '', maxLength = 240) => {
  const haystack = cleanText([
    page.title,
    page.summary,
    page.plainText,
    page.bodyMarkdown,
    page.body
  ].filter(Boolean).join(' '));
  if (!haystack) return '';
  const needle = cleanText(query).toLowerCase();
  const lower = haystack.toLowerCase();
  const hitIndex = needle ? lower.indexOf(needle) : -1;
  const start = hitIndex > 40 ? hitIndex - 40 : 0;
  const snippet = haystack.slice(start, start + maxLength);
  return `${start > 0 ? '...' : ''}${snippet}${start + maxLength < haystack.length ? '...' : ''}`;
};

const normalizePageSummary = (page = {}) => ({
  id: pickId(page),
  title: page.title || 'Untitled wiki page',
  pageType: page.pageType || page.kind || 'topic',
  slug: page.slug || '',
  updatedAt: page.updatedAt || page.lastReviewedAt || page.createdAt || null
});

const normalizeJudgmentSummary = (page = {}) => ({
  ...normalizePageSummary(page),
  governingQuestion: page.judgment?.governingQuestion || '',
  currentJudgment: page.judgment?.currentJudgment || '',
  judgmentStatus: page.judgment?.status || 'framing',
  confidence: page.judgment?.confidence ?? null
});

const normalizeSearchHit = (page = {}, query = '') => ({
  ...normalizePageSummary(page),
  snippet: snippetFromPage(page, query)
});

const normalizeFullPage = (page = {}) => ({
  ...page,
  id: pickId(page),
  title: page.title || 'Untitled wiki page',
  pageType: page.pageType || page.kind || 'topic',
  body: page.body || page.bodyMarkdown || page.plainText || '',
  sources: Array.isArray(page.sources)
    ? page.sources
    : (Array.isArray(page.sourceRefs) ? page.sourceRefs : []),
  claims: Array.isArray(page.claims) ? page.claims : [],
  infobox: page.infobox || page.aiState?.infobox || null
});

const normalizeArticleSummary = (article = {}) => ({
  id: pickId(article),
  title: article.title || 'Untitled article',
  url: article.url || '',
  siteName: article.siteName || '',
  author: article.author || '',
  publicationDate: article.publicationDate || '',
  folder: article.folder || null,
  highlightCount: Number(article.highlightCount ?? (Array.isArray(article.highlights) ? article.highlights.length : 0)),
  createdAt: article.createdAt || null,
  updatedAt: article.updatedAt || null,
  placement: article.placement || 'stream',
  placementAt: article.placementAt || null
});

const normalizeFolder = (folder = {}) => ({
  id: pickId(folder),
  name: folder.name || '',
  parentFolderId: folder.parentFolderId ? String(folder.parentFolderId) : null,
  asFeed: Boolean(folder.asFeed)
});

const normalizeFullArticle = (article = {}) => ({
  ...article,
  id: pickId(article),
  title: article.title || 'Untitled article',
  url: article.url || '',
  content: article.content || '',
  highlights: Array.isArray(article.highlights) ? article.highlights : [],
  folder: article.folder || null
});

/* Concepts were the last surface handing back whatever the API said. The
   pinned ids are the part a caller acts on, so they are named and shaped like
   every other id this client returns. */
const normalizeConcept = (concept = {}) => ({
  id: pickId(concept),
  name: concept.name || '',
  description: concept.description || '',
  pinnedHighlightIds: (Array.isArray(concept.pinnedHighlightIds) ? concept.pinnedHighlightIds : []).map(String),
  pinnedArticleIds: (Array.isArray(concept.pinnedArticleIds) ? concept.pinnedArticleIds : []).map(String),
  pinnedNoteIds: (Array.isArray(concept.pinnedNoteIds) ? concept.pinnedNoteIds : []).map(String),
  isPublic: Boolean(concept.isPublic),
  updatedAt: concept.updatedAt || null
});

const normalizeConceptNote = (note = {}) => ({
  id: pickId(note),
  conceptName: note.tagName || '',
  title: note.title || '',
  content: note.content || '',
  createdAt: note.createdAt || null,
  updatedAt: note.updatedAt || null
});

const normalizeNotebookFolder = (folder = {}) => ({
  id: pickId(folder),
  name: folder.name || '',
  parentFolderId: folder.parentFolderId ? String(folder.parentFolderId) : null,
  sortOrder: Number(folder.sortOrder || 0)
});

/* The summary listing is the one worth handing an agent: the full listing
   returns every entry's whole body, which is a notebook read in one gulp. */
const normalizeNotebookSummary = (entry = {}) => ({
  id: pickId(entry),
  title: entry.title || 'Untitled',
  type: entry.type || 'note',
  folder: entry.folder ? String(entry.folder) : null,
  tags: Array.isArray(entry.tags) ? entry.tags : [],
  snippet: cleanText(entry.snippet || entry.content || ''),
  blockCount: Number(entry.blockCount ?? (Array.isArray(entry.blocks) ? entry.blocks.length : 0)),
  updatedAt: entry.updatedAt || null
});

/* Work keeps a note's writing as editor HTML and a jot's as plain text; an agent hands over plain lines. */
const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };
const escapeHtml = text => text.replace(/[&<>"]/g, char => Object.keys(ENTITIES).find(entity => ENTITIES[entity] === char));
const workHtml = text => text.split('\n').map(line => `<p>${escapeHtml(line)}</p>`).join('');
const workText = html => String(html || '')
  .replace(/<br\s*\/?>|<\/(?:p|h\d|li|blockquote|pre)>/g, '\n')
  .replace(/<[^>]+>/g, '')
  .replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, entity => ENTITIES[entity])
  .trim();
const isJot = entry => entry.workItem?.kind === 'jot';
const writingOf = entry => (isJot(entry) ? entry.content || '' : workText(entry.content));
const storedAs = (jot, text) => (jot ? text : workHtml(text));
const here = () => ({ actionAt: new Date().toISOString(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' });

/* A line's day and tick are its last standing plan and complete or reopen;
   an undo takes back the action it names. Read the way Work reads it. */
const projectLine = ({ history = [], ...line }) => {
  const undone = new Set();
  for (const event of [...history].reverse()) if (event.type === 'undo' && !undone.has(event.operationId)) undone.add(event.undoOf);
  const standing = history.filter(event => event.type !== 'undo' && !undone.has(event.operationId));
  const plan = standing.filter(event => event.type === 'plan').at(-1);
  const tick = standing.filter(event => ['complete', 'reopen'].includes(event.type)).at(-1);
  return { ...line, plannedOn: plan ? plan.plannedOn : line.plannedOn || null, done: tick?.type === 'complete' };
};

const normalizeWorkNote = (entry = {}) => ({
  id: pickId(entry),
  title: entry.title || 'Untitled',
  revision: Number(entry.revision || 0),
  occurredOn: entry.occurredOn || null,
  folder: entry.folder ? String(entry.folder) : null,
  project: entry.project ? String(entry.project) : null,
  updatedAt: entry.updatedAt || null
});

const normalizeWorkLine = (entry = {}) => ({ ...normalizeWorkNote(entry), ...projectLine(entry.workItem || {}), trashedAt: entry.trashedAt || null });

const normalizeWork = entry => (entry.workItem ? normalizeWorkLine(entry) : normalizeWorkNote(entry));

// Match Work's To sort and Next lists without storing a list that changes with the day.
const FRESH_DAYS = 14;
const calendarDay = (date, timeZone) => date.toLocaleDateString('sv-SE', { timeZone });
const writtenDay = note => note.takenOn || (note.capturedAt || note.createdAt
  ? calendarDay(new Date(note.capturedAt || note.createdAt), note.timeZone || 'UTC')
  : note.occurredOn);

const actionList = (line, notes, today) => {
  if (line.list === 'someday' && line.returnOn && line.returnOn <= today) return 'new';
  if (line.list) return line.list;
  if (line.plannedOn) return 'next';
  const source = notes.get(line.noteId);
  if (!source) return 'next';
  const age = (Date.parse(today) - Date.parse(writtenDay(source) || today)) / 86_400_000;
  return age <= FRESH_DAYS ? 'new' : 'next';
};

export function workActions({ entries = [], items = [], folders = [] }, { includeDone = false, list } = {}) {
  const today = calendarDay(new Date());
  const notes = new Map(entries.filter(note => !note.trashedAt).map(note => [pickId(note), note]));
  const names = new Map(folders.map(folder => [pickId(folder), folder.name]));
  const actions = [];
  for (const item of items) {
    if (item.workItem?.kind !== 'task' || item.trashedAt) continue;
    const line = normalizeWorkLine(item);
    if (line.done && !includeDone) continue;
    const currentList = actionList(line, notes, today);
    if (list && currentList !== list) continue;
    actions.push({
      id: line.id, title: line.title, done: line.done, list: currentList,
      plannedOn: line.plannedOn, dueOn: line.dueOn || null, revision: line.revision,
      folderId: line.folder, folderName: names.get(line.folder) || null,
      projectId: line.project, projectName: names.get(line.project) || null
    });
  }
  return actions;
}

const normalizeWorkFolder = (folder = {}) => ({
  id: pickId(folder),
  name: folder.name || '',
  kind: folder.kind === 'project' ? 'project' : 'folder',
  revision: Number(folder.revision || 0),
  brief: folder.brief || '',
  closingLine: folder.closingLine || '',
  archived: Boolean(folder.archivedAt),
  paused: Boolean(folder.pausedAt),
  links: Array.isArray(folder.links) ? folder.links : []
});

const normalizeNotebookEntry = (entry = {}) => ({
  ...entry,
  id: pickId(entry),
  title: entry.title || 'Untitled',
  content: entry.content || '',
  blocks: Array.isArray(entry.blocks) ? entry.blocks : [],
  type: entry.type || 'note',
  claimId: entry.claimId ? String(entry.claimId) : null,
  folder: entry.folder ? String(entry.folder) : null,
  tags: Array.isArray(entry.tags) ? entry.tags : [],
  linkedArticleId: entry.linkedArticleId ? String(entry.linkedArticleId) : null,
  linkedHighlightIds: (Array.isArray(entry.linkedHighlightIds) ? entry.linkedHighlightIds : []).map(String),
  createdAt: entry.createdAt || null,
  updatedAt: entry.updatedAt || null
});

const normalizeHighlight = (highlight = {}) => ({
  ...highlight,
  id: pickId(highlight),
  articleId: pickId(highlight.articleId),
  articleTitle: highlight.articleTitle || '',
  text: highlight.text || '',
  note: highlight.note || '',
  tags: Array.isArray(highlight.tags) ? highlight.tags : [],
  color: highlight.color || '',
  type: highlight.type || 'note',
  claimId: highlight.claimId || null,
  createdAt: highlight.createdAt || null
});

const normalizeQuestion = (question = {}) => ({
  ...question,
  id: pickId(question),
  text: question.text || '',
  status: question.status || 'open',
  linkedTagName: question.linkedTagName || '',
  conceptName: question.conceptName || question.linkedTagName || '',
  linkedHighlightId: question.linkedHighlightId || null,
  linkedHighlightIds: Array.isArray(question.linkedHighlightIds) ? question.linkedHighlightIds : [],
  linkedNotebookEntryId: question.linkedNotebookEntryId || null,
  createdAt: question.createdAt || null,
  updatedAt: question.updatedAt || null
});

const normalizeArrayPayload = (payload, key) => {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.[key])) return payload[key];
  return [];
};

/* The API answers a refused token with a code. A code is not an instruction,
   and an agent handed one has to guess what it means for the work it was
   asked to do. */
const authFailureMessage = (payload) => {
  const code = String(payload?.error || '').toUpperCase();
  if (typeof payload?.error === 'string' && /reconnect.*--work/i.test(payload.error)) return payload.error;
  if (code === 'AUTH_EXPIRED') {
    return 'Your Noeis sign-in has expired, so this and every other Noeis call will be refused until it is renewed. Ask the reader to run `noeis connect openclaw` (or the runtime they use) to sign in again.';
  }
  if (code === 'AUTH_INVALID') {
    return 'Noeis rejected this token as invalid. Ask the reader to run `noeis connect openclaw` (or the runtime they use) to reconnect.';
  }
  if (code === 'FORBIDDEN' || code === 'SCOPE_REQUIRED') {
    return 'This token is not allowed to do that. A write needs a token with the agent-write scope.';
  }
  return 'Noeis refused this token. Ask the reader to reconnect, or check the token has the scope this call needs.';
};

export class NoeisApiError extends Error {
  constructor(message, { status = 0, body = null, retryAfter = null } = {}) {
    super(message);
    this.name = 'NoeisApiError';
    this.status = status;
    this.body = body;
    this.retryAfter = retryAfter;
  }
}

export const normalizeAppUrl = (value = 'https://www.noeis.io') => {
  const url = new URL(value);
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))
    || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new Error('NOEIS app URL must be an HTTPS origin or explicit loopback HTTP origin.');
  }
  return url.origin;
};

export class NoeisClient {
  constructor({ token, apiUrl, appUrl, fetchImpl = global.fetch, env = process.env } = {}) {
    const auth = resolveAuth({ env });
    this.token = String(token || auth.token).trim();
    this.apiUrl = trimTrailingSlash(apiUrl || auth.apiUrl);
    this.appUrl = normalizeAppUrl(appUrl || env.NOEIS_APP_URL || env.FRONTEND_URL || undefined);
    this.fetch = fetchImpl;
    if (typeof this.fetch !== 'function') {
      throw new Error('No fetch implementation is available. Use Node 18+.');
    }
  }

  requireToken() {
    if (!this.token) {
      throw new NoeisApiError('No Noeis token. Run `noeis login --token ntk_at_...`, or set NOEIS_TOKEN. Create one in Noeis Settings -> Connected agents.');
    }
  }

  getFunnel({ days }) {
    return this.request('/api/analytics/marketing/funnel', { query: { days } });
  }

  getConnectionInfo() {
    return this.request('/api/agent-connection');
  }

  buildUrl(path, query = {}) {
    const url = new URL(path, `${this.apiUrl}/`);
    Object.entries(query || {}).forEach(([key, value]) => {
      if (value === undefined || value === null || value === '') return;
      url.searchParams.set(key, String(value));
    });
    return url;
  }

  async request(path, {
    method = 'GET',
    query = {},
    body,
    headers = {},
    expectText = false,
    retries = 1
  } = {}) {
    this.requireToken();
    const url = this.buildUrl(path, query);
    const init = {
      method,
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: expectText ? 'text/markdown, text/plain;q=0.9, application/json;q=0.8' : 'application/json',
        ...headers
      }
    };
    if (body !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }

    let response = await this.fetch(url, init);
    if (response.status === 429 && retries > 0) {
      const retryAfter = Number(response.headers.get('retry-after') || 1);
      await sleep(Math.max(1, Math.min(retryAfter, 5)) * 1000);
      response = await this.fetch(url, init);
    }

    const contentType = response.headers.get('content-type') || '';
    const payload = expectText
      ? await response.text()
      : (contentType.includes('application/json') ? await response.json() : await response.text());

    if (!response.ok) {
      /* A refused token is the one failure an agent cannot fix by trying again,
         and the one it is most likely to misread. AUTH_EXPIRED with a 401 has
         already been reported to a reader as "Noeis is returning 500, I can't
         continue" — the server was fine and the sign-in had simply lapsed. So
         the message says which it is and what to do about it. */
      let message = response.status === 401 || response.status === 403
        ? `${authFailureMessage(payload)} Noeis is reachable and nothing was changed.`
        : (typeof payload === 'object' && payload?.error
          ? payload.error
          : `Noeis API request failed with ${response.status}`);
      if (path.startsWith('/api/work-notes/') && (response.status === 404 || (response.status === 400 && /unable to save or load this work note/i.test(message)))) message += ' Check the id using list_work or list_work_actions, then retry.';
      throw new NoeisApiError(message, {
        status: response.status,
        body: payload,
        retryAfter: response.headers.get('retry-after')
      });
    }
    return payload;
  }

  listPages(args = {}) {
    return this.request('/api/wiki/pages', { query: args }).then(pages => (
      normalizeArrayPayload(pages, 'pages').map(normalizePageSummary)
    ));
  }

  listJudgmentPages({ status, limit = 100 } = {}) {
    return this.request('/api/wiki/pages', {
      query: { status, limit, projection: 'judgment' }
    }).then(pages => (
      normalizeArrayPayload(pages, 'pages')
        .filter(page => Boolean(page?.judgment?.kind))
        .map(normalizeJudgmentSummary)
    ));
  }

  getPage({ pageId }) {
    return this.request(`/api/wiki/pages/${encodeURIComponent(pageId)}`).then(normalizeFullPage);
  }

  getPageMarkdown({ pageId }) {
    return this.request(`/api/wiki/pages/${encodeURIComponent(pageId)}/markdown`, { expectText: true });
  }

  searchPages({ query, limit = 20, pageType, status, visibility } = {}) {
    return this.request('/api/wiki/pages', {
      query: { q: query, limit, pageType, status, visibility }
    }).then(pages => normalizeArrayPayload(pages, 'pages').map(page => normalizeSearchHit(page, query)));
  }

  getSchema() {
    return this.request('/api/wiki/schema');
  }

  getBriefing() {
    return this.request('/api/wiki/briefing');
  }

  listSources({ pageId }) {
    return this.request(`/api/wiki/pages/${encodeURIComponent(pageId)}`).then(page => ({
      pageId: pickId(page) || pageId,
      sources: Array.isArray(page.sources)
        ? page.sources
        : (Array.isArray(page.sourceRefs) ? page.sourceRefs : [])
    }));
  }

  listBacklinks({ pageId }) {
    return this.request(`/api/wiki/pages/${encodeURIComponent(pageId)}/backlinks`);
  }

  getBacklinks(args) {
    return this.listBacklinks(args);
  }

  listActivity({ limit = 50, since } = {}) {
    return this.request('/api/wiki/activity', { query: { limit, since } }).then(payload => {
      const events = normalizeArrayPayload(payload, 'events');
      if (!since) return { events };
      const sinceTime = new Date(since).getTime();
      if (Number.isNaN(sinceTime)) return { events };
      return {
        events: events.filter(event => {
          const eventTime = new Date(event.at || event.createdAt || event.updatedAt).getTime();
          return !Number.isNaN(eventTime) && eventTime >= sinceTime;
        })
      };
    });
  }

  listRevisions({ pageId, limit = 50 }) {
    return this.request(`/api/wiki/pages/${encodeURIComponent(pageId)}/revisions`, {
      query: { limit }
    }).then(payload => {
      const revisions = normalizeArrayPayload(payload, 'revisions').slice(0, limit);
      return { revisions };
    });
  }

  listSourceEvents({ status, limit = 50 } = {}) {
    return this.request('/api/wiki/source-events', { query: { status, limit } });
  }

  getIngestRun({ runId }) {
    return this.request(`/api/wiki/ingest/${encodeURIComponent(runId)}`);
  }

  listProposals() {
    return this.request('/api/wiki/proposals');
  }

  listAutolinks({ pageId }) {
    return this.request(`/api/wiki/pages/${encodeURIComponent(pageId)}/autolinks`);
  }

  getAutolinks(args) {
    return this.listAutolinks(args);
  }

  getLintRun({ runId }) {
    return this.request(`/api/wiki/lint/${encodeURIComponent(runId)}`);
  }

  searchArticles({ query = '', scope = 'all', folderId, sort = 'recent', limit = 20, placement, offset } = {}) {
    return this.request('/api/articles', {
      query: { query, scope, folderId, sort, limit, placement, offset }
    }).then(payload => normalizeArrayPayload(payload, 'articles').map(normalizeArticleSummary));
  }

  getArticle({ articleId }) {
    return this.request(`/articles/${encodeURIComponent(articleId)}`).then(normalizeFullArticle);
  }

  listArticleHighlights({ articleId }) {
    return this.request(`/api/articles/${encodeURIComponent(articleId)}/highlights`)
      .then(payload => normalizeArrayPayload(payload, 'highlights').map(normalizeHighlight));
  }

  searchHighlights({ query = '', tag, articleId, folderId, limit = 20 } = {}) {
    return this.request('/api/highlights', {
      query: { q: query, tag, articleId, folderId, limit }
    }).then(payload => normalizeArrayPayload(payload, 'highlights').map(normalizeHighlight));
  }

  /* Asked for by id, fetched by id. This used to pull every highlight the
     reader owns and search the pile for one of them. */
  getHighlight({ highlightId }) {
    return this.request(`/api/highlights/${encodeURIComponent(highlightId)}`)
      .then(highlight => highlight ? normalizeHighlight(highlight) : null)
      .catch(error => {
        if (error?.status === 404) return null;
        throw error;
      });
  }

  // Keep the author's passage and the reader's words separate. Resolve each
  // resource through existing scoped reads; never infer a link from a title.
  async getSourceThoughtContext({ highlightId, entryId } = {}) {
    const highlight = await this.getHighlight({ highlightId });
    if (!highlight?.articleId) {
      throw new NoeisApiError('Saved highlight not found.', { status: 404 });
    }
    const article = await this.getArticle({ articleId: highlight.articleId });
    const entry = entryId ? await this.getNotebookEntry({ entryId }) : null;
    if (entry && entry.linkedArticleId !== highlight.articleId
      && !entry.linkedHighlightIds.includes(highlight.id)) {
      throw new NoeisApiError('This Notebook entry is not linked to the selected source. Read the entry separately; do not claim a source relationship.', { status: 400 });
    }
    return {
      source: { articleId: highlight.articleId, title: article.title, author: article.author || '', url: article.url || '' },
      passage: { highlightId: highlight.id, text: highlight.text, hash: createHash('sha256').update(highlight.text).digest('hex'), anchor: highlight.anchor || null },
      readerThought: { note: highlight.note, noteHash: createHash('sha256').update(highlight.note).digest('hex'), noteRevision: highlight.noteRevision || 0, notebookEntry: entry },
      links: {
        article: `${this.appUrl}/articles/${encodeURIComponent(highlight.articleId)}`,
        passage: `${this.appUrl}/library?articleId=${encodeURIComponent(highlight.articleId)}&highlightId=${encodeURIComponent(highlight.id)}`
      },
      authorship: { passage: 'source', note: 'reader_saved', notebookEntry: entry ? 'reader_saved' : null },
      nextStep: 'Compare the exact passage with the reader’s words, label your interpretation separately, and save only when the reader explicitly asks.'
    };
  }

  saveSourceThought({ articleId, highlightId, thought, operationId, expectedNoteHash, expectedNoteRevision, expectedPassageHash, explicitlyRequested } = {}) {
    return this.request(`/articles/${encodeURIComponent(articleId)}/highlights/${encodeURIComponent(highlightId)}/thoughts`, {
      method: 'POST', body: { thought, operationId, expectedNoteHash, expectedNoteRevision, expectedPassageHash, explicitlyRequested }
    });
  }

  getResearchCandidate({ pageId } = {}) {
    return this.request(`/api/wiki/pages/${encodeURIComponent(pageId)}/research-candidate`);
  }

  /* Echoing the whole body back is both wasteful and quiet about the one thing
     that goes wrong here: a save with no article text. The receipt says where the
     body came from, so an agent that saved a shell can read the page and save
     again instead of moving on to highlights. */
  createArticle({ title, url, content = '', folderId, author, publicationDate, siteName, placement } = {}) {
    return this.request('/save-article', {
      method: 'POST',
      body: { title, url, content, folderId, author, publicationDate, siteName, placement }
    }).then(payload => {
      const contentLength = String(payload?.content || '').length;
      return {
        ...normalizeArticleSummary(payload),
        contentLength,
        contentSource: payload?.contentSource || (contentLength ? 'request' : 'missing'),
        ...(contentLength ? {} : {
          warning: 'Saved without article text. The Library will show a highlight-only edition until you save again with content.'
        })
      };
    });
  }

  listFolders() {
    return this.request('/api/folders').then(rows => (Array.isArray(rows) ? rows.map(normalizeFolder) : []));
  }

  createFolder({ name } = {}) {
    return this.request('/folders', { method: 'POST', body: { name } }).then(normalizeFolder);
  }

  /* An agent knows the shelf by its name; the API knows it by its id. Resolving
     that here is the whole reason this tool exists — asking a caller to list,
     match and remember an id before it can file one article is how filing
     stops happening at all. */
  async resolveFolderId({ folderId, folder } = {}) {
    if (folderId) return String(folderId);
    const wanted = String(folder || '').trim();
    if (!wanted) return null;
    const folders = await this.listFolders();
    const match = folders.find(row => row.name.toLowerCase() === wanted.toLowerCase());
    if (!match) {
      throw new NoeisApiError(`No folder named "${wanted}". Call list_folders to see them, or create_folder to make it.`);
    }
    return match.id;
  }

  async fileArticle({ articleId, folderId, folder } = {}) {
    const target = await this.resolveFolderId({ folderId, folder });
    return this.request(`/articles/${encodeURIComponent(articleId)}/move`, {
      method: 'PATCH',
      body: { folderId: target }
    }).then(normalizeArticleSummary);
  }

  /* The Shelf. `kept` in the Library is this boolean and nothing else, and it
     was reachable from the UI and the API but from no agent. The API still
     calls it evergreen; the receipt answers in the word the tool asked in. */
  keepArticle({ articleId, kept = true } = {}) {
    return this.request(`/articles/${encodeURIComponent(articleId)}/evergreen`, {
      method: 'PATCH',
      body: { evergreen: Boolean(kept) }
    }).then(payload => ({
      id: pickId(payload),
      kept: Boolean(payload?.evergreen),
      keptAt: payload?.evergreenAt || null
    }));
  }

  /* The Imbox piles. Later is owed a move, set aside is at hand this week,
     stream is home — the triage a reader does by hand every day, and the one
     part of organizing the Library no agent could reach. */
  listUpNext() {
    return this.request('/api/library/reading/up-next');
  }

  arrangeUpNext({ version, ids, undo }) {
    return this.request('/api/library/reading/up-next', { method: 'POST', body: { version, ids, undo } });
  }

  placeArticle({ articleId, placement, reason } = {}) {
    return this.request(`/articles/${encodeURIComponent(articleId)}/placement`, {
      method: 'PATCH',
      body: { placement, ...(reason === undefined ? {} : { reason }) }
    }).then(payload => ({
      id: pickId(payload),
      placement: payload?.placement || 'stream',
      placementAt: payload?.placementAt || null,
      placementReason: payload?.placementReason || ''
    }));
  }

  deleteArticle({ articleId } = {}) {
    return this.request(`/articles/${encodeURIComponent(articleId)}`, { method: 'DELETE' })
      .then(() => ({ id: String(articleId), deleted: true }));
  }

  createHighlight({ articleId, text, note, tags, anchor, color } = {}) {
    return this.request(`/articles/${encodeURIComponent(articleId)}/highlights`, {
      method: 'POST',
      body: { text, note, tags, anchor, color }
    }).then(payload => normalizeHighlight(payload?.highlight || payload?.createdHighlight || payload));
  }

  /* A highlight is addressed by the article that holds it. Every tool that
     hands one back names its articleId, so callers normally have both — and an
     agent holding only the highlight id gets the same courtesy resolveFolderId
     gives a folder name, at the cost of one lookup. */
  async resolveHighlightArticleId({ articleId, highlightId } = {}) {
    if (articleId) return String(articleId);
    const highlight = await this.getHighlight({ highlightId });
    if (!highlight?.articleId) {
      throw new NoeisApiError(`No highlight ${highlightId}. Call search_highlights or list_article_highlights to find it.`);
    }
    return highlight.articleId;
  }

  async updateHighlight({ articleId, highlightId, note, tags, color, type, claimId } = {}) {
    const article = await this.resolveHighlightArticleId({ articleId, highlightId });
    return this.request(
      `/articles/${encodeURIComponent(article)}/highlights/${encodeURIComponent(highlightId)}`,
      { method: 'PATCH', body: { note, tags, color, type, claimId } }
    ).then(normalizeHighlight);
  }

  async deleteHighlight({ articleId, highlightId } = {}) {
    const article = await this.resolveHighlightArticleId({ articleId, highlightId });
    await this.request(
      `/articles/${encodeURIComponent(article)}/highlights/${encodeURIComponent(highlightId)}`,
      { method: 'DELETE' }
    );
    return { id: String(highlightId), articleId: article, deleted: true };
  }

  async deleteFolder({ folderId, folder } = {}) {
    const target = await this.resolveFolderId({ folderId, folder });
    await this.request(`/folders/${encodeURIComponent(target)}`, { method: 'DELETE' });
    return { id: target, deleted: true };
  }

  /* Nesting resolves both ends by name, because a caller who knows the cabinet
     as "Biology inside Science" should not have to learn two ids to say so.
     Each receipt reports only what its route actually settled — normalizing
     these through normalizeFolder would report asFeed:false for a folder whose
     screening the route never mentioned. */
  async nestFolder({ folderId, folder, parentFolderId, parent } = {}) {
    const target = await this.resolveFolderId({ folderId, folder });
    const nextParent = await this.resolveFolderId({ folderId: parentFolderId, folder: parent });
    return this.request(`/folders/${encodeURIComponent(target)}/parent`, {
      method: 'PATCH',
      body: { parentFolderId: nextParent }
    }).then(payload => ({
      id: pickId(payload),
      name: payload?.name || '',
      parentFolderId: payload?.parentFolderId ? String(payload.parentFolderId) : null
    }));
  }

  async setFolderFeed({ folderId, folder, asFeed = true } = {}) {
    const target = await this.resolveFolderId({ folderId, folder });
    return this.request(`/folders/${encodeURIComponent(target)}/feed`, {
      method: 'PATCH',
      body: { asFeed: Boolean(asFeed) }
    }).then(payload => ({
      id: pickId(payload),
      name: payload?.name || '',
      asFeed: Boolean(payload?.asFeed),
      asFeedAt: payload?.asFeedAt || null
    }));
  }

  /* The Notebook, which had no tool at all: fourteen routes an agent could not
     see. Listing asks for the summary projection, so a reader with two hundred
     entries gets two hundred titles rather than two hundred essays. */
  listNotebookEntries({ limit = 50 } = {}) {
    return this.request('/api/notebook', { query: { summary: 1, limit } })
      .then(payload => normalizeArrayPayload(payload, 'entries').map(normalizeNotebookSummary));
  }

  getNotebookEntry({ entryId }) {
    return this.request(`/api/notebook/${encodeURIComponent(entryId)}`).then(normalizeNotebookEntry);
  }

  listNotebookFolders() {
    return this.request('/api/notebook/folders')
      .then(payload => normalizeArrayPayload(payload, 'folders').map(normalizeNotebookFolder));
  }

  /* The same courtesy the Library's shelves get: a notebook folder answers to
     its name, so no caller has to list and remember an id to file one note. */
  async resolveNotebookFolderId({ folderId, folder } = {}) {
    if (folderId) return String(folderId);
    const wanted = String(folder || '').trim();
    if (!wanted) return null;
    const folders = await this.listNotebookFolders();
    const match = folders.find(row => row.name.toLowerCase() === wanted.toLowerCase());
    if (!match) {
      throw new NoeisApiError(`No notebook folder named "${wanted}". Call list_notebook_folders to see them, or create_notebook_folder to make it.`);
    }
    return match.id;
  }

  async createNotebookEntry({ title, content, blocks, folderId, folder, tags, type, claimId, linkedArticleId } = {}) {
    const target = await this.resolveNotebookFolderId({ folderId, folder });
    return this.request('/api/notebook', {
      method: 'POST',
      body: { title, content, blocks, folder: target, tags, type, claimId, linkedArticleId }
    }).then(normalizeNotebookEntry);
  }

  /* PUT, but only over what the caller named: an update that sent every field
     would blank a note's tags for want of mentioning them. */
  async updateNotebookEntry({ entryId, title, content, blocks, folderId, folder, tags, type, claimId, linkedArticleId } = {}) {
    const named = folderId !== undefined || folder !== undefined;
    const body = {
      ...(title === undefined ? {} : { title }),
      ...(content === undefined ? {} : { content }),
      ...(blocks === undefined ? {} : { blocks }),
      ...(tags === undefined ? {} : { tags }),
      ...(type === undefined ? {} : { type }),
      ...(claimId === undefined ? {} : { claimId }),
      ...(linkedArticleId === undefined ? {} : { linkedArticleId }),
      ...(named ? { folder: await this.resolveNotebookFolderId({ folderId, folder }) } : {})
    };
    return this.request(`/api/notebook/${encodeURIComponent(entryId)}`, { method: 'PUT', body })
      .then(normalizeNotebookEntry);
  }

  deleteNotebookEntry({ entryId } = {}) {
    return this.request(`/api/notebook/${encodeURIComponent(entryId)}`, { method: 'DELETE' })
      .then(() => ({ id: String(entryId), deleted: true }));
  }

  /* append-highlight rather than link-highlight: it embeds the passage in the
     note and links it, where linking alone leaves the note with a reference to
     something the reader cannot see on the page. */
  addHighlightToNotebookEntry({ entryId, highlightId } = {}) {
    return this.request(`/api/notebook/${encodeURIComponent(entryId)}/append-highlight`, {
      method: 'POST',
      body: { highlightId }
    }).then(normalizeNotebookEntry);
  }

  async createNotebookFolder({ name, parentFolderId, parent } = {}) {
    const target = await this.resolveNotebookFolderId({ folderId: parentFolderId, folder: parent });
    return this.request('/api/notebook/folders', {
      method: 'POST',
      body: { name, parentFolderId: target }
    }).then(normalizeNotebookFolder);
  }

  /* Deleting a folder unfiles its notes rather than taking them with it, which
     is worth saying: the reader loses a drawer, never a page. */
  async deleteNotebookFolder({ folderId, folder } = {}) {
    const target = await this.resolveNotebookFolderId({ folderId, folder });
    await this.request(`/api/notebook/folders/${encodeURIComponent(target)}`, { method: 'DELETE' });
    return { id: target, deleted: true, notesKept: true };
  }

  /* Work, the reader's private work notebook, answers only to a connection
     approved with --work. Every change names the revision it read, so an
     agent never writes over what the reader typed since. */
  listWork() {
    return this.request('/api/work-notes').then(({ entries = [], items = [], folders = [] }) => ({
      notes: entries.map(entry => ({ ...normalizeWorkNote(entry), snippet: cleanText(workText(entry.content)).slice(0, 240) })),
      lines: items.map(normalizeWorkLine),
      folders: folders.map(normalizeWorkFolder)
    }));
  }

  async listWorkActions({ includeDone = false, list, limit = 50 } = {}) {
    const matching = workActions(await this.request('/api/work-notes'), { includeDone, list });
    const actions = matching.slice(0, Math.max(1, Math.min(100, Number.isInteger(limit) ? limit : 50)));
    return { actions, count: actions.length, total: matching.length, hasMore: matching.length > actions.length };
  }

  getWorkNote({ noteId }) {
    return this.request(`/api/work-notes/${encodeURIComponent(noteId)}`)
      .then(entry => ({ ...normalizeWork(entry), text: writingOf(entry) }));
  }

  createWorkNote({ title, text = '', folderId, projectId, occurredOn, line, operationId } = {}) {
    const { timeZone } = here();
    return this.request('/api/work-notes', {
      method: 'POST',
      body: { operationId: operationId || randomUUID(), timeZone, title, content: storedAs(line?.kind === 'jot', text), folder: folderId, project: projectId, occurredOn, workItem: line }
    }).then(normalizeWork);
  }

  async updateWorkNote({ noteId, revision, title, text, folderId, projectId, occurredOn, line, done, plannedOn } = {}) {
    const actions = [
      ...(done === undefined ? [] : [{ type: done ? 'complete' : 'reopen' }]),
      ...(plannedOn === undefined ? [] : [{ type: 'plan', plannedOn: plannedOn || null }])
    ].map(action => ({ ...action, operationId: randomUUID(), ...here() }));
    const jot = text !== undefined && isJot(await this.request(`/api/work-notes/${encodeURIComponent(noteId)}`));
    const body = {
      expectedRevision: revision,
      title,
      ...(text === undefined ? {} : { content: storedAs(jot, text), blocks: [] }),
      folder: folderId,
      project: projectId,
      occurredOn,
      workItem: line,
      ...(actions.length ? { workActions: actions } : {})
    };
    return this.request(`/api/work-notes/${encodeURIComponent(noteId)}`, { method: 'PUT', body })
      .then(normalizeWork);
  }

  createWorkFolder({ name, project = false } = {}) {
    return this.request('/api/work-notes/folders', {
      method: 'POST',
      body: { name, kind: project ? 'project' : 'folder', operationId: randomUUID() }
    }).then(normalizeWorkFolder);
  }

  updateWorkFolder({ folderId, revision, name, brief, closingLine, archived, paused, links } = {}) {
    return this.request(`/api/work-notes/folders/${encodeURIComponent(folderId)}`, {
      method: 'PUT',
      body: { expectedRevision: revision, name, brief, closingLine, archived, paused, links, operationId: randomUUID() }
    }).then(normalizeWorkFolder);
  }

  listQuestions({ status, tag, conceptName, highlightId, notebookEntryId, limit } = {}) {
    return this.request('/api/questions', {
      query: { status, tag, conceptName, highlightId, notebookEntryId }
    }).then(payload => normalizeArrayPayload(payload, 'questions').slice(0, limit).map(normalizeQuestion));
  }

  getQuestion({ questionId }) {
    return this.request(`/api/questions/${encodeURIComponent(questionId)}`).then(normalizeQuestion);
  }

  createQuestion({ text, status = 'open', conceptName = '', linkedTagName, blocks = [], linkedHighlightId, linkedHighlightIds = [], linkedNotebookEntryId } = {}) {
    return this.request('/api/questions', {
      method: 'POST',
      body: {
        text,
        status,
        conceptName,
        linkedTagName: linkedTagName || conceptName || '',
        blocks,
        linkedHighlightId,
        linkedHighlightIds,
        linkedNotebookEntryId
      }
    }).then(normalizeQuestion);
  }

  updateQuestion({ questionId, text, status, conceptName, linkedTagName, blocks, linkedHighlightId, linkedHighlightIds, linkedNotebookEntryId } = {}) {
    return this.request(`/api/questions/${encodeURIComponent(questionId)}`, {
      method: 'PUT',
      body: { text, status, conceptName, linkedTagName, blocks, linkedHighlightId, linkedHighlightIds, linkedNotebookEntryId }
    }).then(normalizeQuestion);
  }

  listConcepts({ limit } = {}) {
    return this.request('/api/concepts')
      .then(payload => normalizeArrayPayload(payload, 'concepts').slice(0, limit).map(normalizeConcept));
  }

  /* Reading one keeps everything the API sends — its workspace and layout are
     the reason to ask for one rather than the list. */
  getConcept({ name }) {
    return this.request(`/api/concepts/${encodeURIComponent(name)}`)
      .then(concept => ({ ...concept, ...normalizeConcept(concept) }));
  }

  /* Only what the caller named reaches the API. The route stores what it is
     given, so sending the untouched fields as undefined is how a rename used to
     clear a concept's pins. */
  updateConcept({ name, description, pinnedHighlightIds, pinnedArticleIds, pinnedNoteIds } = {}) {
    return this.request(`/api/concepts/${encodeURIComponent(name)}`, {
      method: 'PUT',
      body: {
        ...(description === undefined ? {} : { description }),
        ...(pinnedHighlightIds === undefined ? {} : { pinnedHighlightIds }),
        ...(pinnedArticleIds === undefined ? {} : { pinnedArticleIds }),
        ...(pinnedNoteIds === undefined ? {} : { pinnedNoteIds })
      }
    }).then(normalizeConcept);
  }

  /* Concept notes are the reader's own writing filed under a concept — the
     Notebook is the long form, these are the margin. Neither was reachable. */
  listConceptNotes({ name } = {}) {
    return this.request(`/api/concepts/${encodeURIComponent(name)}/notes`)
      .then(payload => normalizeArrayPayload(payload, 'notes').map(normalizeConceptNote));
  }

  writeConceptNote({ name, title, content } = {}) {
    return this.request(`/api/concepts/${encodeURIComponent(name)}/notes`, {
      method: 'POST',
      body: { title, content }
    }).then(normalizeConceptNote);
  }

  updateConceptNote({ noteId, title, content } = {}) {
    return this.request(`/api/concepts/notes/${encodeURIComponent(noteId)}`, {
      method: 'PUT',
      body: {
        ...(title === undefined ? {} : { title }),
        ...(content === undefined ? {} : { content })
      }
    }).then(normalizeConceptNote);
  }

  deleteConceptNote({ noteId } = {}) {
    return this.request(`/api/concepts/notes/${encodeURIComponent(noteId)}`, { method: 'DELETE' })
      .then(() => ({ id: String(noteId), deleted: true }));
  }

  pinHighlightToConcept({ name, highlightId } = {}) {
    return this.request(`/api/concepts/${encodeURIComponent(name)}/add-highlight`, {
      method: 'POST',
      body: { highlightId }
    });
  }

  createPage({ title, pageType, body, sourceScope, initialSourceRef, initialSourceRefs, createdFrom, preset, governingQuestion, judgment } = {}) {
    return this.request('/api/wiki/pages', {
      method: 'POST',
      body: {
        title,
        pageType,
        body,
        sourceScope,
        initialSourceRef,
        initialSourceRefs,
        createdFrom,
        preset,
        governingQuestion,
        judgment
      }
    }).then(normalizeFullPage);
  }

  updatePage({ pageId, title, body, pageType, status, visibility, sourceScope, judgment } = {}) {
    return this.request(`/api/wiki/pages/${encodeURIComponent(pageId)}`, {
      method: 'PATCH',
      body: {
        title,
        body,
        pageType,
        status,
        visibility,
        sourceScope,
        judgment
      }
    }).then(normalizeFullPage);
  }

  createJudgmentPage({
    title,
    governingQuestion,
    currentJudgment,
    status,
    decisionPosture,
    confidence,
    strongestCounterargument,
    why,
    against,
    assumptions,
    unknowns,
    falsifiers,
    sourceScope,
    initialSourceRef,
    initialSourceRefs
  } = {}) {
    return this.createPage({
      title,
      preset: 'living_thesis',
      governingQuestion,
      sourceScope,
      initialSourceRef,
      initialSourceRefs,
      judgment: {
        currentJudgment,
        status,
        decisionPosture,
        confidence,
        strongestCounterargument,
        why,
        against,
        assumptions,
        unknowns,
        falsifiers
      }
    });
  }

  updateJudgmentPage({ pageId, ...judgment } = {}) {
    return this.updatePage({ pageId, judgment });
  }

  archivePage({ pageId }) {
    return this.request(`/api/wiki/pages/${encodeURIComponent(pageId)}`, {
      method: 'DELETE'
    }).then(normalizeFullPage);
  }

  /* The paper this agent maintains for its reader. Noeis does not write it;
     it holds it to a shape and files it under a window. */
  createEdition(edition = {}) {
    return this.request('/api/editions', { method: 'POST', body: edition });
  }

  /* The reader's standing instruction about a subject: what it is called, what
     its sections are, how often it comes out. */
  listEditionProfiles() {
    return this.request('/api/edition-profiles');
  }

  configureEdition({ key, title, cadence, sections, issueLabel, minItems, maxItems } = {}) {
    return this.request('/api/edition-profiles', {
      method: 'POST',
      body: { key, title, cadence, sections, issueLabel, minItems, maxItems }
    });
  }

  /* Add to the issue this moment belongs to, without resending the ones
     already filed. The window comes from the topic's cadence. The body is
     what the API actually settled — added/alreadyHeld/checksAdded — not a
     second story. A filing must say something: what was found, or where
     nothing met the bar. */
  fileEditionItems({ profile, items, checked, followUps, headline, title, standfirst, now } = {}) {
    return this.request('/api/editions/file', {
      method: 'POST',
      body: { profile, items, checked, followUps, headline, title, standfirst, now }
    });
  }

  listEditions({ profile, limit } = {}) {
    return this.request('/api/editions', { query: { profile, limit } }).then((payload) => {
      const editions = Array.isArray(payload?.editions) ? payload.editions : [];
      return {
        ...payload,
        editions: editions.map(edition => ({ ...edition, id: pickId(edition) }))
      };
    });
  }

  /* The stand, asked for a thought. Only editions holding every word come
     back, each with the items that carry them. */
  searchEditions({ query, profile, limit = 20 } = {}) {
    return this.request('/api/editions', { query: { q: query, profile, limit } }).then(payload => (
      normalizeArrayPayload(payload, 'editions').map(edition => ({
        ...edition,
        id: pickId(edition),
        matches: Array.isArray(edition.matches) ? edition.matches : []
      }))
    ));
  }

  /* Where a hit opens in the app, by the kind recall gives it. */
  linkFor(hit) {
    const app = this.appUrl;
    const id = encodeURIComponent(hit.id);
    return {
      highlight: `${app}/library?articleId=${id}&highlightId=${encodeURIComponent(hit.highlightId || '')}`,
      article: `${app}/articles/${id}`,
      note: `${app}/think?tab=notebook&entryId=${id}`,
      concept: `${app}/think?tab=concepts&conceptId=${id}`,
      question: `${app}/think?tab=questions&questionId=${id}`,
      view: `${app}/wiki/workspace?page=${id}`,
      wiki_page: `${app}/wiki/workspace?page=${id}`,
      edition: `${app}/editions/${id}`,
      thread: `${app}/threads/${id}`,
      handoff: `${app}/away?handoff=${id}`,
      piece: `${app}/museum?piece=${id}`
    }[hit.kind] || app;
  }

  /* One question to everything the reader keeps. The library, Think, the
     wiki and held views answer through the retrieval the in-app partner
     uses; Editions answer beside it. A surface that could not answer is
     named, never read as empty. A refused credential fails outright. */
  async recall({ query, limit = 8 } = {}) {
    const q = cleanText(query);
    if (!q) throw new NoeisApiError('query is required.', { status: 400 });
    const asks = {
      library: () => this.request('/api/recall', { query: { q, limit } })
        .then(payload => normalizeArrayPayload(payload, 'results').map(hit => ({ ...hit, open: 'read' }))),
      editions: () => this.searchEditions({ query: q, limit: Math.min(limit, 5) }).then(editions => editions.map(edition => ({
        kind: 'edition',
        id: edition.id,
        title: edition.title,
        passage: edition.matches[0]?.finding || edition.headline || edition.standfirst || '',
        updatedAt: edition.windowEnd || edition.updatedAt || null,
        open: 'get_edition'
      })))
    };
    const kinds = Object.keys(asks);
    const settled = await Promise.allSettled(kinds.map(kind => asks[kind]()));
    const refused = settled.find(entry => entry.status === 'rejected' && [401, 403].includes(entry.reason?.status));
    if (refused) throw refused.reason;
    if (settled.every(entry => entry.status === 'rejected')) throw settled[0].reason;
    const results = [];
    const unavailable = [];
    settled.forEach((entry, index) => {
      if (entry.status === 'fulfilled') results.push(...entry.value.map(hit => ({ ...hit, link: this.linkFor(hit) })));
      else unavailable.push({ kind: kinds[index], error: String(entry.reason?.message || entry.reason) });
    });
    return { query: q, results, ...(unavailable.length ? { unavailable } : {}) };
  }

  /* Where the reader stands, on a topic or in general, each item linked:
     the views they hold, their notes and marks, the questions they are
     asking, what their reading added this week, and what agents left in
     pencil, kept apart. Their taste is a summary, not a list, and has no link. */
  brief({ topic = '' } = {}) {
    return this.request('/api/brief', { query: { topic: cleanText(topic) } }).then(({ topic: asked, ...groups }) => ({
      topic: asked,
      ...Object.fromEntries(Object.entries(groups).map(([kind, hits]) => [kind, Array.isArray(hits) ? hits.map(hit => ({ ...hit, link: this.linkFor(hit) })) : hits]))
    }));
  }

  /* Work handed to an agent. Taking one brings the brief on it, so the agent
     starts where the reader stopped; finishing says what it did, what is
     still open and what it would do next, and lists what it wrote. */
  /* The Museum: the reader's wall of the few pieces that shaped how they
     think. An agent hangs, relabels and takes down pieces as the reader does,
     in pencil: a pencilled piece stays off the public wall until the reader
     inks it. Each piece comes back linked to where the reader sees it. */
  museumWall(payload) {
    const museum = payload?.museum || {};
    return {
      ...museum,
      pieces: (museum.pieces || []).map(piece => ({ ...piece, link: this.linkFor({ kind: 'piece', id: piece.accession }) })),
      ...(payload?.kept ? { keptNotHung: payload.kept } : {}),
      ...(payload?.accession ? { accession: payload.accession } : {})
    };
  }

  getMuseum() {
    return this.request('/api/museum').then(payload => this.museumWall(payload));
  }

  getMuseumSource({ kind, id } = {}) {
    return this.request(`/api/museum/sources/${encodeURIComponent(kind)}/${encodeURIComponent(id)}`);
  }

  hangMuseumPiece({ kind, id, ...detail } = {}) {
    return this.request('/api/museum/pieces', { method: 'POST', body: { kind, id, ...detail } }).then(payload => this.museumWall(payload));
  }

  updateMuseumPiece({ accession, ...detail } = {}) {
    return this.request(`/api/museum/pieces/${encodeURIComponent(accession)}`, { method: 'PATCH', body: detail }).then(payload => this.museumWall(payload));
  }

  rehangMuseum({ order } = {}) {
    return this.request('/api/museum/order', { method: 'PUT', body: { order } }).then(payload => this.museumWall(payload));
  }

  takeDownMuseumPiece({ accession } = {}) {
    return this.request(`/api/museum/pieces/${encodeURIComponent(accession)}`, { method: 'DELETE' }).then(payload => this.museumWall(payload));
  }

  handOff({ ask, context, to } = {}) {
    return this.request('/api/handoffs', { method: 'POST', body: { ask, context, to } })
      .then(handoff => ({ ...handoff, link: this.linkFor(handoff) }));
  }

  async takeHandoff({ handoffId } = {}) {
    const handoff = await this.request(`/api/handoffs/${encodeURIComponent(handoffId)}/take`, { method: 'POST', body: {} });
    // A second reading already carries the entire source. No wider library search.
    if ('source' in handoff) return { handoff: { ...handoff, link: this.linkFor(handoff) } };
    const { handedToYou, ...brief } = await this.brief({ topic: [handoff.context?.title, handoff.ask].filter(Boolean).join(': ') });
    return { handoff: { ...handoff, link: this.linkFor(handoff) }, brief };
  }

  finishHandoff({ handoffId, did, open, next } = {}) {
    return this.request(`/api/handoffs/${encodeURIComponent(handoffId)}/finish`, { method: 'POST', body: { did, open, next } })
      .then(handoff => ({ ...handoff, link: this.linkFor(handoff), wrote: handoff.wrote.map(item => ({ ...item, link: this.linkFor(item) })) }));
  }

  // Where the agent put something of the reader's to work.
  cite({ id, where } = {}) {
    return this.request('/api/cite', { method: 'POST', body: { id, where } });
  }

  /* Anything recall returned, in full: an article with its highlights and
     margin notes, a Think note, or a wiki page. */
  read({ id }) {
    return this.request(`/api/recall/read/${encodeURIComponent(id)}`)
      .then(source => ({ ...source, link: this.linkFor(source) }));
  }

  /* What changed after a journal line, oldest first: each line a record
     (`kind:id`), the change, and whose hand made it. */
  changes({ after = '', limit } = {}) {
    const query = new URLSearchParams({ ...(after ? { after } : {}), ...(limit ? { limit: String(limit) } : {}) });
    return this.request(`/api/changes${query.size ? `?${query}` : ''}`);
  }

  /* What a source added, each connection with where it opens. */
  added({ id }) {
    return this.request(`/api/added/${encodeURIComponent(id)}`)
      .then(({ added }) => ({ added: added.map(connection => ({ ...connection, link: this.linkFor(hitOf(connection.to)) })) }));
  }

  getEdition({ editionId } = {}) {
    const id = pickId(editionId);
    if (!id) {
      return Promise.reject(new NoeisApiError('editionId is required.', { status: 400 }));
    }
    return this.request(`/api/editions/${encodeURIComponent(id)}`).then(edition => ({
      ...edition,
      id: pickId(edition)
    }));
  }

  /* The API answers 202 the moment it accepts a source and does the real work
     after. An agent that reads that receipt as an outcome reports "ingested"
     for a source nothing ever claimed. So wait for the verdict, and say what
     the verdict leaves the caller to do — suggestedCreatePage is the whole
     door out of `ignored`, and nobody was finding it. */
  async ingestSource({ source, waitMs = INGEST_WAIT_MS } = {}) {
    const run = await this.request('/api/wiki/ingest', { method: 'POST', body: { source } });
    return this.awaitIngestRun(run, { waitMs });
  }

  async awaitIngestRun(run, { waitMs = INGEST_WAIT_MS, intervalMs = INGEST_POLL_MS } = {}) {
    const runId = String(run?.runId || '');
    if (!runId) return run;
    const deadline = Date.now() + Math.max(0, waitMs);
    let latest = run;
    while (UNSETTLED_INGEST_STATUSES.has(String(latest?.status || ''))) {
      if (Date.now() >= deadline) {
        return { ...latest, nextStep: `Still processing. Call get_ingest_run with runId ${runId} to see how it landed.` };
      }
      await sleep(intervalMs);
      latest = await this.getIngestRun({ runId });
    }
    return { ...latest, nextStep: ingestNextStep(latest) };
  }

  draftPage({ pageId } = {}) {
    return this.request(`/api/wiki/pages/${encodeURIComponent(pageId)}/ai/draft`, {
      method: 'POST',
      body: {}
    }).then(normalizeFullPage);
  }

  askPage({ pageId, question } = {}) {
    return this.request(`/api/wiki/pages/${encodeURIComponent(pageId)}/ask`, {
      method: 'POST',
      body: { question }
    }).then(normalizeFullPage);
  }

  promoteAnswer({ pageId, discussionId, newTitle, title } = {}) {
    return this.request(`/api/wiki/pages/${encodeURIComponent(pageId)}/discussions/${encodeURIComponent(discussionId)}/promote`, {
      method: 'POST',
      body: { title: newTitle || title }
    }).then(payload => ({
      ...payload,
      page: payload?.page ? normalizeFullPage(payload.page) : null,
      sourcePage: payload?.sourcePage ? normalizeFullPage(payload.sourcePage) : null,
      pageId: pickId(payload?.page)
    }));
  }

  lintWiki({ scope, pageId } = {}) {
    return this.request('/api/wiki/lint', {
      method: 'POST',
      body: { scope, pageId }
    });
  }

  applyAutolink({ pageId, targetPageId } = {}) {
    return this.request(`/api/wiki/pages/${encodeURIComponent(pageId)}/autolinks/${encodeURIComponent(targetPageId)}/apply`, {
      method: 'POST',
      body: {}
    }).then(normalizeFullPage);
  }

  addSource({ pageId, source } = {}) {
    return this.request(`/api/wiki/pages/${encodeURIComponent(pageId)}/sources`, {
      method: 'POST',
      body: source
    }).then(normalizeFullPage);
  }

  removeSource({ pageId, sourceRefId } = {}) {
    return this.request(`/api/wiki/pages/${encodeURIComponent(pageId)}/sources/${encodeURIComponent(sourceRefId)}`, {
      method: 'DELETE'
    }).then(normalizeFullPage);
  }

  updateSchema({ content } = {}) {
    return this.request('/api/wiki/schema', {
      method: 'PUT',
      body: { content }
    });
  }

  acceptProposal({ proposalId } = {}) {
    return this.request(`/api/wiki/proposals/${encodeURIComponent(proposalId)}/accept`, {
      method: 'POST',
      body: {}
    }).then(payload => ({
      ...payload,
      page: payload?.page ? normalizeFullPage(payload.page) : null,
      pageId: pickId(payload?.page)
    }));
  }

  dismissProposal({ proposalId, reason } = {}) {
    return this.request(`/api/wiki/proposals/${encodeURIComponent(proposalId)}/dismiss`, {
      method: 'POST',
      body: { reason }
    });
  }

  mergeProposal({ proposalId, pageId } = {}) {
    return this.request(`/api/wiki/proposals/${encodeURIComponent(proposalId)}/merge`, {
      method: 'POST',
      body: { pageId }
    });
  }
}
