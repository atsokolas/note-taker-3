const express = require('express');
const { buildEditionRouter } = require('../editionRoutes');
const { hashPublicEdition } = require('../../services/editionShape');

/**
 * The paper an agent maintains, and the one door that runs the other way.
 */

const listen = (app) => new Promise((resolve) => {
  const server = app.listen(0, '127.0.0.1', () => resolve(server));
});

const item = (over = {}) => ({
  title: 'A paper about scaling',
  url: 'https://example.com/paper',
  section: 'models_methods',
  finding: 'Loss keeps falling past the expected compute budget.',
  boundary: 'One lab, one architecture, no replication yet.',
  ...over
});

const week = (over = {}) => ({
  profile: 'this_week_in_ai',
  windowStart: '2026-09-01',
  windowEnd: '2026-09-07',
  items: [item(), item({ title: 'A second', url: 'https://example.com/two' })],
  ...over
});

/* A store small enough to reason about: the router's contract is what it does
   with an edition, not which driver holds it. */
const makeStore = () => {
  const rows = [];
  let nextId = 1;
  const clone = value => JSON.parse(JSON.stringify(value));
  const fieldOf = (row, key) => {
    if (key === 'items.url') return (row.items || []).map(item => item.url);
    if (key === 'items.itemId') return (row.items || []).map(item => item.itemId);
    return row[key];
  };
  const matchExpr = (row, expr) => {
    const [left, max] = expr?.$lte || [];
    const addends = left?.$add;
    if (!Array.isArray(addends) || addends.length !== 2) return false;
    return (row.items || []).length + Number(addends[1]) <= Number(max);
  };
  /* Just enough of $elemMatch for receipts and readings: a dotted path walks
     into arrays the way Mongo's does, and a numeric step is an index. */
  const valuesAt = (value, parts) => {
    if (!parts.length) return value === undefined ? [] : [value];
    const [part, ...rest] = parts;
    if (Array.isArray(value) && !/^\d+$/.test(part)) return value.flatMap(entry => valuesAt(entry, parts));
    if (value == null) return [];
    return valuesAt(value[part], rest);
  };
  const elementMatches = (element, query) => Object.entries(query).every(([key, value]) => {
    const held = valuesAt(element, key.split('.'));
    if (!value || typeof value !== 'object') return held.some(entry => String(entry) === String(value));
    if (Array.isArray(value.$in)) return held.some(entry => value.$in.some(candidate => String(candidate) === String(entry)));
    if ('$ne' in value) return !held.some(entry => String(entry) === String(value.$ne));
    if ('$exists' in value) return Boolean(held.length) === Boolean(value.$exists);
    return held.some(entry => String(entry) === String(value));
  });
  const matches = (row, query) => Object.entries(query).every(([key, value]) => {
    if (key === '$expr') return matchExpr(row, value);
    if (Array.isArray(value?.$in)) return value.$in.includes(row[key]);
    if (key.startsWith('followUps.')) return elementMatches(row, { [key]: value });
    if (key === 'checks.0') return Boolean((row.checks || []).length) === Boolean(value.$exists);
    if (value?.$not?.$elemMatch) return !(row[key] || []).some(element => elementMatches(element, value.$not.$elemMatch));
    if (value?.$elemMatch) return (row[key] || []).some(element => elementMatches(element, value.$elemMatch));
    if (value?.$not instanceof RegExp) return !value.$not.test(row[key]);
    if (value instanceof Date) return new Date(row[key]).getTime() === value.getTime();
    if (value?.$lt) return new Date(row[key]).getTime() < new Date(value.$lt).getTime();
    if (value && typeof value === 'object' && Array.isArray(value.$nin)) {
      const held = fieldOf(row, key);
      const haystack = Array.isArray(held) ? held : [held];
      return value.$nin.every(candidate => !haystack.some(entry => String(entry) === String(candidate)));
    }
    return String(row[key]) === String(value);
  });
  const attach = row => Object.assign(row, { save: async () => { row.updatedAt = 'now'; } });
  return {
    rows,
    castObject: value => value,
    aggregate: async ([{ $match }]) => {
      const starts = new Map();
      for (const { profile, windowStart } of rows.filter(row => matches(row, $match))) {
        if (!starts.has(profile) || windowStart < starts.get(profile)) starts.set(profile, windowStart);
      }
      return [...starts].map(([_id, since]) => ({ _id, since }));
    },
    /* Awaitable, and .lean()-able, because the read paths ask for plain rows
       and the write paths ask for a document they can save. */
    findOne: (query) => {
      /* Mongoose throws CastError before it looks; the old store returned null
         and hid the 500 OpenClaw hit on get_edition with a profile key. */
      if (query._id && !String(query._id).startsWith('edition-')) {
        const error = new Error(`Cast to ObjectId failed for value "${query._id}"`);
        error.name = 'CastError';
        error.path = '_id';
        const rejected = Promise.reject(error);
        return { then: (resolve, reject) => rejected.then(resolve, reject), lean: () => rejected };
      }
      let order = null;
      const row = () => {
        const found = rows.filter(entry => matches(entry, query));
        if (order) {
          const [[key, direction]] = Object.entries(order);
          found.sort((left, right) => direction * (new Date(left[key]) - new Date(right[key])));
        }
        return found[0] || null;
      };
      const chain = {
        then: (resolve, reject) => Promise.resolve(row() && attach(row())).then(resolve, reject),
        lean: async () => (row() ? clone(row()) : null),
        sort: (spec) => {
          order = spec;
          return chain;
        },
        select: () => chain
      };
      return chain;
    },
    find: (query) => {
      const found = rows.filter(row => matches(row, query));
      let cap = found.length;
      const chain = {
        sort: () => chain,
        limit: (n) => {
          cap = Number(n);
          return chain;
        },
        lean: async () => clone(found.slice(0, Number.isFinite(cap) ? Math.max(0, cap) : found.length))
      };
      return chain;
    },
    create: async (doc) => {
      const row = attach({ ...doc, _id: `edition-${nextId++}`, createdAt: 'then', updatedAt: 'then' });
      rows.push(row);
      return row;
    },
    findOneAndUpdate: async (query, patch) => {
      const row = rows.find(entry => matches(entry, query));
      if (!row) return null;
      if (patch?.$set?.['followUps.$']) {
        const index = row.followUps.findIndex(entry => entry.watch === query['followUps.watch']);
        row.followUps[index] = patch.$set['followUps.$'];
        return attach(row);
      }
      if (patch?.$push?.followUps) {
        row.followUps = [...(row.followUps || []), patch.$push.followUps];
        return attach(row);
      }
      if (patch && (patch.$set || patch.$push)) {
        const positional = Object.entries(patch.$set || {}).filter(([key]) => key.startsWith('items.$.'));
        if (patch.$set) Object.assign(row, Object.fromEntries(Object.entries(patch.$set).filter(([key]) => !key.startsWith('items.$.'))));
        if (positional.length) {
          const item = row.items.find(entry => elementMatches(entry, query.items.$elemMatch));
          positional.forEach(([key, value]) => { item[key.slice('items.$.'.length)] = value; });
        }
        const each = patch.$push?.items?.$each;
        if (Array.isArray(each)) row.items = [...(row.items || []), ...each];
        const checks = patch.$push?.checks?.$each;
        if (Array.isArray(checks)) row.checks = [...(row.checks || []), ...checks];
        const readings = patch.$push?.['items.$.readings'];
        if (readings) {
          const item = row.items.find(entry => elementMatches(entry, query.items.$elemMatch));
          item.readings = [...(item.readings || []), ...readings.$each].slice(0, readings.$slice);
        }
        return attach(row);
      }
      Object.assign(row, patch);
      return attach(row);
    },
    findOneAndDelete: async (query) => {
      const index = rows.findIndex(row => matches(row, query));
      return index === -1 ? null : rows.splice(index, 1)[0];
    }
  };
};

describe('the newsstand', () => {
  let server;
  let url;
  let Edition;
  let EditionProfile;
  let articles;
  let articleIds;
  let asAgent;
  let saved;
  let shares;
  let readArticle;
  let related;
  let skipShareLookups;

  beforeEach(async () => {
    Edition = makeStore();
    EditionProfile = makeStore();
    articles = [];
    asAgent = false;
    saved = [];
    shares = [];
    skipShareLookups = 0;
    readArticle = async () => ({ ok: true, url: '', title: 'The page’s own title', content: 'The body.', error: '' });
    const matches = (row, query) => Object.entries(query)
      .every(([key, value]) => value?.$in
        ? value.$in.includes(row[key] ?? null)
        : String(row[key]) === String(value));
    articleIds = jest.fn(async (key, { content, ...query }) => articles
      .filter(row => matches(row, query) && !content.$not.test(row.content || ''))
      .map(row => row[key]));
    const Article = {
      distinct: articleIds,
      findOne: (query) => ({
        lean: async () => structuredClone(articles.find(row => matches(row, query)) || null)
      }),
      findOneAndUpdate: async (query, patch, { upsert } = {}) => {
        const existing = articles.find(row => matches(row, query));
        if (existing) {
          Object.assign(existing, patch.$set || {});
          return existing;
        }
        if (!upsert) return null;
        const row = { _id: `article-${articles.length + 1}`, ...query, ...(patch.$setOnInsert || {}) };
        articles.push(row);
        return row;
      }
    };
    const SharedEdition = {
      findOne: (query) => ({
        lean: async () => {
          if (skipShareLookups > 0) {
            skipShareLookups -= 1;
            return null;
          }
          return shares.find(row => matches(row, query)) || null;
        }
      }),
      create: async (doc) => {
        if (shares.some(row => String(row.userId) === String(doc.userId)
          && String(row.editionId) === String(doc.editionId))) {
          const error = new Error('E11000 duplicate key');
          error.code = 11000;
          throw error;
        }
        const row = { ...doc };
        shares.push(row);
        return row;
      },
      findOneAndUpdate: async (query, patch) => {
        const row = shares.find(entry => matches(entry, query));
        if (!row) return null;
        Object.assign(row, patch.$set || patch);
        return row;
      },
      deleteOne: async (query) => {
        const index = shares.findIndex(row => matches(row, query));
        if (index !== -1) shares.splice(index, 1);
        return { deletedCount: index === -1 ? 0 : 1 };
      }
    };
    const app = express();
    app.use(express.json());
    app.use(buildEditionRouter({
      auth: (req, _res, next) => {
        req.user = { id: 'user-1' };
        if (asAgent) req.agentToken = { id: 'token-1', label: 'OpenClaw · Jarvis' };
        next();
      },
      humanOnly: (req, res, next) => (
        req.agentToken ? res.status(403).json({ error: 'Only you can do that, not an agent.' }) : next()
      ),
      Edition,
      EditionProfile,
      Article,
      readArticle: (...args) => readArticle(...args),
      relatedHighlights: (...args) => related(...args),
      SharedEdition,
      User: { findById: () => ({ select: () => ({ lean: async () => ({ displayName: 'Athan' }) }) }) },
      onArticleSaved: article => saved.push(article)
    }));
    server = await listen(app);
    url = `http://127.0.0.1:${server.address().port}`;
  });

  afterEach(() => server?.close());

  const send = async (path, method = 'GET', body) => {
    const res = await fetch(`${url}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    return { status: res.status, body: await res.json() };
  };

  /* "You already hold" is a claim about the reader's own library, so it is
     held to a floor, never offers the source the finding itself saved, and
     says unknown rather than nothing when the search could not run. */
  it('offers the one highlight a finding touches, and nothing below the bar', async () => {
    asAgent = true;
    const made = await send('/api/editions', 'POST', week());
    asAgent = false;
    const path = `/api/editions/${made.body._id}/items/item-1/held`;
    related = async () => [
      { objectId: 'weak', title: 'Barely related.', articleId: 'a0', score: 0.8 },
      { objectId: 'h1', title: 'Idempotency keys stop a retry doing it twice.', articleId: 'a1', articleTitle: 'Designing robust APIs', score: 0.9 }
    ];
    expect((await send(path)).body.held).toEqual({
      highlightId: 'h1', text: 'Idempotency keys stop a retry doing it twice.', articleId: 'a1', articleTitle: 'Designing robust APIs'
    });
    related = async () => [{ objectId: 'weak', title: 'Barely related.', articleId: 'a0', score: 0.8 }];
    expect((await send(path)).body).toEqual({ held: null });
    related = async () => { throw new Error('embedding service down'); };
    expect((await send(path)).body).toEqual({ held: null, unknown: true });
    asAgent = true;
    expect((await send(path)).status).toBe(403);
  });

  it('omits acceptance fixtures from the stand and inbox without removing their receipts', async () => {
    asAgent = true;
    await send('/api/editions', 'POST', week());
    const fixture = { ...Edition.rows[0], _id: 'edition-fixture', profile: 'noeis_acceptance_20261004', title: '[NOEIS ACCEPTANCE TEST] Private integration receipts' };
    Edition.rows.unshift(fixture);
    asAgent = false;
    const stand = await send('/api/editions?limit=1&open=newest');
    expect(stand.body.editions.map(issue => issue.title)).toEqual(['This Week in AI']);
    expect((await send('/api/editions/inbox')).body.items).toHaveLength(2);
    expect((await send('/api/editions/edition-fixture')).body.title).toBe(fixture.title);
  });

  it('takes a week from an agent and signs it', async () => {
    asAgent = true;
    const res = await send('/api/editions', 'POST', week());
    expect(res.status).toBe(201);
    expect(res.body.title).toBe('This Week in AI');
    expect(res.body.writtenBy).toBe('OpenClaw · Jarvis');
    expect(res.body.items).toHaveLength(2);
  });

  /* The refusal is read by an agent that can fix it and try again, so it
     names the item and what is missing. */
  it('refuses an item that will not say what would limit it, and says which', async () => {
    asAgent = true;
    const res = await send('/api/editions', 'POST', week({ items: [item({ boundary: '' }), item()] }));
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/needs a boundary/);
    expect(res.body.field).toBe('boundary');
    expect(Edition.rows).toHaveLength(0);
  });

  /* An edition is maintained, not accumulated. Asked twice for one week it
     replaces itself rather than printing Tuesday again. */
  it('replaces its own edition for the same window', async () => {
    asAgent = true;
    await send('/api/editions', 'POST', week());
    const again = await send('/api/editions', 'POST', week({ standfirst: 'Second pass.' }));
    expect(again.status).toBe(200);
    expect(again.body.standfirst).toBe('Second pass.');
    expect(Edition.rows).toHaveLength(1);
  });

  it('keeps what the reader already took when the agent rewrites the week', async () => {
    asAgent = true;
    const made = await send('/api/editions', 'POST', week());
    asAgent = false;
    await send(`/api/editions/${made.body._id}/items/item-1/save`, 'POST');
    asAgent = true;
    const rewritten = await send('/api/editions', 'POST', week({ standfirst: 'Rewritten.' }));
    expect(rewritten.body.items[0].savedArticleId).toBe('article-1');
    expect(rewritten.body.savedCount).toBe(1);
  });

  /* An empty section is not a failure, it is the most useful sentence a week
     can print about itself. */
  it('says which sections the week never filled', async () => {
    asAgent = true;
    const res = await send('/api/editions', 'POST', week());
    expect(res.body.unfilled).toEqual(['Infrastructure & systems', 'Evaluation & counterevidence']);
  });

  it('lists who filed into which column, and none of what they said', async () => {
    asAgent = true;
    await send('/api/editions', 'POST', week());
    const [row] = (await send('/api/editions')).body.editions;
    expect(row.items).toBeUndefined();
    expect(row.filings.length).toBeGreaterThan(0);
    row.filings.forEach((filing) => {
      expect(Object.keys(filing).sort()).toEqual(['filedAt', 'filedBy', 'filedByRuntime', 'saved', 'section']);
      expect(filing.saved).toBe(false);
    });
  });

  /* "Watch for X" is a promise the next issue keeps: it says what became of
     each line, and only of lines the last issue printed. */
  describe('what became of last week’s watch list', () => {
    const lastWeek = () => week({ watchNext: ['Whether UndoBench replicates', 'The next open-weight release'] });

    it('answers the last issue’s lines, and refuses one it never printed', async () => {
      asAgent = true;
      await send('/api/editions', 'POST', lastWeek());
      const next = { windowStart: '2026-09-08', windowEnd: '2026-09-14', headline: 'Recovery is the benchmark nobody runs.' };
      const refused = await send('/api/editions', 'POST', week({ ...next, followUps: [{ watch: 'Something else', status: 'happened' }] }));
      expect(refused.status).toBe(400);
      expect(refused.body.error).toMatch(/It printed: Whether UndoBench replicates/);
      const res = await send('/api/editions', 'POST', week({ ...next, followUps: [{ watch: 'whether undobench replicates', status: 'not_yet' }] }));
      expect(res.status).toBe(201);
      expect(res.body.headline).toBe('Recovery is the benchmark nobody runs.');
      expect(res.body.followUps).toEqual([{ watch: 'Whether UndoBench replicates', status: 'not_yet', note: '' }]);
    });

    /* Filed over the week: the newest answer to a line wins, and so does the
       newest headline, which has seen the most. */
    it('takes follow-ups and a headline from filings, newest winning', async () => {
      asAgent = true;
      await send('/api/editions', 'POST', lastWeek());
      const file = body => send('/api/editions/file', 'POST', { profile: 'this_week_in_ai', now: '2026-09-16', ...body });
      const opened = await file({ followUps: [{ watch: 'Whether UndoBench replicates', status: 'not_yet' }], headline: 'First guess.' });
      expect(opened.status).toBe(201);
      const later = await file({
        items: [item({ url: 'https://example.com/three' })],
        followUps: [{ watch: 'Whether UndoBench replicates', status: 'happened', note: 'A second lab got 45%.' }],
        headline: 'Recovery is the benchmark nobody runs.'
      });
      expect(later.status).toBe(200);
      expect(later.body.headline).toBe('Recovery is the benchmark nobody runs.');
      expect(later.body.followUps).toEqual([{ watch: 'Whether UndoBench replicates', status: 'happened', note: 'A second lab got 45%.' }]);
      expect((await file({ followUps: [{ watch: 'Nope', status: 'dropped' }] })).status).toBe(400);
    });

    /* Two agents answering different lines at once each keep their answer. */
    it('keeps both answers when two filings land together', async () => {
      asAgent = true;
      await send('/api/editions', 'POST', lastWeek());
      const file = body => send('/api/editions/file', 'POST', { profile: 'this_week_in_ai', now: '2026-09-16', ...body });
      await file({ headline: 'Opened.' });
      await Promise.all([
        file({ followUps: [{ watch: 'Whether UndoBench replicates', status: 'not_yet' }] }),
        file({ followUps: [{ watch: 'The next open-weight release', status: 'happened' }] })
      ]);
      const issue = (await send('/api/editions')).body.editions.find(row => String(row.windowStart).startsWith('2026-09-13'));
      expect(issue.followUps.map(entry => entry.watch).sort()).toEqual(['The next open-weight release', 'Whether UndoBench replicates']);
    });
  });

  describe('reading a source before keeping it', () => {
    const issue = async (passage = '') => {
      const made = await send('/api/editions', 'POST', week({
        items: [item({ passage }), item({ title: 'A second', url: 'https://example.com/two' })]
      }));
      return `/api/editions/${made.body._id}/items/item-1/read`;
    };

    it('reads only the filed URL, checking the passage without changing the issue or Library', async () => {
      const path = await issue('Loss keeps falling');
      const original = JSON.stringify(Edition.rows);
      articles.push({ _id: 'theirs', userId: 'user-2', url: item().url, content: 'Private copy' });
      readArticle = jest.fn(async () => ({ ok: true, content: 'Loss keeps falling.\n\nA & B <script>' }));
      const response = await fetch(`${url}${path}?url=https://example.com/other`);
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toMatch(/no-store/);
      expect(await response.json()).toEqual({
        content: '<p>Loss keeps falling.</p>\n<p>A &amp; B &lt;script&gt;</p>',
        passageCheck: 'found',
        savedArticleId: null
      });
      expect(readArticle.mock.calls).toEqual([[{ url: item().url }]]);
      expect(JSON.stringify(Edition.rows)).toBe(original);
      expect(articles).toHaveLength(1);
      expect(saved).toEqual([]);
    });

    it('uses the owner’s existing copy and never returns notes or active markup', async () => {
      const path = await issue('Different claim');
      articles.push({
        _id: 'mine', userId: 'user-1', url: item().url, highlights: [{ note: 'Private note' }],
        content: '<p>My <em>saved</em> copy.</p><script>Different claim</script>'
      });
      readArticle = jest.fn();
      expect(await send(path)).toEqual({
        status: 200,
        body: { content: '<p>My saved copy.</p>', passageCheck: 'missing', savedArticleId: 'mine' }
      });
      expect(readArticle).not.toHaveBeenCalled();
      expect(Edition.rows[0].items[0].savedArticleId).toBeFalsy();
      expect(saved).toEqual([]);
    });

    it('reads past an empty saved link without filling it or claiming a saved passage', async () => {
      const path = await issue();
      articles.push({ _id: 'mine', userId: 'user-1', url: item().url, content: '' });
      Edition.rows[0].items[0].savedArticleId = 'mine';
      expect((await send(path)).body).toEqual({ content: '<p>The body.</p>', passageCheck: '', savedArticleId: null });
      expect(articles[0].content).toBe('');
      expect(saved).toEqual([]);
    });

    it('refuses agents and unowned or unknown items before fetching', async () => {
      const path = await issue();
      readArticle = jest.fn();
      asAgent = true;
      expect((await send(path)).status).toBe(403);
      asAgent = false;
      expect((await send(path.replace('item-1', 'missing'))).status).toBe(404);
      Edition.rows[0].userId = 'user-2';
      expect((await send(path)).status).toBe(404);
      expect(readArticle).not.toHaveBeenCalled();
    });

    it('returns a safe fallback for unavailable and empty sources without saving a stub', async () => {
      const path = await issue('A claim');
      for (const result of [{ ok: false, error: 'private diagnostic', content: 'Access denied' }, { ok: true, content: '  ' }]) {
        readArticle = async () => result;
        expect(await send(path)).toEqual({
          status: 422,
          body: { error: 'This source is unavailable here. Open the original instead.' }
        });
      }
      expect(articles).toEqual([]);
      expect(saved).toEqual([]);
    });
  });

  describe('the save door', () => {
    it('takes a source across into the library and remembers that it did', async () => {
      asAgent = true;
      const made = await send('/api/editions', 'POST', week());
      asAgent = false;
      const res = await send(`/api/editions/${made.body._id}/items/item-2/save`, 'POST');
      expect(res.status).toBe(200);
      expect(articles[0].url).toBe('https://example.com/two');
      expect(res.body.edition.items[1].savedArticleId).toBe('article-1');
      expect(saved).toHaveLength(1);
    });

    /* The seam in "seamless": a source taken from an agent's paper used to
       arrive as a row you could file but not read. */
    /* The reader renders a body as HTML, so text saved raw is one unbroken run
       with no sentence to highlight — the seam this door exists to close. */
    it('arrives readable, paragraphed, with the page’s own title', async () => {
      asAgent = true;
      const made = await send('/api/editions', 'POST', week());
      asAgent = false;
      const res = await send(`/api/editions/${made.body._id}/items/item-1/save`, 'POST');
      expect(res.body.readable).toBe(true);
      expect(articles[0].content).toBe('<p>The body.</p>');
      expect(articles[0].title).toBe('The page’s own title');
    });

    /* A paywall answering 403 is still a source worth keeping. The save must
       not be lost, and the reader must be told why the text is missing. */
    it('still saves when the source will not be read, and says why', async () => {
      readArticle = async () => ({ ok: false, url: '', title: '', content: '', error: 'That source request failed with HTTP 403.' });
      asAgent = true;
      const made = await send('/api/editions', 'POST', week());
      asAgent = false;
      const res = await send(`/api/editions/${made.body._id}/items/item-1/save`, 'POST');
      expect(res.status).toBe(200);
      expect(res.body.readable).toBe(false);
      expect(res.body.readError).toMatch(/403/);
      /* Filed anyway, under the agent's title, so the click is not lost. */
      expect(articles[0].title).toBe('A paper about scaling');
      expect(articles[0].content).toBe('');
    });

    const keep = async (action, passage) => {
      const issue = week();
      issue.items[0].passage = passage;
      const made = await send('/api/editions', 'POST', issue);
      return send(`/api/editions/${made.body._id}/items/item-1/${action}`, 'POST');
    };

    it.each([['save', ''], ['later', null], ['save', undefined]])(
      '%s fills only the owner’s empty link (%p) and keeps its annotations',
      async (action, content) => {
        const mine = { _id: 'mine', url: item().url, userId: 'user-1', title: 'My title', highlights: [{ note: 'Keep this.' }] };
        articles.push({ _id: 'theirs', url: item().url, userId: 'user-2', content: '' }, { ...mine, content });
        const res = await keep(action, 'The body');
        expect(res.body).toMatchObject({ articleId: 'mine', readable: true, readError: '' });
        expect(res.body.edition.items[0].passageCheck).toBe('found');
        expect(articles).toHaveLength(2);
        expect(articles[0].content).toBe('');
        expect(articles[1]).toMatchObject({ ...mine, content: '<p>The body.</p>' });
        if (action === 'later') expect(articles[1].placement).toBe('later');
      }
    );

    it('uses an existing copy even when the publisher is unavailable', async () => {
      articles.push({ _id: 'mine', url: item().url, userId: 'user-1', content: '<p>Rain &amp; snow.</p>' });
      readArticle = jest.fn(async () => ({ ok: false, error: 'HTTP 403' }));
      const res = await keep('save', 'Rain & snow');
      expect(res.body).toMatchObject({ articleId: 'mine', readable: true, readError: '' });
      expect(res.body.edition.items[0].passageCheck).toBe('found');
      expect(readArticle).not.toHaveBeenCalled();
    });

    it('preserves and checks the copy saved by another tab while fetching', async () => {
      articles.push({ _id: 'mine', url: item().url, userId: 'user-1', content: '' });
      readArticle = async () => {
        articles[0].content = '<p>My copy.</p>';
        return { ok: true, content: 'Publisher version.' };
      };
      const res = await keep('later', 'Publisher version');
      expect(res.body).toMatchObject({ articleId: 'mine', readable: true, placed: true });
      expect(res.body.edition.items[0].passageCheck).toBe('missing');
      expect(articles[0].content).toBe('<p>My copy.</p>');
    });

    /* An agent that could take sources into the library could fill it with
       its own reading. */
    it('is the reader\'s door, not the agent\'s', async () => {
      asAgent = true;
      const made = await send('/api/editions', 'POST', week());
      const res = await send(`/api/editions/${made.body._id}/items/item-1/save`, 'POST');
      expect(res.status).toBe(403);
      expect(articles).toHaveLength(0);
    });

    it('checks the passage against the source it saves', async () => {
      readArticle = async () => ({ ok: true, url: '', title: 'UndoBench', content: 'Results.\n\nAgents reached a task competence of 83.54% across workflows.', error: '' });
      asAgent = true;
      const made = await send('/api/editions', 'POST', week({
        items: [
          item({ passage: 'a task competence of 83.54%' }),
          item({ title: 'A second', url: 'https://example.com/two', passage: 'recovery doubled after retries' })
        ]
      }));
      expect(made.body.items.map(entry => entry.passageCheck)).toEqual(['unchecked', 'unchecked']);
      asAgent = false;
      await send(`/api/editions/${made.body._id}/items/item-1/save`, 'POST');
      const res = await send(`/api/editions/${made.body._id}/items/item-2/save`, 'POST');
      expect(res.body.edition.items.map(entry => entry.passageCheck)).toEqual(['found', 'missing']);
    });

    it('leaves a passage unchecked when the source could not be read', async () => {
      readArticle = async () => ({ ok: false, url: '', title: '', content: '', error: 'That source request failed with HTTP 403.' });
      asAgent = true;
      const made = await send('/api/editions', 'POST', week({ items: [item({ passage: 'a task competence of 83.54%' }), item({ title: 'A second', url: 'https://example.com/two' })] }));
      asAgent = false;
      const res = await send(`/api/editions/${made.body._id}/items/item-1/save`, 'POST');
      expect(res.body.edition.items[0].passageCheck).toBe('unchecked');
      expect(res.body.edition.items[1].passageCheck).toBe('');
    });

    it('says so when the item is not in the paper', async () => {
      asAgent = true;
      const made = await send('/api/editions', 'POST', week());
      asAgent = false;
      expect((await send(`/api/editions/${made.body._id}/items/nope/save`, 'POST')).status).toBe(404);
      expect((await send('/api/editions/missing/items/item-1/save', 'POST')).status).toBe(404);
    });
  });

  describe('sharing a paper', () => {
    const share = async (id, method = 'POST', body) => send(`/api/editions/${id}/share`, method, body);

    it('mints a link, and hands back the same one when asked twice', async () => {
      asAgent = true;
      const made = await send('/api/editions', 'POST', week());
      asAgent = false;
      const first = await share(made.body._id);
      expect(first.status).toBe(201);
      expect(first.body.slug).toBeTruthy();
      /* A reader who already sent the first link must not end up with two
         live URLs for one paper. */
      const again = await share(made.body._id);
      expect(again.status).toBe(200);
      expect(again.body.slug).toBe(first.body.slug);
      expect(shares).toHaveLength(1);
    });

    /* An agent that could publish its own paper could publish on the
       reader's behalf, under the reader's name. */
    it('is the reader’s to publish, not the agent’s', async () => {
      asAgent = true;
      const made = await send('/api/editions', 'POST', week());
      expect((await share(made.body._id)).status).toBe(403);
      expect(shares).toHaveLength(0);
    });

    it('reads back whether a paper is shared', async () => {
      asAgent = true;
      const made = await send('/api/editions', 'POST', week());
      asAgent = false;
      const before = await share(made.body._id, 'GET');
      expect(before.body.shared).toBe(false);
      expect(before.body.preview.title).toBe('This Week in AI');
      expect(before.body.currentHash).toBeTruthy();
      await share(made.body._id);
      expect((await share(made.body._id, 'GET')).body.shared).toBe(true);
    });

    /* Revoking removes the row, so the link stops resolving rather than
       resolving to a refusal that confirms the paper exists. */
    it('revokes, and the link stops resolving', async () => {
      asAgent = true;
      const made = await send('/api/editions', 'POST', week());
      asAgent = false;
      const { body: { slug } } = await share(made.body._id);
      expect((await send(`/api/public/editions/${slug}`)).status).toBe(200);
      expect((await share(made.body._id, 'DELETE')).status).toBe(200);
      expect((await send(`/api/public/editions/${slug}`)).status).toBe(404);
    });

    /* A paper thrown away takes its public link with it. */
    it('deleting the edition ends its link', async () => {
      asAgent = true;
      const made = await send('/api/editions', 'POST', week());
      asAgent = false;
      const { body: { slug } } = await share(made.body._id);
      expect((await send(`/api/editions/${made.body._id}`, 'DELETE')).status).toBe(200);
      expect((await send(`/api/public/editions/${slug}`)).status).toBe(404);
    });

    /* A public edition is the reading. What the reader did with it afterwards
       is theirs. */
    it('publishes the paper and nothing about the reader', async () => {
      asAgent = true;
      const made = await send('/api/editions', 'POST', week());
      asAgent = false;
      await send(`/api/editions/${made.body._id}/items/item-1/save`, 'POST');
      const { body: { slug } } = await share(made.body._id);

      const seen = await send(`/api/public/editions/${slug}`);
      expect(seen.status).toBe(200);
      expect(seen.body.title).toBe('This Week in AI');
      expect(seen.body.ownerDisplayName).toBe('Athan');
      expect(seen.body.savedCount).toBeUndefined();
      expect(seen.body.items.every(item => item.savedArticleId === undefined)).toBe(true);
      /* The standard still travels: every item carries its boundary. */
      expect(seen.body.items.every(item => item.boundary)).toBe(true);
      /* The agent is named by what it is, not by the label typed for its token. */
      expect(seen.body.writtenBy).toBe('OpenClaw');
      expect(JSON.stringify(seen.body)).not.toMatch(/Jarvis/);
    });

    it('keeps personal recommendations out of new, updated and already published copies', async () => {
      const why = 'You saved “Private scaling notes”.';
      const draft = week({ items: week().items.map(row => ({ ...row, why })) });
      asAgent = true;
      const { body: { _id } } = await send('/api/editions', 'POST', draft);
      asAgent = false;
      const own = await send(`/api/editions/${_id}`);
      expect(own.body.items[0].why).toBe(why);
      const { body: preview } = await share(_id, 'GET');
      expect(preview.preview.items).toHaveLength(2);
      expect(preview.preview.items.every(row => !('why' in row))).toBe(true);
      const { body: { slug } } = await share(_id, 'POST', { previewHash: preview.currentHash });
      expect(shares[0].snapshot).toEqual(preview.preview);

      // An old frozen copy must be safe without rebuilding it from the private issue.
      const legacy = shares[0].snapshot;
      legacy.items[1].why = why;
      legacy.items[1].references = [{ title: 'Private scaling notes', articleId: 'private-id' }];
      shares[0].contentHash = hashPublicEdition(legacy);
      const { body: status } = await share(_id, 'GET');
      expect(status.snapshot).toEqual(preview.preview);
      expect(status.contentHash).toBe(preview.currentHash);
      expect(status.stale).toBe(false);
      expect(legacy.items[1].why).toBe(why);

      asAgent = true;
      await send('/api/editions', 'POST', { ...draft, standfirst: 'A later edit.' });
      asAgent = false;
      expect((await send(`/api/public/editions/${slug}`)).body).toEqual(preview.preview);
      const { body: changed } = await share(_id, 'GET');
      expect(changed.stale).toBe(true);
      const updated = await share(_id, 'PUT', { previewHash: changed.currentHash });
      expect(updated.body.slug).toBe(slug);
      expect(shares[0].snapshot.standfirst).toBe('A later edit.');
      expect(JSON.stringify(shares[0].snapshot)).not.toContain('Private scaling notes');
    });

    it('says nothing about a slug that was never minted', async () => {
      expect((await send('/api/public/editions/nope')).status).toBe(404);
    });

    it('keeps the published snapshot when the private issue is rewritten', async () => {
      asAgent = true;
      const made = await send('/api/editions', 'POST', week({ standfirst: 'First pass.' }));
      asAgent = false;
      const { body: { slug } } = await share(made.body._id);
      asAgent = true;
      await send('/api/editions', 'POST', week({ standfirst: 'Rewritten in private.' }));
      asAgent = false;
      const seen = await send(`/api/public/editions/${slug}`);
      expect(seen.body.standfirst).toBe('First pass.');
      const status = await share(made.body._id, 'GET');
      expect(status.body.stale).toBe(true);
    });

    it('updates the snapshot under the same slug when the owner asks', async () => {
      asAgent = true;
      const made = await send('/api/editions', 'POST', week({ standfirst: 'First pass.' }));
      asAgent = false;
      const created = await share(made.body._id);
      asAgent = true;
      await send('/api/editions', 'POST', week({ standfirst: 'Second pass.' }));
      asAgent = false;
      const preview = await share(made.body._id, 'GET');
      const updated = await share(made.body._id, 'PUT', { previewHash: preview.body.currentHash });
      expect(updated.status).toBe(200);
      expect(updated.body.slug).toBe(created.body.slug);
      expect(updated.body.stale).toBe(false);
      const seen = await send(`/api/public/editions/${created.body.slug}`);
      expect(seen.body.standfirst).toBe('Second pass.');
    });

    it('refuses to publish a preview the issue has already left behind', async () => {
      asAgent = true;
      const made = await send('/api/editions', 'POST', week({ standfirst: 'First pass.' }));
      asAgent = false;
      const preview = await share(made.body._id, 'GET');
      asAgent = true;
      await send('/api/editions', 'POST', week({ standfirst: 'Moved on.' }));
      asAgent = false;
      const stale = await share(made.body._id, 'POST', { previewHash: preview.body.currentHash });
      expect(stale.status).toBe(409);
      expect(shares).toHaveLength(0);
    });

    it('converges when two creates race the unique index', async () => {
      asAgent = true;
      const made = await send('/api/editions', 'POST', week());
      asAgent = false;
      shares.push({
        userId: 'user-1',
        editionId: made.body._id,
        slug: 'held',
        ownerDisplayName: 'Athan',
        snapshot: { title: 'Held' },
        contentHash: 'abc',
        publishedAt: new Date().toISOString()
      });
      skipShareLookups = 1;
      const res = await share(made.body._id);
      expect(res.status).toBe(200);
      expect(res.body.slug).toBe('held');
      expect(shares).toHaveLength(1);
    });

    it('does not let an agent replace a published version', async () => {
      asAgent = true;
      const made = await send('/api/editions', 'POST', week());
      asAgent = false;
      await share(made.body._id);
      asAgent = true;
      expect((await share(made.body._id, 'PUT', { previewHash: 'nope' })).status).toBe(403);
    });

    it('strips private fields instead of subtracting a few from the owner payload', async () => {
      asAgent = true;
      const made = await send('/api/editions', 'POST', week({
        items: [
          item({ note: 'Editorial aside.', savedArticleId: 'should-not-leak' }),
          item({ title: 'A second', url: 'https://example.com/two' })
        ]
      }));
      asAgent = false;
      const { body: { slug } } = await share(made.body._id);
      const seen = await send(`/api/public/editions/${slug}`);
      expect(seen.body._id).toBeUndefined();
      expect(seen.body.userId).toBeUndefined();
      expect(seen.body.savedCount).toBeUndefined();
      expect(seen.body.items[0].savedArticleId).toBeUndefined();
      expect(seen.body.items[0].filedBy).toBeUndefined();
      expect(seen.body.items[0].note).toBe('Editorial aside.');
      expect(seen.body.items[0].url).toBe('https://example.com/paper');
    });

    it('does not cache a public edition after it has been revoked', async () => {
      asAgent = true;
      const made = await send('/api/editions', 'POST', week());
      asAgent = false;
      const { body: { slug } } = await share(made.body._id);
      const live = await fetch(`${url}/api/public/editions/${slug}`);
      expect(live.headers.get('cache-control')).toMatch(/no-store/);
    });
  });

  describe('new arrivals', () => {
    it('lists unread items across papers, and drops one once it is opened', async () => {
      asAgent = true;
      const made = await send('/api/editions', 'POST', week());
      asAgent = false;
      const inbox = await send('/api/editions/inbox');
      expect(inbox.status).toBe(200);
      expect(inbox.body.items).toHaveLength(2);
      expect(inbox.body.items[0].finding).toBeUndefined();
      const power = await send('/api/editions/inbox?view=power');
      expect(power.body.items[0]).toMatchObject({
        finding: expect.any(String),
        boundary: expect.any(String)
      });
      await send(`/api/editions/${made.body._id}/items/item-1/state`, 'POST', { status: 'opened' });
      const after = await send('/api/editions/inbox');
      expect(after.body.items.map(row => row.itemId)).toEqual(['item-2']);
    });

    it('saves a source into Up next with the agent’s why, and takes it out of New', async () => {
      asAgent = true;
      const why = 'It answers the question you left on your Scaling page.';
      const made = await send('/api/editions', 'POST', week({ items: [item({ why }), item({ title: 'A second', url: 'https://example.com/two' })] }));
      asAgent = false;
      const later = await send(`/api/editions/${made.body._id}/items/item-1/later`, 'POST');
      expect(later.status).toBe(200);
      expect(later.body.placed).toBe(true);
      expect(articles[0].placement).toBe('later');
      expect(articles[0].placementReason).toBe(why);
      expect((await send('/api/editions/inbox')).body.items.map(row => row.itemId)).toEqual(['item-2']);
    });

    it('keeps reading progress and Up next independent through either order and a rewrite', async () => {
      asAgent = true;
      const made = await send('/api/editions', 'POST', week());
      const path = `/api/editions/${made.body._id}/items/item-1`;
      asAgent = false;
      await send(`${path}/state`, 'POST', { status: 'opened' });
      const saved = await send(`${path}/later`, 'POST');
      expect(saved.body.edition.items[0]).toMatchObject({ readerStatus: 'later', wasOpened: true });
      await send(`${path}/state`, 'POST', { status: 'new' });
      const queued = await send(`${path}/later`, 'POST');
      expect(queued.body.edition.items[0].wasOpened).toBeUndefined();
      const read = await send(`${path}/state`, 'POST', { status: 'opened' });
      expect(read.body.edition.items[0]).toMatchObject({ readerStatus: 'later', wasOpened: true });
      asAgent = true;
      const rewritten = await send('/api/editions', 'POST', week());
      expect(rewritten.body.items[0]).toMatchObject({ readerStatus: 'later', wasOpened: true });
    });

    it('keeps the item’s id and the reader’s choice when the week is rewritten', async () => {
      asAgent = true;
      const made = await send('/api/editions', 'POST', week());
      asAgent = false;
      await send(`/api/editions/${made.body._id}/items/item-1/state`, 'POST', { status: 'opened' });
      asAgent = true;
      const rewritten = await send('/api/editions', 'POST', week({
        items: [
          item({ title: 'A second', url: 'https://example.com/two' }),
          item({ title: 'A paper about scaling', url: 'https://example.com/paper' })
        ]
      }));
      const paper = rewritten.body.items.find(row => row.url.includes('/paper'));
      expect(paper.itemId).toBe('item-1');
      expect(paper.readerStatus).toBe('opened');
    });

    it('is the reader’s to triage, not the agent’s', async () => {
      asAgent = true;
      const made = await send('/api/editions', 'POST', week());
      expect((await send(`/api/editions/${made.body._id}/items/item-1/state`, 'POST', { status: 'dismissed' })).status).toBe(403);
      expect((await send(`/api/editions/${made.body._id}/items/item-1/later`, 'POST')).status).toBe(403);
    });

    it('restores a dismissed arrival', async () => {
      asAgent = true;
      const made = await send('/api/editions', 'POST', week());
      asAgent = false;
      await send(`/api/editions/${made.body._id}/items/item-1/state`, 'POST', { status: 'dismissed' });
      expect((await send('/api/editions/inbox')).body.items).toHaveLength(1);
      await send(`/api/editions/${made.body._id}/items/item-1/state`, 'POST', { status: 'new' });
      expect((await send('/api/editions/inbox')).body.items).toHaveLength(2);
    });
  });

  it('lists the stand without dragging every item along', async () => {
    asAgent = true;
    await send('/api/editions', 'POST', week());
    asAgent = false;
    const res = await send('/api/editions');
    expect(res.status).toBe(200);
    expect(res.body.editions).toHaveLength(1);
    expect(res.body.editions[0].items).toBeUndefined();
    expect(res.body.editions[0].itemCount).toBe(2);
  });

  it('opens each paper’s newest issue on the stand when asked', async () => {
    asAgent = true;
    await send('/api/editions', 'POST', week());
    await send('/api/editions', 'POST', week({ windowStart: '2026-09-08', windowEnd: '2026-09-14' }));
    asAgent = false;
    // Newest is the issue whose week starts last, the one the stand prints.
    const rows = (await send('/api/editions?open=newest')).body.editions;
    const newest = rows.find(row => String(row.windowStart).startsWith('2026-09-08'));
    const older = rows.find(row => row !== newest);
    expect(newest.items.map(row => row.title)).toEqual(['A paper about scaling', 'A second']);
    expect(newest.filings).toHaveLength(2);
    expect(older.items).toBeUndefined();
  });

  it('marks only the reader’s empty saved links, once per issue or opened stand, without loading articles', async () => {
    const { body } = await send('/api/editions', 'POST', week());
    const path = `/api/editions/${body._id}`;
    await send(path);
    expect(articleIds).not.toHaveBeenCalled();
    articles.push(
      { _id: 'link', userId: 'user-1', content: '  ' },
      { _id: 'full', userId: 'user-1', content: '<p>Private article.</p>' },
      { _id: 'theirs', userId: 'user-2', content: '' }
    );
    const [first, second] = Edition.rows[0].items;
    first.savedArticleId = 'link';
    second.savedArticleId = 'full';
    await send('/api/editions');
    expect(articleIds).not.toHaveBeenCalled();
    const issue = (await send(path)).body;
    const stand = (await send('/api/editions?open=newest')).body.editions;
    expect(articleIds).toHaveBeenCalledTimes(2);
    expect(stand[0].items).toEqual(issue.items);
    expect(issue.items[0].savedLinkOnly).toBe(true);
    expect(issue.items[1].savedLinkOnly).toBeUndefined();
    expect(JSON.stringify(issue)).not.toContain('Private article.');
    asAgent = true;
    expect((await send(path)).body.items[0].savedLinkOnly).toBeUndefined();
    expect(articleIds).toHaveBeenCalledTimes(2);
    asAgent = false;
    first.savedArticleId = 'theirs';
    expect((await send(path)).body.items[0].savedLinkOnly).toBeUndefined();
    articleIds.mockRejectedValueOnce(new Error('Library offline'));
    expect((await send(path)).body.items[0].finding).toBe(first.finding);
  });

  /* OpenClaw lists the stand before filing so it continues a run. A hundred
     was a season of a daily paper; the clamp ate the rest. Five hundred is
     still a bound — not a scan of everything. */
  it('lets the stand list grow past a hundred, and still clamps', async () => {
    for (let i = 0; i < 520; i += 1) {
      Edition.rows.push({
        _id: `edition-stand-${i + 1}`,
        userId: 'user-1',
        profile: 'this_week_in_ai',
        title: `Issue ${i + 1}`,
        items: [],
        createdAt: 'then',
        updatedAt: 'then'
      });
    }
    expect((await send('/api/editions')).body.editions).toHaveLength(40);
    expect((await send('/api/editions?limit=200')).body.editions).toHaveLength(200);
    expect((await send('/api/editions?limit=500')).body.editions).toHaveLength(500);
    expect((await send('/api/editions?limit=999')).body.editions).toHaveLength(500);
  });

  /* recall asks the stand for a thought. Every word must be in the
     paper, the items that carry them come back best first, and another
     reader's paper is never read. */
  it('searches the stand for a thought, and only the reader\'s own', async () => {
    const paper = (over) => ({
      profile: 'this_week_in_ai',
      createdAt: 'then',
      updatedAt: 'then',
      ...over
    });
    Edition.rows.push(
      paper({
        _id: 'edition-s1',
        userId: 'user-1',
        title: 'Scaling week',
        items: [
          item({ itemId: 'a', title: 'Unrelated', finding: 'Nothing here.' }),
          item({ itemId: 'b', title: 'Sparse scaling', finding: 'Mixture models scale cheaper.', plain: 'Sparse models cost less to scale.' })
        ]
      }),
      paper({ _id: 'edition-s2', userId: 'user-1', title: 'Robotics week', items: [item({ itemId: 'c', title: 'Grippers', finding: 'Soft grippers held up.' })] }),
      paper({ _id: 'edition-s3', userId: 'someone-else', title: 'Scaling week', items: [item({ itemId: 'd', title: 'Sparse scaling', finding: 'Theirs.' })] })
    );

    const hit = await send('/api/editions?q=sparse%20scaling');
    expect(hit.status).toBe(200);
    expect(hit.body.editions.map(row => row._id)).toEqual(['edition-s1']);
    expect(hit.body.editions[0].matches).toEqual([
      expect.objectContaining({ itemId: 'b', title: 'Sparse scaling', finding: 'Sparse models cost less to scale.' })
    ]);
    expect(hit.body.editions[0].items).toBeUndefined();

    /* Every word, not any word: "sparse grippers" is in no single paper. */
    expect((await send('/api/editions?q=sparse%20grippers')).body.editions).toEqual([]);
    /* A masthead hit still counts, with no items to point at. */
    const masthead = await send('/api/editions?q=robotics');
    expect(masthead.body.editions.map(row => row._id)).toEqual(['edition-s2']);
    expect(masthead.body.editions[0].matches).toEqual([]);
    /* Without a query the stand is unchanged. */
    expect((await send('/api/editions')).body.editions[0].matches).toBeUndefined();
  });

  it('opens one edition, and says so when there is none', async () => {
    asAgent = true;
    const made = await send('/api/editions', 'POST', week());
    asAgent = false;
    expect((await send(`/api/editions/${made.body._id}`)).body.items).toHaveLength(2);
    expect((await send('/api/editions/missing')).status).toBe(404);
    /* A profile key is not an edition id. Mongoose CastError used to 500 here. */
    const asProfile = await send('/api/editions/this_week_in_ai');
    expect(asProfile.status).toBe(404);
    expect(asProfile.body.error).toBe('No such edition.');
  });

  /* An agent that could delete its own back issues could quietly rewrite what
     it told you last week. */
  it('lets the reader throw a paper out, and not the agent', async () => {
    asAgent = true;
    const made = await send('/api/editions', 'POST', week());
    expect((await send(`/api/editions/${made.body._id}`, 'DELETE')).status).toBe(403);
    asAgent = false;
    expect((await send(`/api/editions/${made.body._id}`, 'DELETE')).status).toBe(200);
    expect(Edition.rows).toHaveLength(0);
  });
});

/**
 * A paper the reader configured, and kept up daily without losing Monday.
 */
describe('topics the reader configures, and filing into them', () => {
  let server;
  let url;
  let Edition;
  let EditionProfile;

  const listen2 = (app) => new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
  });

  beforeEach(async () => {
    Edition = makeStore();
    EditionProfile = makeStore();
    const app = express();
    app.use(express.json());
    app.use(buildEditionRouter({
      auth: (req, _res, next) => {
        req.user = { id: 'user-1' };
        req.agentToken = { id: 'token-1', label: 'OpenClaw · Jarvis' };
        next();
      },
      humanOnly: (req, res, next) => (
        req.agentToken ? res.status(403).json({ error: 'Only you can do that, not an agent.' }) : next()
      ),
      Edition,
      EditionProfile,
      Article: { findOneAndUpdate: async () => ({ _id: 'a1' }) }
    }));
    server = await listen2(app);
    url = `http://127.0.0.1:${server.address().port}`;
  });

  afterEach(() => server?.close());

  const send = async (path, method = 'GET', body) => {
    const response = await fetch(`${url}${path}`, {
      method,
      headers: { 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    return { status: response.status, body: await response.json() };
  };

  const configure = (over = {}) => send('/api/edition-profiles', 'POST', {
    key: 'biotech',
    title: 'This Month in Biotech',
    cadence: 'monthly',
    sections: [{ key: 'clinical_evidence', label: 'Clinical evidence' }],
    ...over
  });

  const finding = (over = {}) => ({
    title: 'A trial reads out',
    url: 'https://example.com/one',
    section: 'clinical_evidence',
    finding: 'The trial reported a twelve point improvement.',
    boundary: 'Single site, n=40, no replication.',
    ...over
  });

  it('lets an agent configure a topic, and editing it does not open a second', async () => {
    const created = await configure();
    expect(created.status).toBe(201);
    expect(created.body.cadence).toBe('monthly');

    const edited = await configure({ cadence: 'weekly' });
    expect(edited.status).toBe(200);
    expect(edited.body.cadence).toBe('weekly');

    const listed = await send('/api/edition-profiles');
    expect(listed.body.profiles).toHaveLength(1);
    expect(listed.body.builtIn).toEqual(expect.arrayContaining(['this_week_in_ai']));
  });

  it('lets a paper have no columns, and does not invent evidence ones', async () => {
    const created = await configure({ sections: [] });
    expect(created.status).toBe(201);
    expect(created.body.sections).toEqual([]);

    const filed = await send('/api/editions/file', 'POST', {
      profile: 'biotech',
      items: [finding()]
    });
    expect(filed.status).toBe(201);
    expect(filed.body.sections).toEqual([]);
    expect(filed.body.itemCount).toBe(1);
  });

  it('keeps standing columns when an edit omits them', async () => {
    await configure();
    const edited = await send('/api/edition-profiles', 'POST', {
      key: 'biotech',
      title: 'This Month in Biotech',
      cadence: 'weekly'
    });
    expect(edited.status).toBe(200);
    expect(edited.body.sections).toEqual([{ key: 'clinical_evidence', label: 'Clinical evidence' }]);
  });

  /* Who keeps a column is the reader's standing instruction, like the column. */
  it('names who keeps each column, and carries it onto the edition', async () => {
    const created = await configure({
      sections: [
        { key: 'clinical_evidence', label: 'Clinical evidence', keeper: { runtime: 'Claude', label: 'Claude · trials desk' } },
        { key: 'policy', label: 'Policy' }
      ]
    });
    expect(created.body.sections).toEqual([
      { key: 'clinical_evidence', label: 'Clinical evidence', keeper: { runtime: 'claude-code', label: 'Claude · trials desk' } },
      { key: 'policy', label: 'Policy' }
    ]);
    const filed = await send('/api/editions/file', 'POST', { profile: 'biotech', items: [finding()] });
    expect(filed.body.sections[0].keeper).toEqual({ runtime: 'claude-code', label: 'Claude · trials desk' });
  });

  it('keeps a column’s keeper through an edit that does not mention it, and lets it go when asked', async () => {
    await configure({ sections: [{ key: 'clinical_evidence', label: 'Clinical evidence', keeper: { runtime: 'codex' } }] });
    const omitted = await send('/api/edition-profiles', 'POST', { key: 'biotech', title: 'This Month in Biotech' });
    expect(omitted.body.sections[0].keeper).toEqual({ runtime: 'codex', label: '' });
    const renamed = await configure({ sections: [{ key: 'clinical_evidence', label: 'Trials' }] });
    expect(renamed.body.sections[0]).toEqual({ key: 'clinical_evidence', label: 'Trials', keeper: { runtime: 'codex', label: '' } });
    const empty = await configure({ sections: [{ key: 'clinical_evidence', label: 'Trials', keeper: {} }] });
    expect(empty.body.sections[0].keeper).toEqual({ runtime: 'codex', label: '' });
    const released = await configure({ sections: [{ key: 'clinical_evidence', label: 'Trials', keeper: null }] });
    expect(released.body.sections[0]).toEqual({ key: 'clinical_evidence', label: 'Trials' });
  });

  it('puts those columns on the edition an agent files', async () => {
    await configure({
      sections: [
        { key: 'deployment', label: 'Deployment' },
        { key: 'policy', label: 'Policy' }
      ]
    });
    const filed = await send('/api/editions/file', 'POST', {
      profile: 'biotech',
      items: [finding({ section: 'deployment' })]
    });
    expect(filed.status).toBe(201);
    expect(filed.body.sections).toEqual([
      { key: 'deployment', label: 'Deployment' },
      { key: 'policy', label: 'Policy' }
    ]);
  });

  // The whole point: filing tomorrow must not delete today.
  it('adds to the running issue instead of replacing it', async () => {
    await configure();
    const monday = await send('/api/editions/file', 'POST', { profile: 'biotech', items: [finding()] });
    expect(monday.status).toBe(201);
    expect(monday.body.itemCount).toBe(1);

    const tuesday = await send('/api/editions/file', 'POST', {
      profile: 'biotech',
      items: [finding({ title: 'A second readout', url: 'https://example.com/two' })]
    });
    expect(tuesday.status).toBe(200);
    expect(tuesday.body.itemCount).toBe(2);
    expect(tuesday.body.added).toBe(1);
    expect(Edition.rows).toHaveLength(1);
  });

  it('skips a link the issue already holds rather than printing it twice', async () => {
    await configure();
    await send('/api/editions/file', 'POST', { profile: 'biotech', items: [finding()] });
    const again = await send('/api/editions/file', 'POST', { profile: 'biotech', items: [finding()] });
    expect(again.body.itemCount).toBe(1);
    expect(again.body.added).toBe(0);
    expect(again.body.alreadyHeld).toBe(1);
  });

  it('still demands a boundary when filing into a topic the reader invented', async () => {
    await configure();
    const bad = await send('/api/editions/file', 'POST', { profile: 'biotech', items: [finding({ boundary: '' })] });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toMatch(/boundary/i);
  });

  it('names the topics that exist when an agent files into one that does not', async () => {
    await configure();
    const bad = await send('/api/editions/file', 'POST', { profile: 'quantum', items: [finding()] });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toMatch(/biotech/);
  });

  it('files a daily topic into separate issues on separate days', async () => {
    await configure({ key: 'ai_daily', title: 'AI Daily', cadence: 'daily' });
    await send('/api/editions/file', 'POST', { profile: 'ai_daily', items: [finding()], now: '2026-09-09T10:00:00Z' });
    await send('/api/editions/file', 'POST', { profile: 'ai_daily', items: [finding({ url: 'https://example.com/two' })], now: '2026-09-10T10:00:00Z' });
    expect(Edition.rows).toHaveLength(2);
  });

  it('refuses a now that is not a date rather than 500ing the file', async () => {
    await configure();
    const bad = await send('/api/editions/file', 'POST', { profile: 'biotech', items: [finding()], now: 'yesterday' });
    expect(bad.status).toBe(400);
    expect(bad.body.field).toBe('now');
    expect(Edition.rows).toHaveLength(0);
  });

  it('lands in the running issue when two filings race the window', async () => {
    await configure();
    const first = await send('/api/editions/file', 'POST', { profile: 'biotech', items: [finding()] });
    expect(first.status).toBe(201);

    const originalFindOne = Edition.findOne;
    const originalCreate = Edition.create;
    let skipped = 1;
    Edition.findOne = (query) => {
      if (skipped > 0 && query.profile) {
        skipped -= 1;
        return { then: (resolve, reject) => Promise.resolve(null).then(resolve, reject), lean: async () => null };
      }
      return originalFindOne(query);
    };
    Edition.create = async () => {
      const error = new Error('E11000 duplicate key');
      error.code = 11000;
      throw error;
    };
    try {
      const raced = await send('/api/editions/file', 'POST', {
        profile: 'biotech',
        items: [finding({ title: 'A second readout', url: 'https://example.com/two' })]
      });
      expect(raced.status).toBe(200);
      expect(raced.body.itemCount).toBe(2);
      expect(raced.body.added).toBe(1);
      expect(Edition.rows).toHaveLength(1);
    } finally {
      Edition.findOne = originalFindOne;
      Edition.create = originalCreate;
    }
  });

  /* Two losers of the same create can fetch one snapshot, merge independently,
     and — if filing replaces `items` — the last write drops the other item
     while both receipts say added: 1. $push keeps both. */
  it('keeps every concurrent filing when two agents lose the same create race', async () => {
    await configure();
    const first = await send('/api/editions/file', 'POST', { profile: 'biotech', items: [finding()] });
    expect(first.status).toBe(201);

    const originalFindOne = Edition.findOne;
    const originalCreate = Edition.create;
    const snapshot = JSON.parse(JSON.stringify(Edition.rows[0]));
    Edition.findOne = (query) => {
      if (query.profile && !query._id) {
        const stale = Object.assign(JSON.parse(JSON.stringify(snapshot)), { save: async () => {} });
        return { then: (resolve, reject) => Promise.resolve(stale).then(resolve, reject), lean: async () => JSON.parse(JSON.stringify(snapshot)) };
      }
      return originalFindOne(query);
    };
    Edition.create = async () => {
      const error = new Error('E11000 duplicate key');
      error.code = 11000;
      throw error;
    };
    try {
      const [second, third] = await Promise.all([
        send('/api/editions/file', 'POST', {
          profile: 'biotech',
          items: [finding({ title: 'A second readout', url: 'https://example.com/two' })]
        }),
        send('/api/editions/file', 'POST', {
          profile: 'biotech',
          items: [finding({ title: 'A third readout', url: 'https://example.com/three' })]
        })
      ]);
      expect(second.status).toBe(200);
      expect(third.status).toBe(200);
      expect(second.body.added).toBe(1);
      expect(third.body.added).toBe(1);
      expect(Edition.rows).toHaveLength(1);
      expect(Edition.rows[0].items.map(row => row.url).sort()).toEqual([
        'https://example.com/one',
        'https://example.com/three',
        'https://example.com/two'
      ]);
      const listed = await send('/api/editions');
      expect(listed.body.editions[0].itemCount).toBe(3);
    } finally {
      Edition.findOne = originalFindOne;
      Edition.create = originalCreate;
    }
  });
});

/**
 * Who filed what. The masthead names whoever wrote last, which stops being the
 * whole truth the moment two agents keep the same paper.
 */
describe('a section keeps its own byline', () => {
  let server;
  let url;
  let Edition;
  let EditionProfile;
  let agent;
  let runtime;
  let tokenId;

  const listen3 = (app) => new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  beforeEach(async () => {
    Edition = makeStore();
    EditionProfile = makeStore();
    agent = 'Jarvis';
    runtime = undefined;
    tokenId = 'token-1';
    const app = express();
    app.use(express.json());
    app.use(buildEditionRouter({
      auth: (req, _res, next) => {
        req.user = { id: 'user-1' };
        req.agentToken = { id: tokenId, label: agent, runtime };
        next();
      },
      Edition,
      EditionProfile,
      Article: { findOneAndUpdate: async () => ({ _id: 'a1' }) }
    }));
    server = await listen3(app);
    url = `http://127.0.0.1:${server.address().port}`;
  });

  afterEach(() => server?.close());

  const send = async (path, method, body) => {
    const response = await fetch(`${url}${path}`, {
      method,
      headers: { 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    return { status: response.status, body: await response.json() };
  };

  const finding = (over = {}) => ({
    title: 'A paper', url: 'https://example.com/one', section: 'models_methods',
    finding: 'It reports a twelve point improvement.',
    boundary: 'One lab, n=40, no replication.',
    ...over
  });

  it('signs each item with the agent that filed it, not the one that filed last', async () => {
    await send('/api/editions/file', 'POST', { profile: 'this_week_in_ai', items: [finding()] });
    agent = 'Hermes';
    const second = await send('/api/editions/file', 'POST', {
      profile: 'this_week_in_ai',
      items: [finding({ url: 'https://example.com/two', section: 'evaluation_counterevidence' })]
    });
    expect(second.body.items.map(item => item.filedBy)).toEqual(['Jarvis', 'Hermes']);
    /* The masthead moves to whoever wrote last; the items do not. */
    expect(second.body.writtenBy).toBe('Hermes');
  });

  it('lets an agent come back with a better why for its own item, and only its own', async () => {
    const first = await send('/api/editions/file', 'POST', { profile: 'this_week_in_ai', items: [finding()] });
    expect(first.body.withoutWhy).toEqual(['A paper']);
    const why = 'It is the replication your Scaling notes page asked for in March.';
    const better = await send('/api/editions/file', 'POST', { profile: 'this_week_in_ai', items: [finding({ why })] });
    expect(better.body).toMatchObject({ added: 0, whysRewritten: 1, withoutWhy: [] });
    expect(better.body.items[0].why).toBe(why);
    agent = 'Hermes';
    tokenId = 'token-2';
    const other = await send('/api/editions/file', 'POST', { profile: 'this_week_in_ai', items: [finding({ why: 'Mine now.' })] });
    expect(other.body.whysRewritten).toBe(0);
    expect(other.body.items[0].why).toBe(why);
  });

  /* An agent's claim about its own name is not evidence. */
  it('takes the byline from the token, not from what the caller says it is', async () => {
    const filed = await send('/api/editions/file', 'POST', {
      profile: 'this_week_in_ai', writtenBy: 'Somebody Else', items: [finding()]
    });
    expect(filed.body.items[0].filedBy).toBe('Jarvis');
  });

  /* A rewrite is not a reassignment: the byline an earlier filing earned
     survives it, the way a save the reader made does. */
  it('keeps an earlier byline through a whole-issue rewrite', async () => {
    await send('/api/editions/file', 'POST', { profile: 'this_week_in_ai', items: [finding()] });
    agent = 'Hermes';
    const rewritten = await send('/api/editions', 'POST', {
      profile: 'this_week_in_ai',
      windowStart: Edition.rows[0].windowStart,
      windowEnd: Edition.rows[0].windowEnd,
      items: [finding(), finding({ url: 'https://example.com/three' })]
    });
    expect(rewritten.body.items.map(item => item.filedBy)).toEqual(['Jarvis', 'Hermes']);
  });

  /* The label is evidence; the runtime is what the paper names the agent by. */
  it('records the runtime the filing token connected from', async () => {
    agent = 'Codex Wiki account grounding audit';
    runtime = 'codex';
    const filed = await send('/api/editions/file', 'POST', { profile: 'this_week_in_ai', items: [finding()] });
    expect(Edition.rows[0].items[0].filedBy.runtime).toBe('codex');
    expect(filed.body.items[0]).toMatchObject({ filedBy: 'Codex Wiki account grounding audit', filedByRuntime: 'codex' });
    expect(filed.body.writtenByRuntime).toBe('codex');
  });

  /* A token made by hand in Connections has no runtime. Calling it "agent"
     would hide the name its label already gives. */
  it('leaves the runtime empty when the token has none', async () => {
    const filed = await send('/api/editions/file', 'POST', { profile: 'this_week_in_ai', items: [finding()] });
    expect(filed.body.items[0].filedByRuntime).toBe('');
    expect(filed.body.writtenByRuntime).toBe('');
  });

  it('signs a configured topic with the runtime too', async () => {
    runtime = 'Claude';
    const configured = await send('/api/edition-profiles', 'POST', {
      key: 'reading_desk', title: 'Reading Desk', sections: [{ key: 'ideas', label: 'Ideas' }]
    });
    expect(configured.body).toMatchObject({ configuredBy: 'Jarvis', configuredByRuntime: 'claude-code' });
  });
});

/* An empty section is one of two silences: an agent looked and nothing met
   its bar, or nobody said. A paper from before receipts is accused of neither. */
describe('an empty section says which silence it is', () => {
  let server;
  let url;
  let Edition;
  let token;

  beforeEach(async () => {
    Edition = makeStore();
    token = { id: 'token-1', label: 'Jarvis', runtime: 'openclaw' };
    const app = express();
    app.use(express.json());
    app.use(buildEditionRouter({
      auth: (req, _res, next) => {
        req.user = { id: 'user-1' };
        if (token) req.agentToken = token;
        next();
      },
      Edition,
      EditionProfile: makeStore(),
      Article: { findOneAndUpdate: async () => ({ _id: 'a1' }) }
    }));
    server = await listen(app);
    url = `http://127.0.0.1:${server.address().port}`;
  });

  afterEach(() => server?.close());

  const file = async (body) => {
    const response = await fetch(`${url}/api/editions/file`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ profile: 'this_week_in_ai', ...body })
    });
    return { status: response.status, body: await response.json() };
  };

  const finding = (over = {}) => item({ url: 'https://example.com/one', ...over });
  const stateOf = (edition, key) => edition.silences.find(silence => silence.key === key)?.state;

  it('files a check without an item, and signs it', async () => {
    const filed = await file({ checked: ['infrastructure_systems', { section: 'evaluation-counterevidence', note: 'Two evals, both vendor-run.' }] });
    expect(filed.status).toBe(201);
    expect(filed.body).toMatchObject({ added: 0, checksAdded: 2, items: [] });
    expect(Edition.rows[0].checks[1]).toMatchObject({
      section: 'evaluation_counterevidence',
      note: 'Two evals, both vendor-run.',
      by: { label: 'Jarvis', agentTokenId: 'token-1', runtime: 'openclaw' }
    });
    expect(stateOf(filed.body, 'infrastructure_systems')).toBe('checked');
    expect(filed.body.silences.find(silence => silence.key === 'infrastructure_systems').by)
      .toEqual([{ label: 'Jarvis', runtime: 'openclaw' }]);
    /* Unfilled stays what it always said: the sections without an item. */
    expect(filed.body.unfilled).toEqual(['Models & methods', 'Infrastructure & systems', 'Evaluation & counterevidence']);
  });

  it('still refuses a filing that says nothing', async () => {
    const filed = await file({ items: [], checked: [] });
    expect(filed.status).toBe(400);
    expect(filed.body.error).toMatch(/items .*checked .*followUps .*or a headline/);
  });

  it('refuses a section the paper does not have, and names the ones it does', async () => {
    const filed = await file({ checked: ['robotics'] });
    expect(filed.status).toBe(400);
    expect(filed.body.error).toMatch(/"robotics".*models_methods, infrastructure_systems, evaluation_counterevidence/);
    expect(Edition.rows).toHaveLength(0);
  });

  it('takes a check only from an agent', async () => {
    token = null;
    const filed = await file({ items: [finding()], checked: ['infrastructure_systems'] });
    expect(filed.status).toBe(400);
    expect(filed.body.error).toMatch(/agent token/);
  });

  it('ignores a check the same agent already left, and keeps another agent’s', async () => {
    await file({ checked: ['infrastructure_systems'] });
    const again = await file({ checked: ['infrastructure_systems'] });
    expect(again.body.checksAdded).toBe(0);
    token = { id: 'token-2', label: 'Codex', runtime: 'codex' };
    const other = await file({ checked: ['infrastructure_systems'] });
    expect(other.body.checksAdded).toBe(1);
    expect(Edition.rows[0].checks).toHaveLength(2);
    expect(other.body.silences.find(silence => silence.key === 'infrastructure_systems').by.map(by => by.label))
      .toEqual(['Jarvis', 'Codex']);
  });

  it('lets an item supersede a check, and keeps the check', async () => {
    await file({ checked: ['models_methods'] });
    const filled = await file({ items: [finding()] });
    expect(filled.body.silences.map(silence => silence.key)).not.toContain('models_methods');
    expect(Edition.rows[0].checks).toHaveLength(1);
  });

  it('calls a silence unreported only on issues opened after receipts began, and past their grace', async () => {
    await file({ now: '2025-02-26', items: [finding()] });
    await file({ now: '2025-03-05', checked: ['infrastructure_systems'], items: [finding()] });
    const after = await file({ now: '2025-03-12', items: [finding()] });
    const before = await (await fetch(`${url}/api/editions/${Edition.rows[0]._id}`)).json();
    const opened = await (await fetch(`${url}/api/editions/${Edition.rows[1]._id}`)).json();

    expect(stateOf(before, 'infrastructure_systems')).toBe('unknown');
    expect(stateOf(opened, 'infrastructure_systems')).toBe('checked');
    expect(stateOf(opened, 'evaluation_counterevidence')).toBe('unreported');
    expect(stateOf(after.body, 'infrastructure_systems')).toBe('unreported');
  });

  it('does not call this week unreported while agents can still file', async () => {
    await file({ now: '2025-03-05', checked: ['infrastructure_systems'], items: [finding()] });
    const running = await file({ items: [finding()] });
    expect(stateOf(running.body, 'evaluation_counterevidence')).toBe('unknown');
  });

  it('keeps every receipt through a whole-issue rewrite, and adds the new one', async () => {
    await file({ checked: ['infrastructure_systems'], items: [finding()] });
    token = { id: 'token-2', label: 'Codex', runtime: 'codex' };
    const response = await fetch(`${url}/api/editions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        profile: 'this_week_in_ai',
        windowStart: Edition.rows[0].windowStart,
        windowEnd: Edition.rows[0].windowEnd,
        items: [finding(), finding({ url: 'https://example.com/two' })],
        checked: ['infrastructure_systems', 'evaluation_counterevidence']
      })
    });
    const rewritten = await response.json();
    expect(Edition.rows[0].checks.map(check => `${check.section}:${check.by.label}`)).toEqual([
      'infrastructure_systems:Jarvis',
      'infrastructure_systems:Codex',
      'evaluation_counterevidence:Codex'
    ]);
    expect(stateOf(rewritten, 'evaluation_counterevidence')).toBe('checked');
  });

  /* A rewrite reads the issue, then writes it. A receipt another agent files
     in between must survive: receipts are pushed, never replaced. */
  it('keeps a receipt that lands while a rewrite is in flight', async () => {
    await file({ items: [finding()] });
    const write = Edition.findOneAndUpdate;
    Edition.findOneAndUpdate = async (query, patch, options) => {
      if (!patch.$push && !patch.$set) {
        Edition.rows[0].checks = [{ section: 'infrastructure_systems', by: { label: 'Hermes', agentTokenId: 'token-9' } }];
      }
      return write(query, patch, options);
    };
    const response = await fetch(`${url}/api/editions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        profile: 'this_week_in_ai',
        windowStart: Edition.rows[0].windowStart,
        windowEnd: Edition.rows[0].windowEnd,
        items: [finding(), finding({ url: 'https://example.com/two' })],
        checked: ['evaluation_counterevidence']
      })
    });
    expect(response.status).toBe(200);
    expect(Edition.rows[0].checks.map(check => check.by.label)).toEqual(['Hermes', 'Jarvis']);
  });
});

/* Two agents on one source is the paper's most editorial moment: the second
   reading sits beside the first instead of being dropped as a duplicate. */
describe('a second reading of a held source', () => {
  let server;
  let url;
  let Edition;
  let token;

  beforeEach(async () => {
    Edition = makeStore();
    token = { id: 'token-1', label: 'Jarvis', runtime: 'openclaw' };
    const app = express();
    app.use(express.json());
    app.use(buildEditionRouter({
      auth: (req, _res, next) => {
        req.user = { id: 'user-1' };
        if (token) req.agentToken = token;
        next();
      },
      Edition,
      EditionProfile: makeStore(),
      Article: { findOneAndUpdate: async () => ({ _id: 'a1' }) }
    }));
    server = await listen(app);
    url = `http://127.0.0.1:${server.address().port}`;
  });

  afterEach(() => server?.close());

  const post = async (path, body) => {
    const response = await fetch(`${url}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ profile: 'this_week_in_ai', ...body })
    });
    return { status: response.status, body: await response.json() };
  };
  const file = body => post('/api/editions/file', body);
  const as = (id, label, runtime) => { token = { id, label, runtime }; };
  const source = (over = {}) => item({ url: 'https://example.com/paper#methods', ...over });

  it('keeps a second agent’s reading beside the first', async () => {
    await file({ items: [source()] });
    as('token-2', 'Codex', 'codex');
    const second = await file({
      items: [source({ finding: 'The gain is within run-to-run noise.', boundary: 'Three seeds only.' })]
    });
    expect(second.body).toMatchObject({ added: 0, readingsAdded: 1, alreadyHeld: 0 });
    expect(second.body.items).toHaveLength(1);
    expect(second.body.items[0].filedBy).toBe('Jarvis');
    expect(second.body.items[0].readings).toEqual([{
      filedBy: 'Codex',
      filedByRuntime: 'codex',
      filedAt: expect.any(String),
      finding: 'The gain is within run-to-run noise.',
      boundary: 'Three seeds only.',
      note: ''
    }]);
    /* A reading is not an arrival and not an item. */
    expect(second.body.itemCount).toBe(1);
    /* The stand's row names the second hand too, so a filter can offer it,
       and when it filed, so the row can say when the issue was updated. */
    const listed = await fetch(`${url}/api/editions`).then(response => response.json());
    expect(listed.editions[0].filings[0].readings).toEqual([{ filedBy: 'Codex', filedByRuntime: 'codex', filedAt: expect.any(String) }]);
  });

  it('drops the same agent filing the same link again', async () => {
    await file({ items: [source()] });
    const again = await file({ items: [source({ finding: 'Said differently.' })] });
    expect(again.body).toMatchObject({ added: 0, readingsAdded: 0, alreadyHeld: 1 });
    expect(Edition.rows[0].items[0].readings).toBeUndefined();
  });

  it('drops a filing it cannot tell apart from the first', async () => {
    as('', 'Hand-made', '');
    await file({ items: [source()] });
    as('token-2', 'Codex', 'codex');
    expect((await file({ items: [source()] })).body.readingsAdded).toBe(0);
  });

  it('still demands a boundary of a reading', async () => {
    await file({ items: [source()] });
    as('token-2', 'Codex', 'codex');
    const refused = await file({ items: [source({ boundary: '' })] });
    expect(refused.status).toBe(400);
    expect(Edition.rows[0].items[0].readings).toBeUndefined();
  });

  it('keeps at most three readings, one per agent', async () => {
    await file({ items: [source()] });
    for (const id of ['token-2', 'token-3', 'token-4', 'token-5']) {
      as(id, id, 'agent');
      await file({ items: [source()] });
    }
    as('token-3', 'token-3', 'agent');
    await file({ items: [source()] });
    expect(Edition.rows[0].items[0].readings.map(reading => reading.filedBy.agentTokenId))
      .toEqual(['token-2', 'token-3', 'token-4']);
  });

  it('pushes one reading when the same agent files twice at once', async () => {
    await file({ items: [source()] });
    as('token-2', 'Codex', 'codex');
    const both = await Promise.all([file({ items: [source()] }), file({ items: [source()] })]);
    expect(both.map(result => result.body.readingsAdded).sort()).toEqual([0, 1]);
    expect(Edition.rows[0].items[0].readings).toHaveLength(1);
  });

  it('answers with the reading a racing filing landed', async () => {
    await file({ items: [source()] });
    as('token-2', 'Codex', 'codex');
    const write = Edition.findOneAndUpdate;
    Edition.findOneAndUpdate = async (query, patch, options) => {
      if (!patch.$push?.['items.$.readings']) return write(query, patch, options);
      /* The other request's push wins first; this one then misses. */
      Edition.rows[0].items[0].readings = [{ ...patch.$push['items.$.readings'].$each[0] }];
      return null;
    };
    const lost = await file({ items: [source()] });
    expect(lost.body).toMatchObject({ readingsAdded: 0, alreadyHeld: 1 });
    expect(lost.body.items[0].readings.map(reading => reading.filedBy)).toEqual(['Codex']);
  });

  it('keeps readings through a whole-issue rewrite', async () => {
    await file({ items: [source()] });
    as('token-2', 'Codex', 'codex');
    await file({ items: [source()] });
    const rewritten = await post('/api/editions', {
      windowStart: Edition.rows[0].windowStart,
      windowEnd: Edition.rows[0].windowEnd,
      items: [source(), source({ url: 'https://example.com/two' })]
    });
    expect(rewritten.status).toBe(200);
    expect(rewritten.body.items[0].readings.map(reading => reading.filedBy)).toEqual(['Codex']);
    expect(rewritten.body.items[1].readings).toEqual([]);
  });
});

describe('the edition document', () => {
  const mongoose = require('mongoose');
  const { Edition } = require('../../models');

  it('keeps a byline when the token id is not an ObjectId', () => {
    const doc = new Edition({
      userId: new mongoose.Types.ObjectId(),
      profile: 'this_week_in_ai',
      title: 'This Week in AI',
      windowStart: new Date('2026-09-06'),
      windowEnd: new Date('2026-09-12'),
      writtenBy: { label: 'OpenClaw · Jarvis', agentTokenId: 'token-1' },
      items: [{
        itemId: 'item-1',
        title: 'A paper',
        url: 'https://example.com/a',
        finding: 'It reports a twelve point improvement.',
        boundary: 'One lab.',
        filedBy: { label: 'OpenClaw · Jarvis', agentTokenId: 'token-1' }
      }]
    });
    expect(doc.validateSync()).toBeUndefined();
  });
});
