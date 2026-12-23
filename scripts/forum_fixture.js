// A disposable desk for API tests and browser captures. Never connects to
// the application database, launches workers, fetches articles or sends mail.
const { once } = require('node:events');
const { randomBytes } = require('node:crypto');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const express = require('express');
const { MongoMemoryServer } = require('mongodb-memory-server');
const models = require('../server/models');
const { buildForumRouter } = require('../server/routes/forumRoutes');
const { buildMuseumRouter } = require('../server/routes/museumRoutes');
const { buildEditionRouter } = require('../server/routes/editionRoutes');
const { requireHumanReader } = require('../server/services/agentTokenService');

const people = ['Mara Vale', 'Ivo Chen', 'Lea Holt', 'Noa Bell', 'Kit Reed', 'Jules An', 'Oren Kim', 'Rin Lake', 'Bo Alder', 'Ada Grey', 'Ari Moss', 'Nell Fox'];
const selections = [
  ['The quiet side of a park', 'Sound', 'A field recording challenges the idea that the wall blocks traffic.', 'The traffic meter barely moved when we rounded the wall. For the first time that morning I could hear the gravel under my shoes.'],
  ['What the microphone missed', 'Sound', 'A second walker hears the same fountain differently.', 'I walked it twice. The trucks were just as loud the second time.'],
  ['The moving shoreline', 'Maps', 'Two maps disagree about the same strip of sand.'],
  ['From tide tables to title deeds', 'Maps', 'A century of land surveys begins on a harbour step.'],
  ['A chair with six makers', 'Craft', 'The repair ledger credits hands omitted from the label.'],
  ['Leave the seam visible', 'Craft', 'A conservator explains the value of a deliberate mismatch.'],
  ['A recipe in four hands', 'Memory', 'Four marginal notes trace a family’s changing kitchen.'],
  ['The archive of smells', 'Memory', 'A librarian records what cannot be put in a box.'],
  ['Borrowing the night sky', 'Astronomy', 'One streetlamp makes a measurable difference to the night sky.'],
  ['A ledger at the dock', 'Trade', 'A quiet port record tests the headline against the order book.']
];

async function fixture(build) {
  const memory = process.env.FORUM_MEMORY_PORT ? null : await MongoMemoryServer.create();
  const db = 'forum_' + randomBytes(6).toString('hex');
  const uri = memory ? memory.getUri() : 'mongodb://127.0.0.1:' + Number(process.env.FORUM_MEMORY_PORT);
  await mongoose.connect(uri, { dbName: db, autoIndex: false });
  const { Article, Museum, WikiPage, Edition, NotebookEntry, ForumPost, ForumReader } = models;
  await Promise.all([Article.createIndexes(), ForumPost.createIndexes(), ForumReader.createIndexes()]);
  const actors = people.map(() => String(new mongoose.Types.ObjectId()));
  const key = randomBytes(32);
  const token = index => jwt.sign({ id: actors[index] }, key, { expiresIn: '30m' });
  const auth = (req, res, next) => {
    try { req.user = jwt.verify((req.get('Authorization') || '').slice(7), key); }
    catch { return res.sendStatus(401); }
    if (req.get('x-test-agent')) req.agentToken = { id: 'test' };
    next();
  };
  const app = express();
  const options = { auth, humanOnly: requireHumanReader, ...models };
  app.use(express.json());
  app.use(buildForumRouter({ ...options, models, editors: [actors[11]] }));
  app.use(buildMuseumRouter(options));
  // Exercise the real visibility grant and revision path without indexing a graph.
  require('../server/routes/wiki/pageEditRoutes')(app, {
    ...models, wikiAuth: auth,
    findOwnedPage: req => WikiPage.findOne({ _id: req.params.id, userId: req.user.id }),
    publicPageCache: { invalidate() {} }, syncPageGraph: async () => {}
  });
  // The fixture serves single issues only. No newsstand or analytics service.
  if (build) {
    // No external search or graph data in the synthetic reader.
    app.get(['/api/connections', '/api/connections/search', '/api/wiki/pages', '/api/concepts', '/api/notebook'], auth, (_req, res) => res.json([]));
    const library = {
      ...models, mongoose, authenticateToken: auth,
      ...require('../server/services/folderService').buildFolderService({ ...models, mongoose }),
      normalizeItemType: require('../server/services/notebookBlocks').normalizeItemType
    };
    app.use(require('../server/routes/authoredExplorationRoutes').buildAuthoredExplorationRouter(library));
    app.use(require('../server/routes/libraryRelevanceRoutes').buildLibraryRelevanceRouter(library));
    app.use(require('../server/routes/legacyContentRoutes').buildLegacyContentRouter(library));
    app.get('/api/library/reading', auth, (_req, res) => res.json({ reading: [], next: [], saw: [], finished: [], pinned: [] }));
    app.get('/api/home', auth, (_req, res) => res.json({ kept: [], forNow: [], underneath: { marks: 0, works: 0 } }));
    app.get('/api/editions', (_req, res) => res.sendStatus(404));
    app.get('/_vercel/*', (_req, res) => res.sendStatus(204));
  }
  app.use(buildEditionRouter({ ...options, User: null }));
  if (build) {
    app.use(express.static(build));
    app.get('/api/*', (_req, res) => res.status(404).json({}));
    app.get('*', (_req, res) => res.sendFile('index.html', { root: build }));
  }
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port;
  async function request(index, path, method = 'GET', data, agent = false) {
    const response = await fetch(url + '/api/' + path, {
      method, headers: { 'Content-Type': 'application/json', ...(index == null ? {} : { Authorization: 'Bearer ' + token(index) }),
        ...(agent ? { 'x-test-agent': 'yes' } : {}) },
      body: data && JSON.stringify(data)
    });
    const body = await response.text();
    return { status: response.status, data: body.startsWith('{') ? JSON.parse(body) : body, cache: response.headers.get('cache-control') };
  }
  const call = async (...args) => {
    const { status, data } = await request(...args);
    if (status >= 400) throw Error(args[1] + ' ' + status + ' ' + JSON.stringify(data));
    return data;
  };
  async function close() {
    server.close();
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
    if (memory) await memory.stop();
  }
  const publish = async (i, spec, priority, counterclaim = false) => {
    const { previewHash } = await call(i, 'forum/preview', 'POST', spec);
    const { id } = await call(i, 'forum/publish', 'POST', { ...spec, previewHash });
    if (priority) await call(11, 'forum/' + id + '/pick', 'POST', {
      reason: selections[i][2], priority, counterclaim
    });
    return id;
  };
  const specs = [], posts = [];
  const piece = { title: 'At the east gate', passage: 'I heard water before I saw the bridge.', why: 'The line that made me bring a recorder.',
    kind: 'article', author: 'Eli Moss', accession: '2024.1', room: 'Listening walks', targetId: new mongoose.Types.ObjectId() };
  try {
    const selection = [
      [2024, 'Eli Moss', 'At the east gate', 'I heard water before I saw the bridge.', 'This is why I carry a recorder. A photograph would have started the walk too late.'],
      [2019, 'Lea Hart', 'The river under our feet', 'The bend in the street is the old bend in the river.', 'I took this map back to my childhood street. Our bus had been following a stream.'],
      [2025, 'Jan Orr', 'After the flood', 'On the school steps the children draw tide marks in chalk.', ''],
      [2016, 'Rae Linn', 'A room of rain', 'A roof is an instrument you live inside.', 'My first recording was a minute of rain on the tin roof of my father’s shed.'],
      [2022, 'Sol Wren', 'The long way home', 'Try the same route tomorrow, walking the other way.', 'This is how I end a walk now. I turn around.']
    ];
    const story = [];
    for (const [year, author, title, passage, why] of selection) {
      const record = await Article.create({ userId: actors[0], title, author, publicationDate: String(year),
        url: 'https://walks.example/' + year, createdAt: new Date(year + '-06-01'),
        highlights: [{ text: passage, note: 'PRIVATE_MARGIN' }] });
      const { accession } = await call(0, 'museum/pieces', 'POST', {
        kind: 'article', id: record.id, passage, why, room: year < 2020 ? 'Beginnings' : 'Walks',
        ledTo: story.length ? [story[story.length - 1].accession] : []
      });
      story.push({ accession, title, author, passage, why, id: record.id });
    }
    await call(0, 'museum', 'PUT', { name: people[0], handle: 'mara', open: true,
      intro: 'I walk the edges of cities with a recorder and an old survey map. These five readings taught me how to listen.' });
    await Museum.create({ userId: actors[9], name: people[9], handle: 'ada', open: true,
      intro: 'I follow trade through its paperwork.', pieces: [{ ...piece, title: 'On the water' }] });
    const trail = await WikiPage.create({ userId: actors[0], title: 'Water in the city', slug: 'city-water', visibility: 'shared', status: 'published' });
    const writing = await NotebookEntry.create({ userId: actors[0], title: 'On walking without a map', content: '<p>Follow the water until it disappears into a drain.</p>' });
    const signed = { byline: people[0], topic: 'Cities', linkMuseum: true, selection: 0 };
    const trailId = await publish(0, { ...signed, kind: 'wiki', sourceId: trail.id, why: 'From the first public fountain to the last open stream.' });
    const writingId = await publish(0, { ...signed, kind: 'note', sourceId: writing.id, why: 'A walk described entirely by what you can hear.' });
    for (const [i, [title, topic, reason, passage]] of selections.entries()) {
      const userId = actors[i];
      const spec = { byline: people[i], topic, why: i === 9 ? 'Which column should we use to measure traffic at the quay?' : i ? reason : 'Did the wall change what we heard or what we listened for?', linkMuseum: i === 0 || i === 9, selection: 0 };
      let record;
      if (i === 9) {
        spec.kind = 'edition';
        record = await Edition.create({ userId, profile: 'weekly', title, number: 8, windowStart: new Date(), windowEnd: new Date(),
          items: [{ itemId: 'dock', title: 'Port register, folio 6', sourceLabel: 'Quay records', url: 'https://quay.example/orders', finding: '100 units shipped', boundary: 'One entry, dated Friday.', readerState: { status: 'later' } }] });
        const route = 'editions/' + record.id + '/share';
        await call(i, route, 'POST', { previewHash: (await call(i, route)).currentHash });
      } else if ([1, 5, 8].includes(i)) {
        spec.kind = 'note';
        record = await NotebookEntry.create({ userId, title, content: '<p>' + (passage || reason) + '</p>' });
      } else if ([3, 6].includes(i)) {
        spec.kind = 'wiki';
        record = await WikiPage.create({ userId, title, slug: 'trail-' + i, visibility: 'shared', status: 'published', plainText: 'PRIVATE_GRAPH' });
      } else {
        spec.kind = 'article';
        record = await Article.create({ userId, title, author: i ? 'Sy Hale' : 'Eli Moss', url: 'https://field' + i + '.example/walk?utm_source=letter',
          content: 'PRIVATE_BODY', highlights: [{ text: passage || reason, note: 'PRIVATE_MARGIN', opens: 19 }] });
        spec.selection = 1;
      }
      spec.sourceId = record.id;
      specs.push(spec);
      posts.push(await publish(i, spec, i + 1));
    }
    await call(1, 'forum/' + posts[0] + '/reply', 'POST', { byline: people[1], body: 'The truck is equally loud on both recordings. Inside the wall, you can hear the fountain too.', url: 'https://audio.example/east-gate' });
    for (const [reader, author, subject] of [[10, 9, 'Trade'], [11, 0, 'Sound']]) {
      await call(reader, 'forum/' + posts[author] + '/follow', 'POST', { follow: true });
      await call(reader, 'forum/topic', 'PUT', { topic: subject, follow: true });
    }
    return { actors, posts, story, trailId, writingId, specs, models, publish, call, request, close, token, url };
  } catch (error) {
    await close();
    throw error;
  }
}
module.exports = { fixture };
