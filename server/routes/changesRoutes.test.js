const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { buildChangesRouter } = require('./changesRoutes');

const serve = async (req, changes) => {
  const app = express();
  app.use((request, _res, next) => { Object.assign(request, req); next(); });
  app.use(buildChangesRouter({ authenticateToken: (_req, _res, next) => next(), changes }));
  const server = app.listen(0);
  try {
    const { port } = server.address();
    return await (await fetch(`http://127.0.0.1:${port}/api/changes?after=abc&limit=2`)).json();
  } finally {
    server.close();
  }
};

test('changes pages by limit and lets only a hand with Work see Work', async () => {
  const asked = [];
  const changes = async (args) => { asked.push(args); return [1, 2, 3].map(n => ({ id: String(n) })); };

  const page = await serve({ user: { id: 'u1' } }, changes);
  assert.deepEqual(page, { changes: [{ id: '1' }, { id: '2' }], more: true });
  assert.deepEqual(asked[0], { userId: 'u1', after: 'abc', limit: 3, work: true });

  await serve({ user: { id: 'u1' }, agentToken: { scopes: ['read'] } }, changes);
  assert.equal(asked[1].work, false);
  await serve({ user: { id: 'u1' }, agentToken: { scopes: ['read', 'work'] } }, changes);
  assert.equal(asked[2].work, true);
});
