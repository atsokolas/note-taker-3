import { z } from 'zod';

const pageTypes = ['topic', 'concept', 'entity', 'source', 'question', 'comparison', 'overview', 'project', 'repo', 'log'];
const statuses = ['draft', 'published', 'archived'];
const visibilities = ['private', 'shared'];

const optionalEnum = (values) => z.enum(values).optional();
const pageIdShape = {
  pageId: z.string().describe('Noeis wiki page id.')
};

export const readTools = [
  {
    name: 'funnel',
    description: 'Site-wide signup and activation numbers. Only answers a connection granted admin-read by an admin.',
    inputSchema: {
      days: z.number().int().min(1).max(180).optional().default(30).describe('Number of days to include.')
    },
    handler: (client, args) => client.getFunnel(args)
  },
  {
    name: 'get_museum',
    description: 'Selected works that shaped the reader\'s thinking, displayed in their Museum: the few pieces that shaped how they think, hung in their order, each with its accession number, passage, why it is there, room and what it led to. Pieces in pencil (hung by an agent, not yet inked) carry pencil.agent and are not on the public wall. keptNotHung lists what the reader kept for good and has not hung: the first place to look for what belongs on the wall.',
    inputSchema: {},
    handler: (client) => client.getMuseum()
  },
  {
    name: 'get_museum_source',
    description: 'What one of the reader\'s things would bring to the Museum wall before you hang it: its title, author, year, and the passages they marked in it (each at most 400 characters), plus the piece it already is if it hangs there. own is true only for what the reader wrote themselves (a page, a note, a thread); a reading by someone else has own false and hangs just the same. An article offers its highlights; a wiki page or note its opening; a thread hangs only once the reader kept it.',
    inputSchema: {
      kind: z.enum(['article', 'wiki', 'note', 'thread']),
      id: z.string().describe('The article, wiki page, notebook entry or thread id.')
    },
    handler: (client, args) => client.getMuseumSource(args)
  },
  {
    name: 'connection_info',
    description: 'Verify this exact NOEIS grant with a metadata-only authenticated read. Returns stable workspace identity and enforced scopes without reading or creating user content.',
    inputSchema: {},
    handler: (client) => client.getConnectionInfo()
  },
  {
    name: 'brief',
    description: 'Call this first in a session. Where the reader stands, in one call. Name a topic and get everything of theirs that bears on it, by kind: the views they hold (with their reasons for and against), their notes, the passages they marked, what they saved, the questions they are still asking, and, kept apart under `pencil`, what agents wrote that they have not taken up. Under `added`, what their reading added this week: each source saved lately with the strongest thing it connects to (echoes, answers, argues with, belongs on). With no topic: the views they hold, their open questions, what agents left in pencil, and what they saved last. Each item has a link.',
    inputSchema: {
      topic: z.string().trim().max(500).optional().describe('What the session is about, in plain words. Omit for where the reader stands in general.')
    },
    handler: (client, args) => client.brief(args)
  },
  {
    name: 'recall',
    description: 'Ask everything the reader keeps: saved articles and their highlights with margin notes, Think notes, the questions they are asking, concepts, the views they hold, wiki pages and filed Editions. Ask in plain words, the way you would ask the reader; results are the passages that answer it, best first, each with its source id and a link. Start here for any question about what the reader has read, written or believes. Open a hit with the tool in its `open` field. A hit with `bearsOn` is reading that bears on the reader\'s own note or view of that id. A hit with `pencil` was written by the agent it names and not yet taken up by the reader: never present it as their view. A hit with `connected` lists the connections the reader inked from it or to it (relation, kind, id); open those for what it echoes, answers, argues with or belongs on. Nothing returned means nothing they keep bears on it.',
    inputSchema: {
      query: z.string().trim().min(1).max(500).describe('The question, in plain words.'),
      limit: z.number().int().min(1).max(25).optional().default(8).describe('Most passages to return.')
    },
    handler: (client, args) => client.recall(args)
  },
  {
    name: 'read',
    description: 'Read one thing in full: an article with all its highlights and margin notes, a Think or Work note, a question, a concept or a wiki page. Pass the `id` of a recall hit, or a `kind:id` ref from `changes`.',
    inputSchema: {
      id: z.string().min(1).describe('The id of a recall hit, or a `kind:id` ref from changes.')
    },
    handler: (client, args) => client.read(args)
  },
  {
    name: 'changes',
    description: 'What changed in the reader\'s Noeis since you last looked, oldest first. Each line names a record as `kind:id` (article, note, work_note, page, question, connection), the change (create, update, delete) and whose hand made it (the reader, an agent by name, or Noeis). Keep the last line\'s `id` and pass it as `after` next time; while `more` is true there is another page. Pass a line\'s `ref` to `read` to open the record (connections are not readable on their own). The feed runs about ten seconds behind, so no line is ever skipped; lines are kept 90 days.',
    inputSchema: {
      after: z.string().optional().describe('The id of the last line you saw. Leave out to start from the oldest kept line.'),
      limit: z.number().min(1).max(500).optional().describe('Lines per page, 200 by default.')
    },
    handler: (client, args) => client.changes(args)
  },
  {
    name: 'added',
    description: 'What one saved source added to what the reader already holds, as Noeis connected it: passages they marked elsewhere that it echoes or argues with (`says` is its side), questions of theirs it answers, and wiki pages it belongs on, each quoted with its link. `inked` names a connection the reader took up; without it the connection is Noeis\'s pencil, not yet their view. Pass the `id` of an article or book.',
    inputSchema: {
      id: z.string().min(1).describe('The id of a saved article or book.')
    },
    handler: (client, args) => client.added(args)
  },
  {
    name: 'list_edition_profiles',
    description: 'List the reader\'s edition topics: what each paper is called, its sections, and how often it comes out (daily, weekly, monthly). Call this before filing so you use a topic that exists and a section it actually has.',
    inputSchema: {},
    handler: (client) => client.listEditionProfiles()
  },
  {
    name: 'list_editions',
    description: 'List recurring publication issues (Editions) already filed for this reader, newest window first. Check here before filing so you continue a run rather than starting a second one, and so you know which issue number is next.',
    inputSchema: {
      profile: z.string().optional().describe('Narrow to one paper, e.g. this_week_in_ai.'),
      limit: z.number().min(1).max(500).optional()
    },
    handler: (client, args) => client.listEditions(args)
  },
  {
    name: 'get_edition',
    description: 'Read one filed publication issue (Edition) in full, including which of its sources the reader has taken into their library.',
    inputSchema: {
      editionId: z.string().describe('Noeis edition id.')
    },
    handler: (client, args) => client.getEdition(args)
  },
  {
    name: 'list_pages',
    description: 'Find candidate wiki pages to inspect. Returns lightweight page rows with id, title, pageType, slug, and updatedAt.',
    inputSchema: {
      q: z.string().optional().describe('Optional title/body search query.'),
      status: optionalEnum(statuses),
      visibility: optionalEnum(visibilities),
      pageType: optionalEnum(pageTypes),
      limit: z.number().min(1).max(500).optional().default(100)
    },
    handler: (client, args) => client.listPages(args)
  },
  {
    name: 'list_judgment_pages',
    description: 'List the reader\'s living Judgment cases: the governing question, the held sentence, its status, and confidence. Use this before creating a case so a new line of inquiry does not duplicate an existing judgment.',
    inputSchema: {
      status: optionalEnum(statuses),
      limit: z.number().min(1).max(500).optional().default(100)
    },
    handler: (client, args) => client.listJudgmentPages(args)
  },
  {
    name: 'get_page',
    description: 'Read one full wiki page, including body text, source references, claims, and infobox metadata.',
    inputSchema: pageIdShape,
    handler: (client, args) => client.getPage(args)
  },
  {
    name: 'get_page_markdown',
    description: 'Get a wiki page rendered as Markdown.',
    inputSchema: pageIdShape,
    handler: (client, args) => client.getPageMarkdown(args)
  },
  {
    name: 'search_pages',
    description: 'Search wiki pages by title and body text. Returns page hits with short snippets for choosing what to read next.',
    inputSchema: {
      query: z.string().describe('Search query.'),
      limit: z.number().min(1).max(100).optional().default(20),
      pageType: optionalEnum(pageTypes),
      status: optionalEnum(statuses),
      visibility: optionalEnum(visibilities)
    },
    handler: (client, args) => client.searchPages(args)
  },
  {
    name: 'get_schema',
    description: 'Read the current wiki schema so you can follow the user-defined page taxonomy and structure.',
    inputSchema: {},
    handler: (client) => client.getSchema()
  },
  {
    name: 'get_briefing',
    description: 'Read the current wiki briefing: recent updates, drift, and page counts.',
    inputSchema: {},
    handler: (client) => client.getBriefing()
  },
  {
    name: 'list_sources',
    description: 'List source references attached to a wiki page.',
    inputSchema: pageIdShape,
    handler: (client, args) => client.listSources(args)
  },
  {
    name: 'list_backlinks',
    description: 'List pages that mention or link to the selected wiki page.',
    inputSchema: pageIdShape,
    handler: (client, args) => client.listBacklinks(args)
  },
  {
    name: 'list_activity',
    description: 'List recent wiki-wide activity events, optionally bounded to events since an ISO timestamp.',
    inputSchema: {
      limit: z.number().min(1).max(100).optional().default(50),
      since: z.string().optional().describe('Optional ISO timestamp or date; only events at or after this time are returned.')
    },
    handler: (client, args) => client.listActivity(args)
  },
  {
    name: 'list_revisions',
    description: 'List revision history for a wiki page.',
    inputSchema: {
      ...pageIdShape,
      limit: z.number().min(1).max(100).optional().default(50)
    },
    handler: (client, args) => client.listRevisions(args)
  },
  {
    name: 'list_source_events',
    description: 'List source events that feed wiki maintenance.',
    inputSchema: {
      status: optionalEnum(['pending', 'processing', 'processed', 'failed', 'ignored']),
      limit: z.number().min(1).max(100).optional().default(50)
    },
    handler: (client, args) => client.listSourceEvents(args)
  },
  {
    name: 'get_ingest_run',
    description: 'Get an ingest run and its timeline. A run is background model work that takes minutes, so poll it slowly — every 30 seconds or so — and expect several polls before it settles. ingest_source already waits for you; a run still going when it returns is normal and not a failure, and hammering this in a tight loop only produces a wall of pending answers.',
    inputSchema: {
      runId: z.string().describe('Wiki ingest run id.')
    },
    handler: (client, args) => client.getIngestRun(args)
  },
  {
    name: 'list_proposals',
    description: 'List proposed emerging wiki pages.',
    inputSchema: {},
    handler: (client) => client.listProposals()
  },
  {
    name: 'list_autolinks',
    description: 'List pages the selected wiki page mentions through inline wiki links or autolink suggestions.',
    inputSchema: pageIdShape,
    handler: (client, args) => client.listAutolinks(args)
  },
  {
    name: 'get_lint_run',
    description: 'Get a wiki lint run by id.',
    inputSchema: {
      runId: z.string().describe('Wiki lint run id.')
    },
    handler: (client, args) => client.getLintRun(args)
  },
  {
    name: 'list_folders',
    description: 'List the Library folders, with their ids. Call this before filing an article when you only know a folder by name.',
    inputSchema: {},
    handler: (client) => client.listFolders()
  },
  {
    name: 'list_up_next',
    description: 'Read the ordered Up next queue shared by Home and Library. Includes pinned spots, reading times and the version needed to arrange it.',
    inputSchema: {},
    handler: client => client.listUpNext()
  },
  {
    name: 'search_articles',
    description: 'Search the user library for saved articles. Use this before fetching article detail or article highlights.',
    inputSchema: {
      query: z.string().optional().describe('Optional title, URL, author, or site search query.'),
      placement: optionalEnum(['stream', 'later', 'setAside']).describe('Filter by placement and return in placement order.'),
      offset: z.number().int().min(0).optional().describe('Number of results to skip.'),
      scope: optionalEnum(['all', 'unfiled', 'folder']),
      folderId: z.string().optional(),
      sort: optionalEnum(['recent', 'oldest', 'most-highlighted']),
      limit: z.number().min(1).max(100).optional().default(20)
    },
    handler: (client, args) => client.searchArticles(args)
  },
  {
    name: 'get_article',
    description: 'Read one saved library article including content and embedded highlights.',
    inputSchema: {
      articleId: z.string().describe('Library article id.')
    },
    handler: (client, args) => client.getArticle(args)
  },
  {
    name: 'list_article_highlights',
    description: 'List highlights attached to one saved article.',
    inputSchema: {
      articleId: z.string().describe('Library article id.')
    },
    handler: (client, args) => client.listArticleHighlights(args)
  },
  {
    name: 'search_highlights',
    description: 'Search saved highlights by text, note, tag, or article title. Use this for requests like "fetch my highlight about X".',
    inputSchema: {
      query: z.string().optional().describe('Highlight text/note/tag/article-title query.'),
      tag: z.string().optional(),
      articleId: z.string().optional(),
      folderId: z.string().optional(),
      limit: z.number().min(1).max(100).optional().default(20)
    },
    handler: (client, args) => client.searchHighlights(args)
  },
  {
    name: 'get_highlight',
    description: 'Read one saved highlight by id. Returns null when the highlight cannot be found.',
    inputSchema: {
      highlightId: z.string().describe('Highlight id.')
    },
    handler: (client, args) => client.getHighlight(args)
  },
  {
    name: 'get_source_thought_context',
    description: 'Read one exact saved source passage alongside the reader’s private highlight note and optionally an explicitly linked Notebook entry. Source wording and reader thinking are separate fields. Use for comparison, never present your inference as either author’s words. Returns noteHash, noteRevision and passage hash for a conditional save_source_thought append. This does not save anything.',
    inputSchema: {
      highlightId: z.string().min(1).describe('Saved highlight id, from search_highlights.'),
      entryId: z.string().min(1).optional().describe('Optional Notebook entry already linked to this highlight or its article. Unlinked entries are refused.')
    },
    handler: (client, args) => client.getSourceThoughtContext(args)
  },
  {
    name: 'get_research_candidate',
    description: 'Read the proposed first trusted head or maintenance revision awaiting human review for a Wiki page. A candidate is not accepted knowledge. Return its review status and direct the reader to NOEIS for acceptance; agents cannot accept or reject it.',
    inputSchema: pageIdShape,
    handler: (client, args) => client.getResearchCandidate(args)
  },
  {
    name: 'list_questions',
    description: 'List Think questions, optionally filtered by status, concept, highlight, or notebook entry. Optional limit truncates results; default is unlimited.',
    inputSchema: {
      status: optionalEnum(['open', 'answered']),
      tag: z.string().optional(),
      conceptName: z.string().optional(),
      highlightId: z.string().optional(),
      notebookEntryId: z.string().optional(),
      limit: z.number().int().min(1).optional().describe('Maximum results; omitted returns all.')
    },
    handler: (client, args) => client.listQuestions(args)
  },
  {
    name: 'get_question',
    description: 'Read one Think question by id.',
    inputSchema: {
      questionId: z.string().describe('Question id.')
    },
    handler: (client, args) => client.getQuestion(args)
  },
  {
    name: 'list_concepts',
    description: 'List Think concepts and their current metadata. Optional limit truncates results; default is unlimited.',
    inputSchema: { limit: z.number().int().min(1).optional().describe('Maximum results; omitted returns all.') },
    handler: (client, args) => client.listConcepts(args)
  },
  {
    name: 'get_concept',
    description: 'Read one Think concept by name.',
    inputSchema: {
      name: z.string().describe('Concept name.')
    },
    handler: (client, args) => client.getConcept(args)
  },
  {
    name: 'list_concept_notes',
    description: 'List the notes filed under a Think concept, newest first. These are the reader\'s margin on a concept; the Notebook is where the long form lives.',
    inputSchema: {
      name: z.string().describe('Concept name.')
    },
    handler: (client, args) => client.listConceptNotes(args)
  },
  {
    name: 'list_notebook_entries',
    description: 'List Notebook entries newest first: title, kind, folder, tags and an opening snippet. Read one in full with get_notebook_entry.',
    inputSchema: {
      limit: z.number().int().min(1).max(500).optional().describe('How many entries to return. Defaults to 50.')
    },
    handler: (client, args) => client.listNotebookEntries(args)
  },
  {
    name: 'get_notebook_entry',
    description: 'Read one Notebook entry in full, including its blocks and the highlights embedded in it.',
    inputSchema: {
      entryId: z.string().describe('Notebook entry id.')
    },
    handler: (client, args) => client.getNotebookEntry(args)
  },
  {
    name: 'list_notebook_folders',
    description: 'List the Notebook\'s folders. Notebook folders are their own cabinet, separate from Library folders.',
    inputSchema: {},
    handler: (client) => client.listNotebookFolders()
  },
  {
    name: 'list_work',
    description: 'Return the full unfiltered Work dump: notes, tasks and other items (lines), folders and projects, including trashed items. For to-dos use list_work_actions. Needs a connection approved with --work.',
    inputSchema: {},
    handler: (client) => client.listWork()
  },
  {
    name: 'list_work_actions',
    description: "List the reader's to-dos/tasks in Work: open, non-trashed tasks by default. Filter by list, include completed tasks, and limit results. plannedOn and dueOn are calendar dates; folder and project names are included when available. Requires --work.",
    inputSchema: {
      includeDone: z.boolean().optional().describe('Include completed tasks.'),
      list: z.enum(['new', 'next', 'waiting', 'someday']).optional().describe('Filter by Work list. Use new for To sort.'),
      limit: z.number().int().min(1).max(100).optional().describe('Maximum results (default 50, maximum 100).')
    },
    handler: (client, args) => client.listWorkActions(args)
  },
  {
    name: 'get_work_note',
    description: 'Read one Work note or line in full, with its revision. Pass that revision back to update_work_note.',
    inputSchema: {
      noteId: z.string().describe('Work note or line id, from list_work.')
    },
    handler: (client, args) => client.getWorkNote(args)
  }
];
