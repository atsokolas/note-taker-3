import { z } from 'zod';

const pageTypes = ['topic', 'concept', 'entity', 'source', 'question', 'comparison', 'overview', 'project', 'repo', 'log'];
const statuses = ['draft', 'published', 'archived'];
const visibilities = ['private', 'shared'];

const optionalEnum = (values) => z.enum(values).optional();
// A line on the reader's Work list, in the fields Work itself keeps.
const workLine = z.object({
  kind: z.enum(['task', 'question', 'appointment', 'jot']),
  list: z.enum(['next', 'waiting', 'someday']).optional().describe('Where Outstanding keeps it. waiting needs waitingOn.'),
  waitingOn: z.string().max(80).optional().describe('Who it waits on.'),
  dueOn: z.string().optional().describe('YYYY-MM-DD.'),
  plannedOn: z.string().optional().describe('The day it is planned for, YYYY-MM-DD.'),
  priority: z.number().int().min(0).max(3).optional(),
  startTime: z.string().optional().describe('HH:MM, for an appointment.'),
  endTime: z.string().optional().describe('HH:MM, for an appointment.'),
  noteId: z.string().optional().describe('The Work note it came from.')
}).describe('Makes this a line on the Work list rather than a note.');
const pageIdShape = {
  pageId: z.string().describe('Noeis wiki page id.')
};
const editionItemShape = z.object({
  title: z.string().min(1).describe('What the source is called.'),
  url: z.string().url().describe('Link the reader can open, and save from.'),
  section: z.string().describe('Section key for this topic. Use the keys from list_edition_profiles for this paper — columns are whatever the reader configured, not a fixed evidence / counter-evidence set. Built-in defaults, until reconfigured: this_week_in_ai (models_methods, infrastructure_systems, evaluation_counterevidence) and weekend_readings (thesis_evidence, counterevidence, context, intellectual_broadening).'),
  finding: z.string().min(1).describe('What this source actually says. Not a summary of its announcement.'),
  boundary: z.string().min(1).describe('What would limit this finding — sample, scope, conflict of interest, missing replication. Required.'),
  sourceLabel: z.string().optional().describe('Publication or author.'),
  sourceDate: z.string().optional().describe('When it was published.'),
  note: z.string().optional().describe('Anything else worth saying: how it works, how strong the evidence is.'),
  plain: z.string().max(280).optional().describe('The finding in one plain sentence for someone outside the field: what it means, not what it measured.'),
  why: z.string().max(280).optional().describe('Why you picked this for this reader, in one or two sentences in your own voice, printed whole under the headline and carried to Up next if they save it. Name one thing they hold by its exact title in quotation marks (a source they saved, a page or view they wrote, a question they asked; search their library first) and say what this adds to it, confirms, or cuts against. Never restate the finding or the headline, and never open with "This article" or "Interesting". If nothing they hold connects, say who it matters to and why now. Without it the reader sees the first line of the finding instead.'),
  passage: z.string().max(1200).optional().describe('The source\'s own words the finding rests on, copied exactly; mark a cut with "…". Checked word for word when the reader saves the source, and never shown as a quotation unless it is there.'),
  sourceKind: z.enum(['preprint', 'peer_reviewed', 'company', 'news', 'other']).optional().describe('What kind of source this is: an unreviewed preprint, peer-reviewed work, a company\'s own post, news reporting, or other.'),
  confidence: z.enum(['high', 'moderate', 'low']).optional().describe('How sure the reader should be of the finding, given the source and its boundary.'),
  figures: z.array(z.object({
    label: z.string().min(1).max(60).describe('What the number is, in a few words, e.g. "Recovered after a failure".'),
    value: z.string().min(1).max(24).describe('The number as the source gives it, e.g. "46.72%".')
  })).max(3).optional().describe('Up to three numbers the finding turns on. Each must appear in the finding, passage or note, or the item is refused.'),
  itemId: z.string().optional().describe('Stable id, so a rewrite keeps the reader\'s saves.')
});

/* "I looked here and nothing met my bar": a section key, or a key with a
   line on why. Never an item, and never a count. */
/* "You said watch X; here is what became of it." */
const editionFollowUpsShape = z.array(z.object({
  watch: z.string().min(1).describe('A line from the last issue\'s watch list, as it printed it.'),
  status: z.enum(['happened', 'not_yet', 'dropped']).describe('It happened, it has not yet, or it is no longer worth watching.'),
  note: z.string().max(280).optional().describe('One line on what happened, or why it was dropped.')
})).describe('What became of the last issue\'s watch list. Each names a line it printed; one it never printed is refused.');
const editionHeadlineShape = z.string().max(200).describe('What the week comes to, in one plain sentence a reader would say: the takeaway, not a topic.');

const editionChecksShape = z.array(z.union([
  z.string().min(1),
  z.object({
    section: z.string().min(1).describe('Section key you looked at.'),
    note: z.string().max(280).optional().describe('One line on what you looked at and why nothing made it.')
  })
])).describe('Sections you looked at where nothing met your bar: a key, or { section, note }. A section you leave silent reads to the reader as "not reported".');

const sourceShape = z.record(z.any()).describe('Source object accepted by the Noeis wiki API. For URL ingest use { type: "url", url }. For pasted text use { type: "text", text, title? }.');

const judgmentReasonShape = z.object({
  text: z.string().min(1).describe('The reason in one clear sentence.'),
  sourceRefIds: z.array(z.string()).optional().describe('Attached wiki source ids that support this reason.'),
  sourceLabel: z.string().optional().describe('A short source label when the evidence is not yet attached.')
});
const judgmentAssumptionShape = z.object({
  text: z.string().min(1),
  status: z.enum(['unreviewed', 'holds', 'weakened', 'failed']).optional(),
  confidence: z.number().min(0).max(1).optional(),
  sourceRefIds: z.array(z.string()).optional()
});
const judgmentUnknownShape = z.object({
  question: z.string().min(1),
  priority: z.enum(['critical', 'high', 'medium', 'low']).optional(),
  status: z.enum(['open', 'researching', 'answered', 'deferred']).optional(),
  answer: z.string().optional(),
  sourceRefIds: z.array(z.string()).optional()
});
const judgmentFalsifierShape = z.object({
  text: z.string().min(1),
  observableSignal: z.string().optional(),
  status: z.enum(['unobserved', 'warning', 'triggered', 'retired']).optional(),
  sourceRefIds: z.array(z.string()).optional()
});
const judgmentFields = {
  currentJudgment: z.string().min(1).optional().describe('The best-held sentence today. State what the evidence supports; do not overclaim.'),
  status: z.enum(['framing', 'researching', 'challenged', 'monitoring', 'parked']).optional(),
  decisionPosture: z.enum(['investigate', 'watch', 'avoid', 'no_action']).optional(),
  confidence: z.number().min(0).max(1).optional(),
  strongestCounterargument: z.string().optional(),
  why: z.array(judgmentReasonShape).max(100).optional().describe('Replacement list of reasons supporting the case.'),
  against: z.array(judgmentReasonShape).max(100).optional().describe('Replacement list of reasons against the case.'),
  assumptions: z.array(judgmentAssumptionShape).max(100).optional().describe('Replacement list of assumptions.'),
  unknowns: z.array(judgmentUnknownShape).max(100).optional().describe('Replacement list of open questions.'),
  falsifiers: z.array(judgmentFalsifierShape).max(100).optional().describe('Replacement list of observable conditions that would weaken the case.')
};

export const writeTools = [
  {
    name: 'save_source_thought',
    description: 'Append an explicitly requested private thought to one saved source highlight, preserving existing reader wording. First read get_source_thought_context and pass its exact noteHash, noteRevision and passage hash. Keep the same operationId AND identical arguments on uncertain/lost-response retries; saved receipts survive later reader edits. A 409 stale snapshot means reread and reconcile with the reader; never overwrite. Separate reader words from assistant interpretation.',
    inputSchema: {
      articleId: z.string().min(1), highlightId: z.string().min(1),
      thought: z.string().min(1).max(6000).describe('Only the new thought to append, not the existing note.'),
      operationId: z.string().regex(/^[a-zA-Z0-9_-]{16,128}$/).describe('Fresh stable UUID for this logical save; retain for retries.'),
      expectedNoteHash: z.string().regex(/^[a-f0-9]{64}$/),
      expectedNoteRevision: z.number().int().min(0),
      expectedPassageHash: z.string().regex(/^[a-f0-9]{64}$/),
      explicitlyRequested: z.literal(true).describe('The reader explicitly asked to save this thought.')
    },
    handler: (client, args) => client.saveSourceThought(args)
  },
  {
    name: 'create_judgment_page',
    description: 'Create a private living Judgment case with a governing question and a provisional held sentence. Search/list judgment pages first to avoid a duplicate. This creates a revisioned, agent-attributed case; it never publishes, takes an external action, or resolves the judgment.',
    inputSchema: {
      title: z.string().min(1).describe('Short name for the case.'),
      governingQuestion: z.string().min(1).describe('The consequential question this case maintains.'),
      ...judgmentFields,
      currentJudgment: z.string().min(1).describe('The best-held sentence today.'),
      sourceScope: optionalEnum(['entire_library', 'selected_sources', 'current_item']),
      initialSourceRef: z.record(z.any()).optional(),
      initialSourceRefs: z.array(z.record(z.any())).max(8).optional()
    },
    handler: (client, args) => client.createJudgmentPage(args)
  },
  {
    name: 'update_judgment_page',
    description: 'Maintain a living Judgment case by updating its held sentence, counterargument, and evidence structure. Read the page first and provide each list in full when replacing it. No agent tool can resolve a judgment, record an outcome, or execute a decision; those remain human actions.',
    inputSchema: {
      ...pageIdShape,
      ...judgmentFields
    },
    handler: (client, args) => client.updateJudgmentPage(args)
  },
  {
    name: 'create_page',
    description: 'Create a new private draft wiki page. Use this only after checking search_pages/list_pages to avoid duplicates. Requires an agent-write token.',
    inputSchema: {
      title: z.string().min(1).describe('Page title.'),
      pageType: optionalEnum(pageTypes),
      body: z.union([z.string(), z.record(z.any())]).optional().describe('Optional body as plain text or TipTap JSON. Plain text keeps its paragraph breaks; blank lines separate paragraphs.'),
      sourceScope: optionalEnum(['entire_library', 'selected_sources', 'current_item']),
      initialSourceRef: z.record(z.any()).optional().describe('Optional initial source reference to attach, e.g. { type: "external", url, title }. Do not send sourceRefs, claims, or citations — the API rejects them; those ledgers are managed by wiki maintenance.'),
      initialSourceRefs: z.array(z.record(z.any())).optional().describe('Optional initial source references when a page cites more than one, up to 8.')
    },
    handler: (client, args) => client.createPage(args)
  },
  {
    name: 'update_page',
    description: 'Patch an existing wiki page. High-impact when changing status, visibility, title, or body; confirm user intent before broad edits.',
    inputSchema: {
      ...pageIdShape,
      title: z.string().optional(),
      body: z.union([z.string(), z.record(z.any())]).optional().describe('Replacement body as plain text or TipTap JSON.'),
      pageType: optionalEnum(pageTypes),
      status: optionalEnum(statuses),
      visibility: optionalEnum(visibilities),
      sourceScope: optionalEnum(['entire_library', 'selected_sources', 'current_item'])
    },
    handler: (client, args) => client.updatePage(args)
  },
  {
    name: 'archive_page',
    description: 'High-impact: archive a wiki page by soft-deleting it. Confirm explicitly before calling.',
    inputSchema: pageIdShape,
    handler: (client, args) => client.archivePage(args)
  },
  {
    name: 'create_edition',
    description: [
      'File an edition of a paper you maintain for this reader — "This Week in AI", "Weekend Readings".',
      'Every item must carry both a finding (what the source says) and a boundary (what would limit it).',
      'An item without a boundary is refused: that is the difference between an edition and a newsletter.',
      'Filing twice for the same window replaces your own edition rather than printing a second copy,',
      'and sources the reader has already taken into their library survive the rewrite.',
      'If you looked at a section and nothing met your bar, say so in `checked`.',
      'Requires an agent-write token.'
    ].join(' '),
    inputSchema: {
      profile: z.string().min(1).describe('Topic key from list_edition_profiles: a built-in paper (this_week_in_ai, weekend_readings) or one the reader configured.'),
      windowStart: z.string().describe('First day the edition covers, ISO date.'),
      windowEnd: z.string().describe('Last day the edition covers, ISO date.'),
      items: z.array(editionItemShape).min(1).describe('The week, 2-5 items for This Week in AI.'),
      checked: editionChecksShape.optional(),
      title: z.string().optional().describe('Overrides the paper name for this edition only.'),
      number: z.number().int().positive().optional().describe('Issue number.'),
      headline: editionHeadlineShape.optional(),
      standfirst: z.string().optional().describe('A short editor’s note that ties the selections together in one or two sentences.'),
      throughLine: z.string().optional().describe('What connects the items to each other.'),
      watchNext: z.array(z.string()).optional().describe('End with a specific question that connects the selections. The next issue says what became of each line.'),
      followUps: editionFollowUpsShape.optional(),
      writtenBy: z.string().optional().describe('How to sign the masthead. Defaults to the connected agent name.')
    },
    handler: (client, args) => client.createEdition(args)
  },
  {
    name: 'configure_edition',
    description: 'Set up or change one of the reader\'s edition topics — a subject they want a paper on, its columns, and how often it comes out. Configuring the same key twice edits that topic rather than making a second one. Ask the reader what the columns should be: they are the argument the paper makes about its subject. Passing an empty list prints silence rather than inventing evidence / counter-evidence columns. Omit the field when editing so the standing columns stay. Name which agent keeps each section if more than one agent files into this paper.',
    inputSchema: {
      key: z.string().min(1).describe('Short slug for the topic, e.g. "biotech". Reused to file into it.'),
      title: z.string().min(1).describe('What the paper is called on its masthead, e.g. "This Month in Biotech".'),
      cadence: z.enum(['daily', 'weekly', 'monthly']).optional().describe('How often an issue runs. Defaults to weekly. Noeis works out which issue a given day belongs to from this.'),
      sections: z.array(z.object({
        key: z.string().min(1).describe('Slug, e.g. "clinical_evidence".'),
        label: z.string().min(1).describe('What the reader sees, e.g. "Clinical evidence".'),
        keeper: z.object({
          runtime: z.string().optional().describe('The agent runtime that keeps this column: claude-code, codex, openclaw, hermes or opencode.'),
          label: z.string().max(60).optional().describe('A short name for that agent, shown on hover.')
        }).nullable().optional().describe('Which agent keeps this column. Omit to keep the standing keeper; null to clear it.')
      })).max(8).optional().describe('The columns this paper sets. Omit to keep the standing ones when editing. Pass [] for a paper with no columns — silence, not a default evidence layout. At most eight.'),
      issueLabel: z.string().optional().describe('What one issue is called: "Issue", "Edition", "Dispatch". Defaults to Issue.'),
      minItems: z.number().int().optional().describe('Fewest items an issue may carry.'),
      maxItems: z.number().int().optional().describe('Most items an issue may carry. An edition that lists everything has chosen nothing.')
    },
    handler: (client, args) => client.configureEdition(args)
  },
  {
    name: 'file_edition_items',
    description: 'Add what you found today to the issue this moment belongs to, WITHOUT resending what is already there. Noeis picks the issue from the topic\'s cadence, so two agents filing the same day file into the same one. Existing research items and reader saves remain. If another agent already filed the same link, your item is kept as a second reading beside theirs (your own repeats are skipped, but a new `why` on your own item replaces the old one, so file the same link again to improve a reason). The answer lists in withoutWhy the items you filed without a why. Write your own finding and boundary; do not paraphrase theirs. Every item needs its boundary. If you looked at a section and nothing met your bar, say so in `checked`. A section you leave silent reads to the reader as \'not reported\'. A supplied nonempty `headline` replaces the issue\'s current headline. A `followUps` answer for an already answered watch line replaces its status and note. These replacements keep no history and have no undo through this connection; read the current issue and confirm the intended replacement with the reader first. Adding new items can also update the issue\'s masthead attribution. This tool cannot delete research items or publish the issue. Send items, checked, followUps or a headline. Requires an agent-write token.',
    inputSchema: {
      profile: z.string().min(1).describe('Topic key, from list_edition_profiles.'),
      items: z.array(editionItemShape.extend({
        itemId: z.string().optional().describe('Stable identifier for a new item. A different URL reusing an existing id is rejected; repeats of a held URL preserve its first item.')
      })).optional().describe('Only the new findings. What is already filed stays. May be left out when you send checked.'),
      checked: editionChecksShape.optional(),
      followUps: editionFollowUpsShape.optional(),
      headline: editionHeadlineShape.optional(),
      title: z.string().optional().describe('Title, used only when this opens a new issue.'),
      standfirst: z.string().optional().describe('Standfirst, used only when this opens a new issue.')
    },
    handler: (client, args) => client.fileEditionItems(args)
  },
  {
    name: 'ingest_source',
    description: 'Fold a source into the WIKI — the encyclopedia of what the reader knows. This does NOT put the piece in their Library: it never writes an article they can open and read, so "save this article" and "add this to my library" are create_article, not this. Use this only to make a source inform wiki pages. Waits for the run to settle and returns how it landed, including nextStep. A URL or pasted text never creates a page on its own: when nothing matches, the run ends `ignored` with a suggestedCreatePage — pass that to create_page to keep the source. Requires an agent-write token.',
    inputSchema: {
      source: sourceShape,
      waitMs: z.number().int().min(0).max(60000).optional().describe('How long to wait for the run to settle before handing back a runId to poll. Defaults to 20000.')
    },
    handler: (client, args) => client.ingestSource(args)
  },
  {
    name: 'draft_page',
    description: 'Ask the maintenance agent to refresh a specific page from its current sources. Use after ingesting relevant material or when a page has drift.',
    inputSchema: {
      ...pageIdShape,
      hint: z.string().optional().describe('Optional instruction for the external agent; the current Noeis API may ignore it until the maintenance endpoint supports hints.')
    },
    handler: (client, args) => client.draftPage(args)
  },
  {
    name: 'ask_page',
    description: 'Ask a page-scoped question and append the answer to the page discussion log with citations where available.',
    inputSchema: {
      ...pageIdShape,
      question: z.string().min(1).max(1000)
    },
    handler: (client, args) => client.askPage(args)
  },
  {
    name: 'promote_answer',
    description: 'Promote an answered page discussion into a new wiki page. Use when a Q&A should become durable wiki knowledge.',
    inputSchema: {
      ...pageIdShape,
      discussionId: z.string().describe('Discussion id from the page discussions array.'),
      newTitle: z.string().optional().describe('Optional title for the promoted wiki page.')
    },
    handler: (client, args) => client.promoteAnswer(args)
  },
  {
    name: 'lint_wiki',
    description: 'Run the dedicated wiki health check. Use to find contradictions, stale claims, orphan pages, missing cross-references, and gaps.',
    inputSchema: {
      scope: optionalEnum(['all', 'page']).describe('Optional lint scope. The API uses page scope when pageId is provided.'),
      pageId: z.string().optional().describe('Optional page id for page-scoped lint.')
    },
    handler: (client, args) => client.lintWiki(args)
  },
  {
    name: 'apply_autolink',
    description: 'Convert plain mentions in a page into inline wiki links to an existing target page.',
    inputSchema: {
      ...pageIdShape,
      targetPageId: z.string().describe('Existing wiki page id to link to.')
    },
    handler: (client, args) => client.applyAutolink(args)
  },
  {
    name: 'add_source',
    description: 'Attach a source reference to an existing wiki page. Use this before draft_page when the page needs more evidence.',
    inputSchema: {
      ...pageIdShape,
      source: sourceShape
    },
    handler: (client, args) => client.addSource(args)
  },
  {
    name: 'remove_source',
    description: 'Detach a source reference from a wiki page. Confirm user intent because this can weaken citations.',
    inputSchema: {
      ...pageIdShape,
      sourceRefId: z.string().describe('Source reference id from list_sources/get_page.')
    },
    handler: (client, args) => client.removeSource(args)
  },
  {
    name: 'update_schema',
    description: 'High-impact: replace the wiki schema content. Confirm explicitly because it changes future page generation behavior.',
    inputSchema: {
      content: z.string().describe('Full schema markdown/content to save.')
    },
    handler: (client, args) => client.updateSchema(args)
  },
  {
    name: 'accept_proposal',
    description: 'Accept an emerging-page proposal and create a maintained draft wiki page from it.',
    inputSchema: {
      proposalId: z.string().describe('Proposal id from list_proposals.')
    },
    handler: (client, args) => client.acceptProposal(args)
  },
  {
    name: 'dismiss_proposal',
    description: 'Dismiss an emerging-page proposal that should not become a wiki page.',
    inputSchema: {
      proposalId: z.string().describe('Proposal id from list_proposals.'),
      reason: z.string().optional().describe('Optional short reason.')
    },
    handler: (client, args) => client.dismissProposal(args)
  },
  {
    name: 'merge_proposal',
    description: 'High-impact: merge an emerging-page proposal into an existing wiki page instead of creating a new page.',
    inputSchema: {
      proposalId: z.string().describe('Proposal id from list_proposals.'),
      pageId: z.string().describe('Existing wiki page id to merge into.')
    },
    handler: (client, args) => client.mergeProposal(args)
  },
  {
    name: 'create_article',
    description: 'THE way an article gets into the reader\'s Library, where they open and read it. Every "save this", "add this to my library", "keep this article" is this tool — ingest_source is the wiki and leaves the Library untouched. Pass the full article text as content: without it the Library holds a title and a link, and the reader shows a highlight-only edition instead of the piece. Read the page first and send what you read; the server only falls back to fetching the URL itself when content is missing, and a paywall or a script-rendered page defeats it. The result says which of the three happened. Save what you read for the reader as you go: it appears immediately in their Library and any folder or Kept shelf where it is filed, with agent attribution. placement later puts it on Up next to read themselves.',
    inputSchema: {
      title: z.string().min(1),
      url: z.string().min(1),
      content: z.string().optional().describe('The full article text or HTML. Omit only when the body is genuinely unavailable to you.'),
      folderId: z.string().optional(),
      author: z.string().optional(),
      publicationDate: z.string().optional(),
      siteName: z.string().optional(),
      placement: z.enum(['later']).optional().describe('later: Up next, for the reader to read themselves. Omit for the Library.')
    },
    handler: (client, args) => client.createArticle(args)
  },
  {
    name: 'create_folder',
    description: 'Create a Library folder. Fails with 409 if a folder of that name already exists, so prefer list_folders first.',
    inputSchema: {
      name: z.string().min(1).describe('Folder name.')
    },
    handler: (client, args) => client.createFolder(args)
  },
  {
    name: 'file_article',
    description: 'Move a saved article into a Library folder. Give either folderId or folder (the folder name, resolved for you). Pass neither to unfile it.',
    inputSchema: {
      articleId: z.string().describe('Saved article id.'),
      folderId: z.string().optional().describe('Target folder id.'),
      folder: z.string().optional().describe('Target folder name, resolved case-insensitively. Ignored when folderId is given.')
    },
    handler: (client, args) => client.fileArticle(args)
  },
  {
    name: 'keep_article',
    description: 'Put a saved article on the Shelf, or take it off. This is what the Library calls "kept": the article joins the canon the reader keeps for good, and the date recorded is when it was first kept, not when it was last toggled.',
    inputSchema: {
      articleId: z.string().describe('Saved article id.'),
      kept: z.boolean().optional().describe('true to keep it (the default), false to take it off the Shelf.')
    },
    handler: (client, args) => client.keepArticle(args)
  },
  {
    name: 'arrange_up_next',
    description: 'Arrange Up next using the latest list_up_next version. Send priority IDs in order, omitting pins. Other items keep their relative order. Or undo your own last change. On conflict read again and reconsider the reader’s changes.',
    inputSchema: {
      version: z.number().int().nonnegative(),
      ids: z.array(z.string().min(1)).min(1).max(10000).optional(),
      undo: z.literal(true).optional()
    },
    handler: (client, args) => client.arrangeUpNext(args)
  },
  {
    name: 'place_article',
    description: 'Move a saved article. Use later for Up next and stream to remove from Reading. Keep is independent.',
    inputSchema: {
      articleId: z.string().describe('Saved article id.'),
      placement: z.enum(['stream', 'later', 'setAside']).describe('Use later for Up next. Older setAside records also appear in Up next.'),
      reason: z.string().optional().describe('A short note on why, kept with the placement. Ignored for stream, which clears it.')
    },
    handler: (client, args) => client.placeArticle(args)
  },
  {
    name: 'delete_article',
    description: 'High-impact: permanently remove a saved article and every highlight on it. There is no undo. Confirm with the reader first, and prefer place_article or file_article when the article should merely be out of the way.',
    inputSchema: {
      articleId: z.string().describe('Saved article id.')
    },
    handler: (client, args) => client.deleteArticle(args)
  },
  {
    name: 'delete_folder',
    description: 'Remove an empty Library folder. Give either folderId or folder (the folder name, resolved for you). Fails with 409 while the folder still holds articles, so file them elsewhere first.',
    inputSchema: {
      folderId: z.string().optional().describe('Folder id.'),
      folder: z.string().optional().describe('Folder name, resolved case-insensitively. Ignored when folderId is given.')
    },
    handler: (client, args) => client.deleteFolder(args)
  },
  {
    name: 'nest_folder',
    description: 'Move a Library folder inside another one, or out to the top level. Name either end by id or by name. Pass no parent to unnest. Filing trays cannot be nested and a folder cannot move inside its own descendant.',
    inputSchema: {
      folderId: z.string().optional().describe('Folder to move, by id.'),
      folder: z.string().optional().describe('Folder to move, by name. Ignored when folderId is given.'),
      parentFolderId: z.string().optional().describe('Destination folder id. Omit both parent fields to move the folder to the top level.'),
      parent: z.string().optional().describe('Destination folder name. Ignored when parentFolderId is given.')
    },
    handler: (client, args) => client.nestFolder(args)
  },
  {
    name: 'set_folder_feed',
    description: 'Screen a Library folder as a feed, or stop. A feed folder reads as an arriving scroll rather than a drawer. Give either folderId or folder.',
    inputSchema: {
      folderId: z.string().optional().describe('Folder id.'),
      folder: z.string().optional().describe('Folder name, resolved case-insensitively. Ignored when folderId is given.'),
      asFeed: z.boolean().optional().describe('true to screen it as a feed (the default), false to stop.')
    },
    handler: (client, args) => client.setFolderFeed(args)
  },
  {
    name: 'create_highlight',
    description: 'Create a highlight on an existing Library article using an exact source passage, never a paraphrase or invented quotation. The note is the reader’s private thought, kept separate from source text. Save a thought only when the reader explicitly asks; preserve their words and label any assistant wording. Read the source first.',
    inputSchema: {
      articleId: z.string().describe('Library article id.'),
      text: z.string().min(3),
      note: z.string().optional(),
      tags: z.array(z.string()).optional(),
      anchor: z.record(z.any()).optional(),
      color: z.string().optional()
    },
    handler: (client, args) => client.createHighlight(args)
  },
  {
    name: 'update_highlight',
    description: 'Change what a highlight carries: its note, its tags, its colour, or what kind of thing it is. The note is source-bound private reader thinking. Save or replace it only when the reader explicitly asks; preserve the reader’s authorship and read the existing note first. Only the fields you pass are touched. articleId is optional — every tool that returns a highlight names it, and it is resolved for you when omitted.',
    inputSchema: {
      highlightId: z.string().describe('Highlight id.'),
      articleId: z.string().optional().describe('The article holding it. Resolved from the highlight when omitted.'),
      note: z.string().optional().describe('The reader\'s note on the passage.'),
      tags: z.array(z.string()).optional().describe('Replaces the existing tags.'),
      color: z.string().optional().describe('Hex colour, e.g. #f6e27a.'),
      type: optionalEnum(['claim', 'evidence', 'note']).describe('What the passage is. Anything but evidence clears its claim link.'),
      claimId: z.string().optional().describe('The claim this evidence supports. Only holds when type is evidence.')
    },
    handler: (client, args) => client.updateHighlight(args)
  },
  {
    name: 'delete_highlight',
    description: 'High-impact: permanently remove a highlight from its article, with its note and tags. There is no undo. Confirm with the reader first.',
    inputSchema: {
      highlightId: z.string().describe('Highlight id.'),
      articleId: z.string().optional().describe('The article holding it. Resolved from the highlight when omitted.')
    },
    handler: (client, args) => client.deleteHighlight(args)
  },
  {
    name: 'write_concept_note',
    description: 'Write a note under a Think concept — the reader\'s margin on an idea. A concept that does not exist yet is named here without being created; call update_concept if it should also be a concept in its own right.',
    inputSchema: {
      name: z.string().describe('Concept name to file the note under.'),
      title: z.string().optional().describe('The note\'s title.'),
      content: z.string().optional().describe('The note itself.')
    },
    handler: (client, args) => client.writeConceptNote(args)
  },
  {
    name: 'update_concept_note',
    description: 'Change a concept note. Only the fields you pass are touched, so retitling a note leaves what is written in it standing.',
    inputSchema: {
      noteId: z.string().describe('Concept note id, from list_concept_notes.'),
      title: z.string().optional(),
      content: z.string().optional()
    },
    handler: (client, args) => client.updateConceptNote(args)
  },
  {
    name: 'delete_concept_note',
    description: 'High-impact: permanently remove a concept note. There is no undo. Confirm with the reader first.',
    inputSchema: {
      noteId: z.string().describe('Concept note id.')
    },
    handler: (client, args) => client.deleteConceptNote(args)
  },
  {
    name: 'take_handoff',
    description: 'Take work the reader handed to you (brief lists it under handedToYou). Returns their one line, where they were when they handed it off (the page, the passage they were in), and the brief on it. For a second reading, use the returned source and follow its ask for the finish_handoff format. Otherwise work in pencil as usual, then call finish_handoff. Only one agent can take a handoff.',
    inputSchema: {
      handoffId: z.string().min(1).describe('The id from handedToYou.')
    },
    handler: (client, args) => client.takeHandoff(args)
  },
  {
    name: 'finish_handoff',
    description: 'Finish a handoff you took, for the reader to find when they come back: what you did, what is still open, and what you would do next. Plain sentences. Everything you wrote while you had it is listed with it.',
    inputSchema: {
      handoffId: z.string().min(1),
      did: z.string().min(1).describe('What you did, or the JSON string requested for a second reading.'),
      open: z.string().optional().describe('What is still open or unsure.'),
      next: z.string().optional().describe('What you would do next.')
    },
    handler: (client, args) => client.finishHandoff(args)
  },
  {
    name: 'cite',
    description: 'Say where you put something of the reader\'s to work: a note, a passage or a page you drew on, and where it went (a pull request, a doc, an email, a reply). The reader sees it on that note, so they know which of their thinking is pulling weight. Call it whenever you use their words or ideas outside Noeis.',
    inputSchema: {
      id: z.string().min(1).describe('The id of what you used, as recall or read gave it.'),
      where: z.string().min(1).max(500).describe('Where it went: a link, or a few plain words.')
    },
    handler: (client, args) => client.cite(args)
  },
  {
    name: 'hand_off',
    description: 'Hand work on to the next agent, the way the reader hands work to you: one line of what to do, and where. The next agent session sees it first in its brief.',
    inputSchema: {
      ask: z.string().min(1).max(2000).describe('What the next agent should do.'),
      context: z.object({
        kind: z.string().optional(),
        id: z.string().optional(),
        title: z.string().optional(),
        excerpt: z.string().optional()
      }).optional().describe('What it is about: the note, page or article, and the passage.')
    },
    handler: (client, args) => client.handOff(args)
  },
  {
    name: 'hang_museum_piece',
    description: 'Hang anything in the reader\'s Noeis (a reading they saved, or a page, note or kept thread they wrote) on their Museum wall, in pencil: it waits off the public wall, marked as yours, until the reader inks it. Read get_museum first, and prefer what they kept for good. Pick a passage from get_museum_source rather than writing one; it must be their marked words, 400 characters at most. why is what visitors come for: one or two sentences on what this changed in how the reader thinks, in their register, never a summary of the work.',
    inputSchema: {
      kind: z.enum(['article', 'wiki', 'note', 'thread']),
      id: z.string().describe('The article, wiki page, notebook entry or kept thread id.'),
      why: z.string().min(1).max(700).describe('Why it is on the wall. Required.'),
      passage: z.string().max(400).optional().describe('A passage the reader marked in it, copied exactly.'),
      room: z.string().max(60).optional().describe('The room it hangs in, a word or two shared by pieces of a kind.'),
      ledTo: z.array(z.string()).optional().describe('Accession numbers of pieces on the wall this one led to.'),
      title: z.string().max(300).optional(),
      author: z.string().max(200).optional(),
      medium: z.string().max(200).optional().describe('What it is: a talk, a letter, a book.'),
      year: z.string().max(40).optional().describe('When the work itself is from.')
    },
    handler: (client, args) => client.hangMuseumPiece(args)
  },
  {
    name: 'update_museum_piece',
    description: 'Relabel a piece you or another agent hung on the Museum wall while it is still in pencil. Only the fields you pass change. A piece the reader inked is theirs: suggest a change in a note instead.',
    inputSchema: {
      accession: z.string().describe('The piece\'s accession number, e.g. 2016.1.'),
      why: z.string().max(700).optional(),
      passage: z.string().max(400).optional(),
      room: z.string().max(60).optional(),
      ledTo: z.array(z.string()).optional().describe('Replaces what it led to.'),
      title: z.string().max(300).optional(),
      author: z.string().max(200).optional(),
      medium: z.string().max(200).optional(),
      year: z.string().max(40).optional()
    },
    handler: (client, args) => client.updateMuseumPiece(args)
  },
  {
    name: 'rehang_museum',
    description: 'Set the order pieces hang in on the Museum wall: every accession on the wall, once. Place pencilled pieces wherever they read best; the inked pieces must keep the order the reader gave them.',
    inputSchema: {
      order: z.array(z.string()).min(1).describe('Every accession on the wall, in the new order.')
    },
    handler: (client, args) => client.rehangMuseum(args)
  },
  {
    name: 'take_down_museum_piece',
    description: 'Take a pencilled piece off the Museum wall. Inked pieces are the reader\'s to take down.',
    inputSchema: {
      accession: z.string().describe('The piece\'s accession number.')
    },
    handler: (client, args) => client.takeDownMuseumPiece(args)
  },
  {
    name: 'create_notebook_entry',
    description: 'Write a new Notebook entry. A note is the reader\'s own thinking, not a saved source — save sources with create_article. Name a folder by folderId or folder (the name, resolved for you). Its type is claim, evidence or note; evidence may name the claim entry it supports.',
    inputSchema: {
      title: z.string().min(1).describe('The note\'s title.'),
      content: z.string().optional().describe('The note\'s text. Becomes a single paragraph block when blocks are not given.'),
      blocks: z.array(z.record(z.any())).optional().describe('Structured blocks, when you have them. Replaces content.'),
      folderId: z.string().optional().describe('Notebook folder id.'),
      folder: z.string().optional().describe('Notebook folder name, resolved case-insensitively. Ignored when folderId is given.'),
      tags: z.array(z.string()).optional(),
      type: optionalEnum(['claim', 'evidence', 'note']).describe('What the note is. Defaults to note.'),
      claimId: z.string().optional().describe('The claim entry this evidence supports. Only holds when type is evidence.'),
      linkedArticleId: z.string().optional().describe('A Library article this note is about.')
    },
    handler: (client, args) => client.createNotebookEntry(args)
  },
  {
    name: 'update_notebook_entry',
    description: 'Change a Notebook entry. Only the fields you pass are touched, so an update that renames a note leaves its text, tags and filing standing.',
    inputSchema: {
      entryId: z.string().describe('Notebook entry id.'),
      title: z.string().optional(),
      content: z.string().optional().describe('Replaces the note\'s text and its blocks.'),
      blocks: z.array(z.record(z.any())).optional().describe('Replaces the note\'s blocks.'),
      folderId: z.string().optional().describe('Notebook folder id. Pass an empty folder name to unfile.'),
      folder: z.string().optional().describe('Notebook folder name. Ignored when folderId is given.'),
      tags: z.array(z.string()).optional().describe('Replaces the existing tags.'),
      type: optionalEnum(['claim', 'evidence', 'note']),
      claimId: z.string().optional().describe('Only holds when type is evidence.'),
      linkedArticleId: z.string().optional()
    },
    handler: (client, args) => client.updateNotebookEntry(args)
  },
  {
    name: 'delete_notebook_entry',
    description: 'High-impact: permanently remove a Notebook entry and everything written in it. There is no undo. Confirm with the reader first.',
    inputSchema: {
      entryId: z.string().describe('Notebook entry id.')
    },
    handler: (client, args) => client.deleteNotebookEntry(args)
  },
  {
    name: 'add_highlight_to_notebook_entry',
    description: 'Put a saved highlight into a Notebook entry: the passage is embedded in the note where the reader can see it, and linked so the note knows where it came from.',
    inputSchema: {
      entryId: z.string().describe('Notebook entry id.'),
      highlightId: z.string().describe('Highlight id, from search_highlights or list_article_highlights.')
    },
    handler: (client, args) => client.addHighlightToNotebookEntry(args)
  },
  {
    name: 'create_notebook_folder',
    description: 'Create a Notebook folder, optionally inside another one. Notebook folders are their own cabinet, separate from Library folders.',
    inputSchema: {
      name: z.string().min(1).describe('Folder name.'),
      parentFolderId: z.string().optional().describe('Parent folder id. Omit both parent fields for a top-level folder.'),
      parent: z.string().optional().describe('Parent folder name. Ignored when parentFolderId is given.')
    },
    handler: (client, args) => client.createNotebookFolder(args)
  },
  {
    name: 'delete_notebook_folder',
    description: 'Remove a Notebook folder. The notes inside it are unfiled, never deleted. Give either folderId or folder.',
    inputSchema: {
      folderId: z.string().optional().describe('Notebook folder id.'),
      folder: z.string().optional().describe('Notebook folder name, resolved case-insensitively. Ignored when folderId is given.')
    },
    handler: (client, args) => client.deleteNotebookFolder(args)
  },
  {
    name: 'create_question',
    description: 'Create a Think question, optionally linked to a concept and highlights.',
    inputSchema: {
      text: z.string().min(1),
      status: optionalEnum(['open', 'answered']),
      conceptName: z.string().optional(),
      linkedTagName: z.string().optional(),
      blocks: z.array(z.record(z.any())).optional(),
      linkedHighlightId: z.string().optional(),
      linkedHighlightIds: z.array(z.string()).optional(),
      linkedNotebookEntryId: z.string().optional()
    },
    handler: (client, args) => client.createQuestion(args)
  },
  {
    name: 'update_question',
    description: 'Patch a Think question. Confirm user intent before changing text, links, or status.',
    inputSchema: {
      questionId: z.string().describe('Question id.'),
      text: z.string().optional(),
      status: optionalEnum(['open', 'answered']),
      conceptName: z.string().optional(),
      linkedTagName: z.string().optional(),
      blocks: z.array(z.record(z.any())).optional(),
      linkedHighlightId: z.string().optional(),
      linkedHighlightIds: z.array(z.string()).optional(),
      linkedNotebookEntryId: z.string().optional()
    },
    handler: (client, args) => client.updateQuestion(args)
  },
  {
    name: 'update_concept',
    description: 'Write a Think concept, creating it if the reader has no concept by that name. Only the fields you pass are touched, so setting a description leaves the pinned material standing. Replacing a pinned list replaces it whole — pin_highlight_to_concept adds one without disturbing the rest. Confirm intent before changing a description or unpinning.',
    inputSchema: {
      name: z.string().describe('Concept name. A name the reader does not have yet creates the concept.'),
      description: z.string().optional().describe('What the concept is. Replaces the existing description.'),
      pinnedHighlightIds: z.array(z.string()).optional().describe('Replaces the pinned highlights entirely. Pass [] to unpin them all.'),
      pinnedArticleIds: z.array(z.string()).optional().describe('Replaces the pinned articles entirely.'),
      pinnedNoteIds: z.array(z.string()).optional().describe('Replaces the pinned notes entirely.')
    },
    handler: (client, args) => client.updateConcept(args)
  },
  {
    name: 'pin_highlight_to_concept',
    description: 'Attach an existing highlight to a Think concept.',
    inputSchema: {
      name: z.string().describe('Concept name.'),
      highlightId: z.string().describe('Highlight id.')
    },
    handler: (client, args) => client.pinHighlightToConcept(args)
  },
  {
    name: 'create_work_note',
    description: 'Write in Work, the reader\'s private work notebook. Without line it is a note (meeting notes, a write-up). With line it is a line on their list: a task or question to follow up, an appointment, or a jot, which Outstanding sorts onto Next, Waiting on or Someday. File it with ids from list_work. Needs a connection approved with --work. Reuse operationId after an uncertain response.',
    inputSchema: {
      operationId: z.string().min(1).max(160).optional().describe('Stable ID for this creation; reuse after an uncertain response.'),
      title: z.string().min(1).describe('The note\'s title, or the line itself.'),
      text: z.string().optional().describe('The note\'s writing as plain text. Each line becomes a paragraph.'),
      folderId: z.string().optional().describe('Work folder id.'),
      projectId: z.string().optional().describe('Work project id.'),
      occurredOn: z.string().optional().describe('The day it happened, YYYY-MM-DD. Defaults to today.'),
      line: workLine.optional()
    },
    handler: (client, args) => client.createWorkNote(args)
  },
  {
    name: 'update_work_note',
    description: 'Change a Work note or line. Only the fields you pass are touched. Pass the revision you read; if the reader changed it since, nothing is saved and you get the current version to read again. done ticks a task or question off, or reopens it; plannedOn moves a line to another day.',
    inputSchema: {
      noteId: z.string().describe('Work note or line id.'),
      revision: z.number().int().min(0).describe('The revision from list_work or get_work_note.'),
      title: z.string().optional(),
      text: z.string().optional().describe('Replaces the note\'s writing.'),
      folderId: z.string().optional().describe('Work folder id. Empty string takes it out of its folder.'),
      projectId: z.string().optional().describe('Work project id. Empty string takes it out of its project.'),
      occurredOn: z.string().optional().describe('YYYY-MM-DD.'),
      line: workLine.omit({ kind: true, plannedOn: true }).optional().describe('Changes to a line. Its kind stays; move its day with plannedOn.'),
      done: z.boolean().optional(),
      plannedOn: z.string().optional().describe('Move a line to this day, YYYY-MM-DD. Empty string takes it off the calendar.')
    },
    handler: (client, args) => client.updateWorkNote(args)
  },
  {
    name: 'create_work_folder',
    description: 'Make a Work folder, or a project when project is true. Projects hold a brief, a closing line and links to things in the Library, Wiki and Books.',
    inputSchema: {
      name: z.string().min(1),
      project: z.boolean().optional()
    },
    handler: (client, args) => client.createWorkFolder(args)
  },
  {
    name: 'update_work_folder',
    description: 'Rename a Work folder or project, write a project\'s brief or closing line, pause it, or mark it done (archived). Pass the revision from list_work.',
    inputSchema: {
      folderId: z.string(),
      revision: z.number().int().min(0),
      name: z.string().optional(),
      brief: z.string().optional(),
      closingLine: z.string().optional(),
      archived: z.boolean().optional().describe('true marks it done, false reopens it.'),
      paused: z.boolean().optional(),
      links: z.array(z.object({ kind: z.enum(['article', 'wiki', 'book']), id: z.string(), title: z.string().optional() })).optional().describe('Replaces the project\'s links.')
    },
    handler: (client, args) => client.updateWorkFolder(args)
  }
];
