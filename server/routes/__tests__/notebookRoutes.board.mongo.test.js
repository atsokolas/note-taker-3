const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const http = require('http');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const { buildNotebookRouter } = require('../notebookRoutes');

const listen = (app) => new Promise((resolve) => {
  const server = http.createServer(app);
  server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` }));
});

test('real Mongo: moving a note on the board files it without touching the writing', async () => {
  const mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 }, instanceOpts: [{ launchTimeout: 60000 }] });
  let server;
  let url;
  try {
    await mongoose.connect(mongo.getUri());
    const { NotebookEntry, NotebookFolder, ReferenceEdge, ConceptNote, Collection, TagMeta } = require('../../models');
    const { buildReferenceBacklinkRouter } = require('../referenceBacklinkRoutes');
    const { buildConceptQuestionBoardRouter } = require('../conceptQuestionBoardRoutes');
    const { buildConceptService } = require('../../services/conceptService');
    const { asObjectIdOrNull } = require('../../utils/notebookIdentity');
    const notebook = require('../../services/notebookBlocks');
    const highlight = new mongoose.Types.ObjectId();
    const Article = {
      countDocuments: async () => 0, aggregate: async () => [],
      findOne: () => ({ select: () => ({ lean: async () => ({ highlights: [{ _id: highlight }] }) }) })
    };
    const userId = new mongoose.Types.ObjectId();
    const stranger = new mongoose.Types.ObjectId();
    const essay = await NotebookEntry.create({ userId, title: 'On moats', blocks: [{ id: 'p1', type: 'paragraph', text: 'Prices stay low.' }] });
    const theirs = await NotebookEntry.create({ userId: stranger, title: 'Not yours' });
    // A note written before the board existed has no board at all.
    const legacy = await NotebookEntry.collection.insertOne({ userId, title: 'Older', blocks: [], createdAt: new Date('2026-08-01'), updatedAt: new Date('2026-08-01') });
    assert.equal(essay.board.stage, 'idea', 'a new note starts as an idea');

    const app = express();
    app.use(express.json());
    const models = {
      authenticateToken: (req, _res, next) => { req.user = { id: String(userId) }; req.agentToken = req.get('x-agent'); next(); },
      mongoose, NotebookEntry, NotebookFolder, ReferenceEdge, ConceptNote, Collection, TagMeta, Article
    };
    app.use(buildNotebookRouter({ ...models, ...notebook, parseClaimId: asObjectIdOrNull, enqueueNotebookEmbedding: () => {} }));
    app.use(buildReferenceBacklinkRouter({ ...models, ...notebook }));
    app.use(buildConceptQuestionBoardRouter(models));
    ({ server, url } = await listen(app));
    const move = async (id, body) => {
      const response = await fetch(`${url}/api/notebook/${id}/board`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
      });
      return { status: response.status, body: await response.json() };
    };

    const writtenAt = essay.updatedAt.getTime();
    const started = await move(essay._id, { stage: 'in_progress' });
    assert.equal(started.status, 200);
    assert.equal(started.body.board.stage, 'in_progress');
    assert.ok(started.body.board.movedAt);

    const done = await move(essay._id, { stage: 'done', archived: true });
    assert.equal(done.body.board.stage, 'done');
    assert.ok(done.body.board.archivedAt, 'archiving keeps the stage it was set down from');
    let stored = await NotebookEntry.findById(essay._id).lean();
    assert.equal(stored.updatedAt.getTime(), writtenAt, 'filing is not writing: updatedAt stays where the writer left it');
    assert.equal(stored.blocks[0].text, 'Prices stay low.');

    const closed = await move(essay._id, { stage: 'done', became: '  Sent to   Sam. ' });
    assert.equal(closed.body.board.became, 'Sent to Sam.', 'closing keeps one plain line of what the piece became');
    assert.equal((await move(essay._id, { stage: 'idea', became: 'x' })).status, 400, 'became belongs to closing');

    const restored = await move(essay._id, { archived: false });
    assert.equal(restored.body.board.archivedAt, null);
    assert.equal(restored.body.board.stage, 'done');

    const older = await move(legacy.insertedId, { stage: 'done' });
    assert.equal(older.status, 200, 'a note from before the board can be filed');
    stored = await NotebookEntry.findById(legacy.insertedId).lean();
    assert.equal(stored.updatedAt.getTime(), new Date('2026-08-01').getTime());

    assert.equal((await move(theirs._id, { stage: 'done' })).status, 404, 'another writer’s note is not found');
    assert.equal((await move('not-an-id', { stage: 'done' })).status, 404);
    assert.equal((await move(essay._id, { stage: 'shipped' })).status, 400);
    assert.equal((await move(essay._id, { archived: 'yes' })).status, 400);
    assert.equal((await move(essay._id, {})).status, 400);
    assert.equal((await NotebookEntry.findById(theirs._id).lean()).board.stage, 'idea');

    const shelf = await fetch(`${url}/api/notebook?summary=1&compact=1`).then(response => response.json());
    const byTitle = Object.fromEntries(shelf.map(row => [row.title, row]));
    assert.equal(byTitle['On moats'].board.stage, 'done', 'the shelf summary carries where each note stands');
    assert.equal(byTitle.Older.board.stage, 'done');
    assert.equal(byTitle['On moats'].lastLine, 'Prices stay low.', 'the summary carries where you stopped writing');
    assert.equal(byTitle.Older.lastLine, '');

    const rows = Array.from({ length: 537 }, (_, index) => ({
      userId, title: 'Idea ' + index, blocks: [{ text: 'Text the desk need not read' }], updatedAt: new Date()
    }));
    rows[0].title = '  Untitled   notebook page  ';
    rows[0].blocks = [{ text: '    ' }, { text: 'Author’s own words' }];
    rows[1].title = '';
    rows[1].blocks = [];
    rows[1].content = '<p>Legacy HTML</p>';
    await NotebookEntry.collection.insertMany(rows);
    await move(essay._id, { stage: 'in_progress' });
    const getDesk = async () => fetch(url + '/api/notebook?summary=1&compact=1&desk=1').then(response => response.json());
    const desk = await getDesk();
    assert.equal(desk.length, 539, 'the full idea count is available even above 500');
    assert.equal(desk.find(row => row.title === 'On moats').lastLine, 'Prices stay low.');
    assert.equal(desk.find(row => row.title === rows[0].title).snippet, 'Author’s own words');
    assert.equal(desk.find(row => row.title === '').snippet, 'Legacy HTML');
    assert.equal(desk.filter(row => row.lastLine !== undefined).length, 1);
    assert.equal(desk.filter(row => row.snippet !== undefined).length, 2);

    const trash = (id, trashed, headers = {}, expectedTrashedAt) => fetch(url + '/api/notebook/' + id + '/trash', {
      method: 'PATCH', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ trashed, expectedTrashedAt })
    });
    const list = () => fetch(url + '/api/notebook/trash');
    const work = await NotebookEntry.create({ userId, knowledgeContext: 'work', title: 'Work', trashedAt: new Date() });
    assert.equal((await trash(work._id, false)).status, 404, 'Work entries cannot be restored from Think');
    assert.equal((await trash(theirs._id, true)).status, 404);
    assert.equal((await trash(essay._id, 'yes')).status, 400);
    assert.equal((await trash(essay._id, true, { 'x-agent': 'denied' })).status, 403);
    assert.equal((await fetch(url + '/api/notebook/trash', { headers: { 'x-agent': 'denied' } })).status, 403);
    assert.equal((await trash(essay._id, true)).status, 200);
    assert.equal((await getDesk()).length, 538);
    assert.equal(await NotebookEntry.findById(essay._id), null, 'normal lookups cannot resurface deleted writing');
    assert.equal((await fetch(url + '/api/notebook/' + essay._id)).status, 404);
    assert.equal((await move(essay._id, { stage: 'idea' })).status, 404);
    const receipt = await list();
    assert.match(receipt.headers.get('cache-control'), /no-store/);
    const deleted = await receipt.json();
    assert.deepEqual(deleted.map(row => row.title), ['On moats']);
    assert.ok(deleted[0].trashedAt);
    assert.equal(deleted[0].blocks, undefined);
    assert.equal((await trash(essay._id, false)).status, 200);
    assert.equal((await trash(essay._id, false)).status, 404, 'an old Undo cannot change an active note');
    assert.deepEqual(await (await list()).json(), []);
    stored = await NotebookEntry.findById(essay._id).lean();
    assert.equal(stored.board.stage, 'in_progress');
    assert.equal(stored.updatedAt.getTime(), writtenAt);
    assert.equal(stored.blocks[0].text, 'Prices stay low.');
    assert.equal((await trash(rows[0]._id, true)).status, 200, 'legacy idea without explicit personal scope');
    const [unnamed] = await (await list()).json();
    assert.equal(unnamed.snippet, 'Author’s own words', 'recognize an unnamed idea in Trash');
    assert.equal((await trash(rows[0]._id, false)).status, 200);

    const folder = await NotebookFolder.create({ userId, name: 'Drafts' });
    const claim = await NotebookEntry.create({ userId, title: 'Claim', type: 'claim', folder: folder._id });
    const evidence = await NotebookEntry.create({ userId, title: 'Evidence', type: 'evidence', claimId: claim._id });
    const other = await NotebookEntry.create({ userId, title: 'Other', type: 'evidence' });
    const reference = { userId, sourceType: 'notebook', sourceId: claim._id, sourceBlockId: 'p', blockPreviewText: 'Private words' };
    await ReferenceEdge.create([
      { ...reference, targetType: 'highlight', targetId: highlight },
      { ...reference, targetType: 'concept', targetTagName: 'test' }
    ]);
    const concepts = buildConceptService(models);
    const checkReferences = async visible => {
      const get = async path => {
        const response = await fetch(url + '/api/' + path);
        assert.equal(response.status, 200, path);
        return response.json();
      };
      for (const path of ['references/for-notebook/' + claim._id, 'references/for-highlight/' + highlight,
        'references/for-article/' + highlight, 'references/for-concept/test', 'articles/' + highlight + '/backlinks']) {
        const { notebookBlocks } = await get(path);
        assert.equal(notebookBlocks.some(row => row.blockPreviewText === 'Private words'), visible, path);
      }
      assert.equal((await concepts.getConceptRelated(userId, 'test')).notes.length, Number(visible));
      assert.equal((await get('concepts/test/timeline?range=all')).notesCreatedPerWeek.length, Number(visible));
      assert.equal((await get('onboarding/summary')).hasLinkedHighlight, visible);
    };
    await checkReferences(true);
    const first = await (await trash(claim._id, true)).json();
    await checkReferences(false);
    const link = (note, organize = false) => fetch(url + '/api/notebook/' + note._id + (organize ? '/organize' : ''), {
      method: organize ? 'PATCH' : 'PUT', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'evidence', claimId: claim._id, title: 'Edited evidence', tags: ['source'] })
    });
    assert.equal((await link(evidence)).status, 200, 'autosave keeps an existing link to a deleted claim');
    assert.equal((await link(evidence, true)).status, 200);
    assert.equal((await link(other)).status, 400, 'new links to deleted claims are refused');
    assert.equal((await link(other, true)).status, 400);
    assert.equal(String((await NotebookEntry.findById(evidence._id)).claimId), String(claim._id));
    assert.equal((await trash(claim._id, false, {}, first.trashedAt)).status, 200);
    assert.equal(String((await NotebookEntry.findById(claim._id)).folder), String(folder._id));
    await checkReferences(true);
    const second = await (await trash(claim._id, true)).json();
    assert.equal((await trash(claim._id, false, {}, first.trashedAt)).status, 409, 'a stale Undo cannot reverse a newer deletion');
    assert.equal((await fetch(url + '/api/notebook/folders/' + folder._id, { method: 'DELETE' })).status, 200);
    assert.equal((await trash(claim._id, false, {}, second.trashedAt)).status, 200);
    assert.equal((await NotebookEntry.findById(claim._id)).folder, null, 'no orphaned folder after restoration');
  } finally {
    server?.close();
    await mongoose.disconnect();
    await mongo.stop();
  }
});
