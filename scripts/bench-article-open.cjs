#!/usr/bin/env node
// Local synthetic Mongo + TCP proxy. Measure actual old/current handlers under
// one controlled database round-trip delay; no production data or network.
// node scripts/bench-article-open.cjs <baseline commit> [RTT ms] [pairs]
// SERVE_ARTICLE_OPEN=1 keeps both local handlers available for the browser fixture.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { performance } = require('node:perf_hooks');
const net = require('node:net');
const Module = require('node:module');
const path = require('node:path');
const express = require('express');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { buildLegacyContentRouter } = require('../server/routes/legacyContentRoutes');

const baseline = process.argv[2];
const rtt = Number(process.argv[3] || 40);
const pairs = Number(process.argv[4] || 15);
if (!baseline) throw new Error('Supply the baseline git revision');
const routePath = 'server/routes/legacyContentRoutes.js';
const oldFile = path.resolve(__dirname, '..', routePath);
const oldModule = new Module(oldFile, module);
oldModule.filename = oldFile;
oldModule.paths = Module._nodeModulePaths(path.dirname(oldFile));
oldModule._compile(execFileSync('git', ['show', baseline + ':' + routePath], { encoding: 'utf8' }), oldFile);
const beforeRouter = oldModule.exports.buildLegacyContentRouter;

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const close = server => new Promise(resolve => server.close(resolve));
const makeProxy = target => {
  const sockets = new Set();
  const proxy = net.createServer(client => {
    const destination = net.connect(Number(target.port), target.hostname);
    sockets.add(client); sockets.add(destination);
    for (const [socket, other] of [[client, destination], [destination, client]]) {
      socket.on('data', bytes => setTimeout(() => {
        if (!other.destroyed) other.write(bytes);
      }, rtt / 2));
      socket.on('error', () => other.destroy());
      socket.on('close', () => { sockets.delete(socket); other.destroy(); });
    }
  });
  return { proxy, stop: async () => { sockets.forEach(socket => socket.destroy()); await close(proxy); } };
};

const id = '100000000000000000000001';
const paragraphs = Array.from({ length: 100 }, (_, i) =>
  `Section ${i + 1}. A fictional illustration of patient observation and careful thinking. We can see the same evidence differently when we consider the other explanation.`);
const content = paragraphs.map(p => '<p>' + p + '</p>').join('');

(async () => {
  const mongo = await MongoMemoryServer.create();
  const { proxy, stop } = makeProxy(new URL(mongo.getUri()));
  await listen(proxy);
  let http;
  try {
    await mongoose.connect(`mongodb://127.0.0.1:${proxy.address().port}/article-open?directConnection=true`, {
      monitorCommands: true, maxPoolSize: 4, minPoolSize: 1
    });
    const { Article, Folder } = require('../server/models');
    const userId = new mongoose.Types.ObjectId();
    const stranger = new mongoose.Types.ObjectId();
    const folder = await Folder.create({ userId, name: 'Fictional shelf', asFeed: false });
    const foreignFolder = await Folder.create({ userId: stranger, name: 'Never return this name', asFeed: true });
    const yesterday = new Date(Date.now() - 86400000);
    const fixture = {
      userId, title: 'A Fictional Reading Fixture', author: 'Nora Example', placement: 'reading',
      url: 'https://example.invalid', content, highlights: [{ text: 'A kept mark', note: 'Do not return this in the source.' }],
      readerMedia: { images: [] }, readingHandoff: new mongoose.Types.ObjectId(),
      lastOpenedAt: yesterday, visitStartedAt: yesterday
    };
    const articles = await Article.create([
      { ...fixture, _id: id, folder: folder._id },
      { ...fixture, url: fixture.url + '/unfiled', folder: null },
      { ...fixture, url: fixture.url + '/deleted', folder: new mongoose.Types.ObjectId() },
      { ...fixture, url: fixture.url + '/foreign-folder', folder: foreignFolder._id },
      { ...fixture, url: fixture.url + '/missing-field', folder: null }
    ]);
    await Article.updateOne({ _id: articles[4]._id, userId }, { $unset: { folder: 1 } }, { timestamps: false });
    const options = {
      authenticateToken: (req, res, next) => { req.user = { id: req.get('x-user') || String(userId) }; next(); },
      mongoose, Article, Folder, Note: {}, normalizeChecklist: value => value, enqueueArticleEmbedding: () => {},
      getFoldersWithCounts: async () => [], normalizeItemType: value => value
    };
    const app = express();
    app.use('/before', beforeRouter(options));
    app.use('/after', buildLegacyContentRouter(options));
    http = app.listen(0, '127.0.0.1');
    await new Promise(resolve => http.once('listening', resolve));
    const address = 'http://127.0.0.1:' + http.address().port;
    let observation = null;
    mongoose.connection.getClient().on('commandStarted', event => {
      if (!observation) return;
      if (['find', 'aggregate'].includes(event.commandName)) observation.reads.push({ command: event.commandName, collection: event.command[event.commandName] });
      if (event.commandName === 'update') observation.writes++;
    });
    mongoose.connection.getClient().on('commandSucceeded', event => {
      if (observation && event.commandName === 'update') observation.resolveStamp();
    });
    const open = async (side, articleId, owner, expected = 200) => {
      let resolveStamp;
      const stamp = new Promise(resolve => { resolveStamp = resolve; });
      observation = { reads: [], writes: 0, resolveStamp };
      const started = performance.now();
      const response = await fetch(`${address}/${side}/articles/${articleId}`, { headers: { 'x-user': String(owner) } });
      const body = await response.json();
      const ms = performance.now() - started;
      assert.equal(response.status, expected);
      if (expected === 200) {
        await Promise.race([stamp, wait(1000).then(() => { throw Error('Visit was not stamped'); })]);
        assert.equal(observation.writes, 1, 'one real open is one visit write');
      } else assert.equal(observation.writes, 0);
      const { reads, writes } = observation;
      observation = null;
      return { side, ms, reads, writes, body };
    };

    // Read both implementations on the same stored values. The prior visit is
    // identical across two opens in the same visit window.
    for (const [index, article] of articles.entries()) {
      const before = await open('before', article._id, userId);
      const after = await open('after', article._id, userId);
      assert.deepEqual(after.body, before.body, 'canonical reader projection changed');
      assert.equal(after.body.folder?._id || null, index === 0 ? String(folder._id) : null);
      assert.equal(after.body.content, content);
      assert.ok(!Object.hasOwn(after.body, 'highlights') && !Object.hasOwn(after.body, 'userId'));
      assert.equal(after.body.lastVisitAt, yesterday.toISOString());
      assert.equal(after.body.updatedAt, article.updatedAt.toISOString());
      assert.deepEqual(after.reads, [{ command: 'aggregate', collection: Article.collection.name }]);
      console.log(JSON.stringify({ fixture: index, beforeReads: before.reads, afterReads: after.reads, projectionEqual: true }));
    }
    for (const side of ['before', 'after']) {
      await open(side, id, stranger, 404);
      await open(side, 'not-an-id', userId, 400);
    }
    const samples = [];
    for (const [fixture, article] of [['filed', articles[0]], ['unfiled', articles[1]]]) {
      for (let pair = 0; pair < pairs; pair++) {
        for (const side of pair % 2 ? ['after', 'before'] : ['before', 'after']) {
          const { body, ...sample } = await open(side, article._id, userId);
          samples.push({ fixture, pair, ...sample, responseBytes: Buffer.byteLength(JSON.stringify(body)) });
        }
      }
    }
    const output = { rtt, pairs, samples, address };
    require('node:fs').writeFileSync('/tmp/noeis-article-open-paired.json', JSON.stringify(output, null, 2));
    console.log('BENCHMARK_READY ' + JSON.stringify({ rtt, pairs, address, output: '/tmp/noeis-article-open-paired.json' }));
    if (process.env.SERVE_ARTICLE_OPEN) {
      // The browser fixture only needs the canonical source response; all other
      // APIs remain intercepted and use synthetic data.
      await new Promise(resolve => process.once('SIGINT', resolve));
    }
  } finally {
    if (http) await close(http);
    await mongoose.disconnect();
    await stop();
    await mongo.stop();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
