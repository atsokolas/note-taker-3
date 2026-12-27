const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { buildNotebookRouter } = require('../notebookRoutes');

test('an Edition keeps one editable, cited Notebook entry per owner and selection or answer', async () => {
  const mongo = await MongoMemoryServer.create();
  let listener;
  try {
    await mongoose.connect(mongo.getUri());
    const { NotebookEntry } = require('../../models');
    const owner = String(new mongoose.Types.ObjectId());
    const other = String(new mongoose.Types.ObjectId());
    const app = express();
    app.use(express.json());
    app.use(buildNotebookRouter({
      authenticateToken: (req, _res, next) => {
        req.user = { id: req.get('test-user') };
        req.agentToken = req.get('test-agent');
        next();
      },
      NotebookEntry,
      normalizeItemType: (value, fallback) => value || fallback,
      normalizeTags: () => [],
      syncNotebookReferences: async () => {},
      enqueueNotebookEmbedding: () => {},
      trackEvent: () => {},
      EVENT_NAMES: {}
    }));
    await new Promise(resolve => { listener = app.listen(0, '127.0.0.1', resolve); });
    const url = `http://127.0.0.1:${listener.address().port}/api/notebook`;
    const block = {
      type: 'quote', text: 'Keep these exact words.',
      articleTitle: 'The Paper · Edition 4', sourcePath: '/editions/e4#edition-item-one'
    };
    const post = async (user, source, blocks, headers = {}) => {
      const res = await fetch(url, {
        method: 'POST', headers: { 'content-type': 'application/json', 'test-user': user, ...headers },
        body: JSON.stringify({ source, title: 'A distinction', blocks })
      });
      return { status: res.status, note: await res.json() };
    };
    const keep = (user = owner, quote = block) => post(user, 'edition-selection', [quote]);

    const results = await Promise.all([keep(), keep()]);
    assert.deepEqual(results.map(result => result.status).sort(), [200, 201]);
    const id = results[0].note._id;
    assert.equal(results[1].note._id, id);
    const stored = await NotebookEntry.findById(id).lean();
    for (const [key, value] of Object.entries(block)) assert.equal(stored.blocks[0][key], value);
    await NotebookEntry.updateOne({ _id: id }, { title: 'My own title' });
    assert.equal((await keep()).note.title, 'My own title');
    assert.notEqual((await keep(other)).note._id, id);
    assert.notEqual((await keep(owner, { ...block, text: 'Different words.' })).note._id, id);
    assert.equal((await keep(owner, { ...block, sourcePath: 'https://example.com/' })).status, 400);
    assert.equal(await NotebookEntry.countDocuments(), 3);

    const question = { ...block, text: 'Did the result hold up?', sourcePath: '/editions/e4' };
    const answer = { type: 'paragraph', text: 'A second lab confirmed it.' };
    const send = (user = owner, blocks = [question, answer]) => post(user, 'edition-answer', blocks);
    assert.equal((await post(owner, 'edition-answer', [question, answer], { 'test-agent': '1' })).status, 403);
    assert.equal((await send(owner, [question])).status, 400);
    assert.equal((await send(owner, [block, answer])).status, 400);
    assert.equal((await send(owner, [question, { ...answer, text: '   ' }])).status, 400);
    const writes = await Promise.all([send(), send()]);
    assert.deepEqual(writes.map(write => write.status).sort(), [200, 201]);
    const answerId = writes[0].note._id;
    assert.equal(writes[1].note._id, answerId);
    const note = await NotebookEntry.findOne({ _id: answerId, userId: owner }).lean();
    assert.equal(note.blocks[0].sourcePath, question.sourcePath);
    assert.equal(note.blocks[0].text, question.text);
    assert.equal(note.blocks[1].text, answer.text);
    const desk = user => fetch(url + '?summary=1&compact=1&desk=1', {
      headers: { 'test-user': user }
    }).then(res => res.json());
    assert.ok((await desk(owner)).some(entry => entry._id === answerId));
    assert.ok(!(await desk(other)).some(entry => entry._id === answerId));
    assert.notEqual((await send(other)).note._id, answerId);
    assert.notEqual((await send(owner, [question, { ...answer, text: 'More data came in.' }])).note._id, answerId);
    await NotebookEntry.updateOne({ _id: answerId }, { 'blocks.1.text': 'My revision' });
    assert.equal((await send()).note.blocks[1].text, 'My revision');
    assert.equal(await NotebookEntry.countDocuments(), 6);
    await NotebookEntry.updateOne({ _id: answerId }, { trashedAt: new Date() });
    assert.equal((await send()).status, 409);
  } finally {
    listener?.close();
    await mongoose.disconnect();
    await mongo.stop();
  }
});
