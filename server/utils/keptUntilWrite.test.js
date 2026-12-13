const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { forgetOnWrite, keepRead, together } = require('./keptUntilWrite');

const serve = (tokenSource = 'header') => {
  const app = express();
  let reads = 0;
  let value = 'first';
  app.use(forgetOnWrite);
  app.use((req, _res, next) => { req.user = { id: 'reader' }; req.authInfo = { tokenSource }; next(); });
  app.get('/page', keepRead, (_req, res) => { reads += 1; res.json({ value }); });
  app.put('/page', (_req, res) => { value = 'second'; res.json({ ok: true }); });
  // A bridge signs its writes as bridgeActor, never as user.
  app.post('/bridge', (req, res) => { delete req.user; req.bridgeActor = { userId: 'reader', actorType: 'agent', actorId: 'a', scope: 'write' }; value = 'third'; res.json({ ok: true }); });
  return new Promise(resolve => {
    const server = app.listen(0, () => resolve({
      server,
      reads: () => reads,
      call: async (method = 'GET', path = '/page') => (await fetch(`http://127.0.0.1:${server.address().port}${path}`, { method })).json()
    }));
  });
};

test('a read is kept for its reader until that reader writes', async () => {
  const { server, call, reads } = await serve();
  try {
    assert.deepEqual(await call(), { value: 'first' });
    assert.deepEqual(await call(), { value: 'first' });
    assert.equal(reads(), 1);
    await call('PUT');
    assert.deepEqual(await call(), { value: 'second' });
    assert.equal(reads(), 2);
    await call('POST', '/bridge');
    assert.deepEqual(await call(), { value: 'third' });
  } finally { server.close(); }
});

test('an agent token is always answered afresh', async () => {
  const { server, call, reads } = await serve('agent-token');
  try {
    await call(); await call();
    assert.equal(reads(), 2);
  } finally { server.close(); }
});

test('reads asked together share one answer, and the next read asks again', async () => {
  let asked = 0;
  const work = () => new Promise(resolve => setTimeout(() => resolve(++asked), 5));
  const [one, two] = await Promise.all([together('shelf', 'reader', work), together('shelf', 'reader', work)]);
  assert.deepEqual([one, two], [1, 1]);
  assert.equal(await together('shelf', 'reader', work), 2);
});
