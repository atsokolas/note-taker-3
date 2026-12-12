const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { ReaderState } = require('../models');
const { buildReaderStateRouter } = require('./readerStateRoutes');
let mongo, server, base;
before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await ReaderState.init();
  const app = express(); app.use(express.json());
  app.use(buildReaderStateRouter({ ReaderState, authenticateToken(req, res, next) { req.user = { id: req.headers['x-user'] }; req.agentToken = req.headers['x-agent'] && {}; next(); } }));
  server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/api/reader-state`;
});
after(async () => { if (server) await new Promise(resolve => server.close(resolve)); await mongoose.disconnect(); await mongo?.stop(); });
const me = String(new mongoose.Types.ObjectId()), you = String(new mongoose.Types.ObjectId());
const call = async (path = '', method = 'GET', body, user = me, extra = {}) => {
  const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', 'x-user': user, ...extra }, body: body && JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};
test('what you leave set on one device opens the same on the next, and is yours alone', async () => {
  assert.deepEqual((await call()).body, {});
  await call('/work.panes', 'PUT', { value: { direction: 'stacked', folded: {} } });
  await call('/work.panes', 'PUT', { value: { direction: 'across', folded: {} } });
  await call('/books.place.b1', 'PUT', { value: 212 });
  assert.deepEqual((await call()).body, { 'work.panes': { direction: 'across', folded: {} }, 'books.place.b1': 212 });
  assert.deepEqual((await call('', 'GET', null, you)).body, {});
  assert.equal((await call('/bad key', 'PUT', { value: 1 })).status, 400);
  assert.equal((await call('/big', 'PUT', { value: 'x'.repeat(70000) })).status, 400);
  assert.equal((await call('', 'GET', null, me, { 'x-agent': '1' })).status, 403);
});
