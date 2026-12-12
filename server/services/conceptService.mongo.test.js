const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { buildConceptService } = require('./conceptService');

test('the Think shelf preserves freshness and concept detail counts only matching, owned marks', async () => {
  const mongo = await MongoMemoryServer.create();
  try {
    await mongoose.connect(mongo.getUri());
    const { Article, TagMeta, NotebookEntry } = require('../models');
    const service = buildConceptService({ Article, TagMeta, NotebookEntry, mongoose });
    const userId = new mongoose.Types.ObjectId();
    const source = await Article.create({
      userId, title: 'Source', url: 'https://example.com/one',
      highlights: [
        { text: 'Pinned', tags: ['Value', 'Price'] },
        { text: 'Together', tags: ['Value', 'Price', 'Risk'] },
        { text: 'Other', tags: ['Risk'] }
      ]
    });
    const other = await Article.create({
      userId: new mongoose.Types.ObjectId(), title: 'Private', url: 'https://example.com/two',
      highlights: [{ text: 'Theirs', tags: ['Value', 'Other'] }]
    });
    await TagMeta.create({
      userId, name: 'Value', pinnedHighlightIds: [source.highlights[0]._id, other.highlights[0]._id],
      ideaWorkbench: { meta: { stale: true }, changeDrafts: [{ kind: 'refresh', status: 'pending', cards: [{}, {}] }] }
    });
    await TagMeta.create({ userId, name: 'No marks', ideaWorkbenchMeta: { statusLabel: 'Current' } });

    const shelf = await service.getConcepts(userId);
    const value = shelf.find(row => row.name === 'Value');
    assert.equal(value.count, 2);
    assert.equal(value.freshness.statusLabel, '2 newer sources');
    assert.deepEqual(shelf.find(row => row.name === 'No marks').freshness, { statusLabel: 'Current' });
    const detail = await service.getConceptMeta(userId, 'Value');
    assert.deepEqual(detail.pinnedHighlights.map(row => row.text), ['Pinned']);
    assert.equal(detail.allHighlightCount, value.count);
    assert.deepEqual(detail.relatedTags, [{ tag: 'Price', count: 2 }, { tag: 'Risk', count: 1 }]);
  } finally {
    await mongoose.disconnect();
    await mongo.stop();
  }
});
