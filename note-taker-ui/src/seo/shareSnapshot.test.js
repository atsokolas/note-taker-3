const fs = require('fs');
const path = require('path');
const homeCopy = require('./homeCopy.json');
const deskContent = require('../pages/deskContent.json');
const {
  injectSnapshot,
  renderDeskSnapshot,
  renderEditionSnapshot,
  renderMuseumSnapshot,
  renderWikiCollectionEntrySnapshot,
  renderWikiCollectionSnapshot,
  renderWikiPageSnapshot,
  routeFor
} = require('./shareSnapshot');

const shell = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'index.html'), 'utf8');

const page = {
  title: 'Margin of safety',
  plainText: 'Buy below intrinsic value so errors in the estimate do not lose money.',
  createdAt: '2026-09-01T00:00:00.000Z',
  updatedAt: '2026-10-01T00:00:00.000Z',
  body: {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'The idea' }] },
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Buy below ', marks: [{ type: 'claim', attrs: { citationIndexes: [1] } }] },
          { type: 'text', text: 'intrinsic value', marks: [{ type: 'bold' }, { type: 'claim', attrs: { citationIndexes: [1] } }] },
          { type: 'text', text: ' <so> errors do not lose money.' }
        ]
      }
    ]
  },
  sourceRefs: [{ title: 'The Intelligent Investor', url: 'https://example.com/ii', snippet: 'margin of safety' }]
};

describe('public share snapshots', () => {
  it('renders a wiki page with its citations once per claim and its sources', () => {
    const snapshot = renderWikiPageSnapshot(page, '/share/wiki/margin-of-safety');

    expect(snapshot.title).toBe('Margin of safety | Noeis');
    expect(snapshot.canonical).toBe('https://www.noeis.io/share/wiki/margin-of-safety');
    expect(snapshot.html).toContain('<h2>The idea</h2>');
    expect(snapshot.html).toContain('Buy below <strong>intrinsic value</strong><sup><a href="#source-1">[1]</a></sup>');
    expect(snapshot.html.match(/\[1\]/g)).toHaveLength(1);
    expect(snapshot.html).toContain('&lt;so&gt;');
    expect(snapshot.html).toContain('<li id="source-1"><a href="https://example.com/ii"');
    expect(snapshot.schema.citation).toEqual([{ '@type': 'CreativeWork', name: 'The Intelligent Investor', url: 'https://example.com/ii' }]);
  });

  it('swaps the homepage head and fallback for the page in the real shell', () => {
    const html = injectSnapshot(shell, renderWikiPageSnapshot(page, '/share/wiki/margin-of-safety'));

    expect(html).toContain('<title>Margin of safety | Noeis</title>');
    expect(html).toContain('<link rel="canonical" href="https://www.noeis.io/share/wiki/margin-of-safety"');
    expect(html).toContain('content="Buy below intrinsic value so errors in the estimate do not lose money."');
    expect(html).toContain('"@type":"Article"');
    expect(html).not.toContain(homeCopy.headline);
    expect(html).toMatch(/<div id="root">\s*<main class="seo-page">[\s\S]*<h1>Margin of safety<\/h1>[\s\S]*<\/main><\/div>/);
    expect(html.match(/<div id="root">/g)).toHaveLength(1);
  });

  it('renders a collection with every page', () => {
    const snapshot = renderWikiCollectionSnapshot(
      { name: 'Value Investing', description: 'Moats and margins.', pages: [{ ...page, body: { type: 'doc', content: [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Margin of safety' }] }, ...page.body.content] } }] },
      '/share/wiki/collection/value-investing'
    );

    expect(snapshot.html).toContain('<h1>Value Investing</h1>');
    expect(snapshot.html.match(/>Margin of safety<\/(a|h2)>/g)).toHaveLength(1);
    expect(snapshot.schema['@type']).toBe('CollectionPage');
  });

  it('renders an edition with each finding and what limits it', () => {
    const snapshot = renderEditionSnapshot({
      title: 'This Week in AI',
      issueLabel: 'Issue',
      number: 4,
      windowStart: '2026-10-01',
      windowEnd: '2026-10-07',
      standfirst: 'Agents got cheaper to run.',
      writtenBy: 'Claude',
      items: [{ title: 'A paper', url: 'https://example.com/p', finding: 'Costs fell.', boundary: 'One benchmark.' }]
    }, '/share/editions/twia-4');

    expect(snapshot.title).toBe('This Week in AI, Issue 4 | Noeis');
    expect(snapshot.html).toContain('Costs fell.');
    expect(snapshot.html).toContain('One benchmark.');
    expect(snapshot.html).toContain('Filed by Claude');
    // Unlisted, as the app says once it loads.
    expect(injectSnapshot(shell, snapshot)).toContain('<meta name="robots" content="noindex,nofollow"');
  });

  /* The page prints the agent's name, never the label typed for its token. */
  it('names the agent by its runtime, not its token label', () => {
    const named = renderEditionSnapshot({ title: 'This Week in AI', writtenBy: 'My laptop', writtenByRuntime: 'codex', items: [] }, '/share/editions/x');
    expect(named.html).toContain('Filed by Codex');
    expect(named.html).not.toContain('My laptop');
    const legacy = renderEditionSnapshot({ title: 'This Week in AI', writtenBy: 'Codex Wiki account grounding audit', items: [] }, '/share/editions/x');
    expect(legacy.html).toContain('Filed by Codex<');
  });

  /* A crawler reads the second hand too, named the same way. */
  it('prints a second reading under its agent’s name', () => {
    const page = renderEditionSnapshot({
      title: 'This Week in AI',
      items: [{
        title: 'A paper', url: 'https://example.com/p', finding: 'Costs fell.', boundary: 'One benchmark.',
        filedBy: 'OpenClaw', filedByRuntime: 'openclaw',
        readings: [{ filedBy: 'My laptop', filedByRuntime: 'codex', finding: 'Within noise.', boundary: 'Three seeds.' }]
      }]
    }, '/share/editions/x');
    expect(page.html).toContain('OpenClaw’s reading');
    expect(page.html).toContain('Codex’s reading');
    expect(page.html).toContain('Within noise.');
    expect(page.html).toContain('Three seeds.');
    expect(page.html).not.toContain('My laptop');
  });

  it('gives every page of a collection its own address and its own sources', () => {
    const pages = [
      { ...page, _id: 'starter:value-investing:margin-of-safety' },
      { ...page, _id: 'starter:value-investing:moats', title: 'Moats', sourceRefs: [{ title: 'Berkshire letter', url: 'https://example.com/b' }] }
    ];
    const snapshot = renderWikiCollectionSnapshot({ name: 'Value Investing', pages }, '/share/wiki/collection/value-investing');

    expect(snapshot.html).toContain('<h2><a href="/share/wiki/collection/value-investing/starter%3Avalue-investing%3Amoats">Moats</a></h2>');
    expect(snapshot.html).toContain('<a href="#p2-source-1">[1]</a>');
    expect(snapshot.html).toContain('<li id="p2-source-1"><a href="https://example.com/b"');
    expect(snapshot.html).not.toContain('href="#source-');
    expect(snapshot.schema.hasPart[1].url).toBe('https://www.noeis.io/share/wiki/collection/value-investing/starter%3Avalue-investing%3Amoats');

    const entry = renderWikiCollectionEntrySnapshot({ name: 'Value Investing', pages }, '/share/wiki/collection/value-investing/starter%3Avalue-investing%3Amoats', 'starter:value-investing:moats');
    expect(entry.title).toBe('Moats · Value Investing | Noeis');
    expect(renderWikiPageSnapshot({ title: 'Inversion', plainText: 'Inversion Invert, always invert.' }, '/x').description).toBe('Invert, always invert.');
    expect(entry.canonical).toBe('https://www.noeis.io/share/wiki/collection/value-investing/starter%3Avalue-investing%3Amoats');
    expect(entry.html).toContain('From <a href="/share/wiki/collection/value-investing">Value Investing</a>');
    expect(entry.html).toContain('<li id="source-1"><a href="https://example.com/b"');
    expect(renderWikiCollectionEntrySnapshot({ name: 'Value Investing', pages }, '/x/y', 'nowhere')).toBeNull();
  });

  it('prints the desk pages written into the app', () => {
    const changelog = renderDeskSnapshot('changelog', '/changelog');
    expect(changelog.canonical).toBe('https://www.noeis.io/changelog');
    expect(changelog.html).toContain(`<h1>${deskContent.changelog.title}</h1>`);
    expect(changelog.html).toContain('<a href="/manifesto">manifesto</a>');
    expect(changelog.schema.dateModified).toBe(deskContent.changelog.issues[0].on);
    expect(renderDeskSnapshot('manifesto', '/manifesto').html).toContain(deskContent.manifesto.title);
  });

  it('hangs a museum wall, and each piece at its own address', () => {
    const museum = {
      name: 'Athan',
      handle: 'athan',
      intro: 'What made me.',
      pieces: [
        { accession: '2026.1', title: 'Poor Charlie’s Almanack', author: 'Charles T. Munger', passage: 'Invert, always invert.', why: 'It taught me to look backwards.', url: '/share/wiki/inversion' },
        { accession: '2026.2', title: 'Middlemarch', why: 'Patience <and> scale.', url: 'javascript:alert(1)' }
      ]
    };
    const wall = renderMuseumSnapshot(museum, '/museum/athan', 'athan');
    expect(wall.title).toBe('Athan’s wall · Noeis');
    expect(wall.html).toContain('<h1>Athan’s wall</h1>');
    expect(wall.html).toContain('<a href="/museum/athan/2026.1">Poor Charlie’s Almanack</a>');
    expect(wall.html).toContain('<a href="/share/wiki/inversion">Read it</a>');
    expect(wall.html).toContain('Patience &lt;and&gt; scale.');
    expect(wall.html).not.toContain('javascript:');

    const piece = renderMuseumSnapshot(museum, '/museum/athan/2026.1', 'athan', '2026.1');
    expect(piece.canonical).toBe('https://www.noeis.io/museum/athan/2026.1');
    expect(piece.description).toBe('It taught me to look backwards.');
    expect(piece.html).toContain('<h1><a href="/museum/athan/2026.1">Poor Charlie’s Almanack</a></h1>');
    expect(piece.html).not.toContain('Middlemarch');
    expect(renderMuseumSnapshot(museum, '/museum/athan/1999.9', 'athan', '1999.9')).toBeNull();
  });

  it('routes each public address to its API, with its parts decoded', () => {
    const api = (pathname) => {
      const found = routeFor(pathname);
      return found ? (found.route.api ? found.route.api(...found.params) : 'in the app') : null;
    };
    expect(api('/share/wiki/collection/value-investing')).toBe('/api/public/wiki/collections/value-investing');
    expect(routeFor('/share/wiki/collection/value-investing/starter%3Avalue-investing%3Amoats').params).toEqual(['value-investing', 'starter:value-investing:moats']);
    expect(api('/share/wiki/margin-of-safety')).toBe('/api/public/wiki/pages/margin-of-safety');
    expect(api('/share/editions/twia-4')).toBe('/api/public/editions/twia-4');
    expect(api('/museum/Athan')).toBe('/api/public/museums/athan');
    expect(routeFor('/museum/athan/2026.1').params).toEqual(['athan', '2026.1']);
    expect(api('/manifesto')).toBe('in the app');
    expect(api('/museum')).toBeNull();
    expect(api('/share/wiki/margin-of-safety/comparison')).toBeNull();
  });

  /* The matcher is spelled out for the build; it must still reach every route. */
  it('sends every public address through the middleware', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', '..', 'middleware.js'), 'utf8');
    Object.keys(deskContent).forEach((page) => expect(source).toContain(`'/${page}'`));
    expect(source).toContain(`'/museum/:handle/:path*'`);
  });
});
