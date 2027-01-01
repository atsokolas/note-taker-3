const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { buildArticleReadingStateRouter } = require('./articleReadingStateRoutes');

const anchor = { text: 'The saved paragraph.', prefix: '', suffix: '', startOffsetApprox: 900 };
const place = { anchor, ratio: 0.5, visitedAt: '2026-12-31T12:00:00Z' };
const scope = { userId: 'owner', articleId: 'essay' };

const read = async ({ row = place, owns = true, malformed = false, denied = false } = {}) => {
  const calls = [];
  const app = express();
  const auth = (req, res, next) => {
      if (denied) return res.sendStatus(403);
      req.user = { id: scope.userId };
      next();
  };
  app.use(buildArticleReadingStateRouter({
    auth, humanOnly: (_req, _res, next) => next(), ownDesktop: auth,
    Article: { exists: async query => {
      calls.push(['ownership', query]);
      return owns;
    } },
    ArticleReadingState: {
      findOne: query => ({ lean: async () => {
        calls.push(['place', query]);
        if (malformed) throw Object.assign(new Error(), { name: 'CastError' });
        return row;
      } }),
      deleteMany: async query => { calls.push(['delete', query]); }
    }
  }));
  const server = app.listen(0);
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/articles/essay/reading-state`);
    return { status: response.status, cache: response.headers.get('cache-control'), body: await response.text(), calls };
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
};

test('a saved place needs one scoped lookup and one final ownership check', async () => {
  const response = await read();
  assert.equal(response.status, 200);
  assert.equal(response.cache, 'no-store');
  assert.deepEqual(JSON.parse(response.body), { readingState: place });
  assert.deepEqual(response.calls, [['place', scope], ['ownership', { _id: scope.articleId, userId: scope.userId }]]);
});

test('an owned source with no place remains available', async () => {
  const response = await read({ row: null });
  assert.equal(response.status, 200);
  assert.deepEqual(JSON.parse(response.body), { readingState: null });
  assert.equal(response.calls.length, 2);
});

test('deletion between fetching the place and confirming ownership never exposes the place', async () => {
  const response = await read({ owns: false });
  assert.equal(response.status, 404);
  assert.equal(response.body.includes(place.anchor.text), false);
  assert.deepEqual(response.calls, [['place', scope], ['ownership', { _id: scope.articleId, userId: scope.userId }], ['delete', scope]]);
});

test('a missing source with no place and a malformed ID return 404', async () => {
  const missing = await read({ row: null, owns: false });
  assert.equal(missing.status, 404);
  assert.equal(missing.calls.length, 2);
  const malformed = await read({ malformed: true });
  assert.equal(malformed.status, 404);
  assert.equal(malformed.calls.length, 1);
});

test('a denied caller does not query either private collection', async () => {
  const response = await read({ denied: true });
  assert.equal(response.status, 403);
  assert.deepEqual(response.calls, []);
});
