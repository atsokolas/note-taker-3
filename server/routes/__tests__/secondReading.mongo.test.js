const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { buildHandoffRouter } = require('../handoffRoutes');
const { buildLegacyContentRouter } = require('../legacyContentRoutes');
const { buildAuthenticateAgentToken, requireHumanReader } = require('../../services/agentTokenService');
const { workHandoff } = require('../../services/handoffWorker');

test('a second reading is private, grounded in one saved article and reviewable after reopening', async t => {
  const db = await MongoMemoryServer.create();
  t.after(async () => { await mongoose.disconnect(); await db.stop(); });
  await mongoose.connect(db.getUri());
  const { Handoff, Article, AgentToken } = require('../../models');
  const userId = new mongoose.Types.ObjectId();
  const stranger = new mongoose.Types.ObjectId();
  const quote = 'There were still twenty-six people in the library.';
  const content = '<p>' + 'A long essay. '.repeat(700) + '</p><p>' + quote + '</p>';
  const article = await Article.create({ userId, title: 'Hours', url: 'https://example.org/hours', content });
  const other = await Article.create({ userId, title: 'Other', url: 'https://example.org/other', content: '<p>Other</p>' });
  const token = { userId, label: 'Codex', runtime: 'codex', scopes: ['agent-write'], hashedSecret: 'test', secretPrefix: 'test' };
  const agent = await AgentToken.create(token);
  await AgentToken.create({ ...token, hashedSecret: 'revoked', status: 'revoked' });
  await AgentToken.create({ ...token, hashedSecret: 'expired', expiresAt: new Date(0) });
  await AgentToken.create({ ...token, hashedSecret: 'read', scopes: ['read'] });
  await AgentToken.create({ ...token, hashedSecret: 'other', userId: stranger });
  const to = String(agent._id);
  const auth = buildAuthenticateAgentToken({ AgentToken, isAccountActive: async () => true });
  const authenticateToken = (req, res, next) => {
    if (req.headers.authorization) return auth(req, res, next);
    const as = req.get('as');
    req.user = { id: String(as === 'stranger' ? stranger : userId) };
    if (as === 'agent' || as === 'wrong') req.agentToken = { id: as === 'agent' ? to : String(stranger), ...token };
    return next();
  };
  const app = express();
  app.use(express.json());
  const jobs = [];
  app.use(buildHandoffRouter({ authenticateToken, humanOnly: requireHumanReader, Article, Handoff, AgentToken,
    canRead: () => true, onHandedToNoeis: h => jobs.push(h._id) }));
  app.use(buildLegacyContentRouter({ authenticateToken, mongoose, Article }));
  const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  t.after(() => server.close());
  const apiUrl = 'http://127.0.0.1:' + server.address().port;
  const call = async (path, body, as = 'reader', status = 200) => {
    const response = await fetch(apiUrl + path, { headers: { as, 'content-type': 'application/json' },
      method: body ? 'POST' : 'GET', body: body && JSON.stringify(body) });
    const value = await response.text();
    assert.equal(response.status, status, path + ' ' + value.slice(0, 140));
    return status < 400 ? JSON.parse(value) : null;
  };
  const open = '/articles/' + article._id;
  const ask = '/api' + open + '/readings';
  const again = async () => '/api/handoffs/' + (await call(ask, { to }, 'reader', 201)).id;
  const output = JSON.stringify({ summary: 'Hours were cut.', takeaways: [{ text: 'Count those who stayed.', quote }] });
  assert.deepEqual((await call('/api/handoffs/readers')).readers.map(r => r.id), ['noeis', to]);
  const recent = await AgentToken.create({ ...token, scopes: ['agent-write', 'work'], lastUsedAt: new Date(), hashedSecret: 'recent' });
  const { readers } = await call('/api/handoffs/readers');
  assert.deepEqual(readers.slice(1).map(r => [r.id, r.work]), [[recent.id, true], [to, false]]);
  assert.equal(readers[1].lastUsedAt, recent.lastUsedAt.toISOString());
  await call('/api/handoffs/readers', null, 'agent', 403);
  await call(ask, { to: 'noeis' }, 'stranger', 404);
  await call(ask, { to }, 'agent', 403);
  await call(ask, { to: String(stranger) }, 'reader', 400);
  assert.equal((await call(open)).readingHandoff, undefined);
  const tooLong = await Article.create({ userId, url: 'https://example.org/large', title: 'Large', content: 'a'.repeat(60001) });
  await call('/api/articles/' + tooLong.id + '/readings', { to }, 'reader', 422);
  const path = await again();
  await call(ask, { to }, 'reader', 409);
  assert.equal(path, '/api/handoffs/' + (await call(open)).readingHandoff);
  assert.equal((await Article.findById(article._id).lean()).readingHandoff, undefined);
  await call(path + '/take', {}, 'wrong', 409);
  const { NoeisClient } = await import('../../../packages/wiki-mcp/src/client.js');
  const { promptFor } = await import('../../../packages/cli/src/work.js');
  const requests = [];
  const client = new NoeisClient({ token: 'fixture', apiUrl, fetchImpl: (url, init) => {
    requests.push(url.pathname);
    return fetch(url, { ...init, headers: { as: 'agent', 'content-type': 'application/json' } });
  } });
  const handoffId = (await call(path)).id;
  const { handoff: taken } = await client.takeHandoff({ handoffId });
  assert.deepEqual(requests, [path + '/take']);
  assert.ok(taken.source.endsWith(quote));
  assert.match(promptFor(taken), /JSON string as did to finish_handoff/);
  await call(path + '/finish', { did: output }, 'wrong', 409);
  await client.finishHandoff({ handoffId, did: output });
  assert.equal((await call(path)).reading.takeaways[0].quote, quote);
  assert.equal((await call(path, null, 'agent')).reading, undefined);
  await call(path, null, 'stranger', 404);
  await call(path + '/review', { decision: 'ink' }, 'agent', 403);
  await call(path + '/review', { decision: 'ink' }, 'stranger', 404);
  await call(path + '/review', { index: 1, kept: true }, 'reader', 404);
  await call(path + '/review', { index: 0, kept: true });
  for (const decision of ['ink', null, 'strike', null]) {
    await call(path + '/review', { decision });
    const { reading } = await call(path);
    assert.equal(reading.decision, decision);
    assert.equal(reading.takeaways[0].kept, true);
  }
  assert.equal((await call(open)).content, content);
  const builtIn = await call(ask, { to: 'noeis' }, 'reader', 201);
  assert.equal(builtIn.reading.previous, (await call(path)).id);
  let calls = 0;
  const chat = async ({ messages, tools }) => {
    calls++;
    assert.equal(tools, undefined);
    assert.ok(messages[1].content.endsWith(quote));
    return { text: output };
  };
  await workHandoff({ handoffId: jobs[0], models: { Handoff, AgentToken }, apiUrl, chat });
  assert.equal(calls, 1);
  assert.equal((await call('/api/handoffs/' + builtIn.id)).reading.summary, 'Hours were cut.');
  await call(ask, { to, detailed: 'yes' }, 'reader', 400);
  const long = 'A'.repeat(2999) + '\n\n' + '"'.repeat(2999);
  const report = JSON.stringify({ ...JSON.parse(output), summary: long });
  assert.ok(report.length > 8000);
  const detailed = await call(ask, { to, detailed: true }, 'reader', 201);
  assert.equal(detailed.ask, (await call('/api/handoffs/readers')).detailedAsk);
  const pickup = await client.takeHandoff({ handoffId: detailed.id });
  assert.match(pickup.handoff.ask, /several paragraphs/);
  assert.match(pickup.handoff.ask, /6000 characters/);
  await client.finishHandoff({ handoffId: detailed.id, did: report });
  assert.equal((await call('/api/handoffs/' + detailed.id)).reading.summary, long);
  const own = await call(ask, { to: 'noeis', detailed: true }, 'reader', 201);
  await workHandoff({ handoffId: own.id, models: { Handoff, AgentToken }, apiUrl, chat: async input => {
    assert.match(input.messages[0].content, /several paragraphs/);
    assert.ok(input.maxTokens > 1400);
    return { text: report };
  } });
  assert.equal((await call('/api/handoffs/' + own.id)).reading.summary, long);
  for (const [detailed, length] of [[true, 6001], [false, 601]]) {
    const { id } = await call(ask, { to, detailed }, 'reader', 201);
    await client.takeHandoff({ handoffId: id });
    await client.finishHandoff({ handoffId: id, did: JSON.stringify({ ...JSON.parse(output), summary: 'b'.repeat(length) }) });
    assert.equal((await call('/api/handoffs/' + id)).reading.summary, undefined);
  }
  const invalid = await again();
  await call(invalid + '/take', {}, 'agent');
  await call(invalid + '/finish', { did: output.replace(quote, 'This was never in the article.') }, 'agent');
  assert.equal((await call(invalid)).reading.summary, undefined);
  const cancelled = await again();
  await call(cancelled + '/take', {}, 'agent');
  await call(cancelled + '/cancel', {});
  await call(cancelled + '/finish', { did: output }, 'agent', 409);
  const changed = await again();
  await call(changed + '/take', {}, 'agent');
  await Article.updateOne({ _id: article._id }, { content: content + ' Edited.' });
  await call(changed + '/finish', { did: output }, 'agent');
  assert.match((await call(changed)).did, /changed/);
  const pair = await Promise.all([1, 2].map(() => fetch(apiUrl + '/api/articles/' + other._id + '/readings', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ to })
  })));
  assert.deepEqual(pair.map(res => res.status).sort(), [201, 409]);
  assert.equal(await Handoff.countDocuments({ 'context.id': String(other._id) }), 1);
});
