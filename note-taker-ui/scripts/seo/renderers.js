const { escapeHtml, renderPublicPage, renderLandingBody, renderGuidesBody, renderGuideBody } = require('../../src/seo/publicLayout');
const examples = require('../../src/seo/publicExamples.json');
const deskContent = require('../../src/pages/deskContent.json');
const HOME = require('../../src/seo/homeCopy.json');

const DESK_PAGES = Object.keys(deskContent);
// The newest dated issue on a desk page; undated pages carry no date at all.
const deskDate = (page) => (deskContent[page].issues || []).map((issue) => issue.on).sort().at(-1);

const buildUrl = (host, path = '/') => {
  const pathname = String(path || '/').startsWith('/') ? path : `/${path}`;
  return new URL(pathname, `${host}/`).toString();
};

const getPrerenderRoutes = (content) => [
  { route: '/', file: '/index.html' },
  { route: '/guides', file: '/guides/index.html' },
  { route: '/examples', file: '/examples/index.html' },
  ...content.guides.map((guide) => ({
    route: `/${guide.slug}`,
    file: `/${guide.slug}/index.html`
  }))
];

const renderStarterPackCards = () => examples.map((pack) => `
      <a class="subcard guide-card" href="${escapeHtml(pack.href)}">
        <h2>${escapeHtml(pack.title)}</h2>
        <p>${escapeHtml(pack.description)}</p>
      </a>`).join('').trimStart();

const renderHomeSchema = (content) => ({
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': 'Organization', name: content.site.name, url: content.site.host, logo: buildUrl(content.site.host, '/logo512.png') },
    { '@type': 'WebSite', name: content.site.name, url: content.site.host },
    {
      '@type': 'SoftwareApplication',
      name: content.site.name,
      applicationCategory: 'ProductivityApplication',
      operatingSystem: 'Web',
      url: content.site.host,
      image: buildUrl(content.site.host, '/og-image.png'),
      description: content.home.description,
      featureList: content.home.statements.map((statement) => `${statement.title} ${statement.copy}`)
    }
  ]
});

const patchHomeHead = (html, content) => {
  const title = escapeHtml(content.home.title || '');
  const description = escapeHtml(content.home.description || content.home.lede || '');
  return [
    [/<title>[^<]*<\/title>/, `<title>${title}</title>`],
    [/(<meta\s+name="description"\s+content=")[^"]*(")/, `$1${description}$2`],
    [/(<meta\s+property="og:title"\s+content=")[^"]*(")/, `$1${title}$2`],
    [/(<meta\s+property="og:description"\s+content=")[^"]*(")/, `$1${description}$2`],
    [/(<meta\s+name="twitter:title"\s+content=")[^"]*(")/, `$1${title}$2`],
    [/(<meta\s+name="twitter:description"\s+content=")[^"]*(")/, `$1${description}$2`],
    [/<script type="application\/ld\+json">[\s\S]*?<\/script>/, `<script type="application/ld+json">${JSON.stringify(renderHomeSchema(content))}</script>`]
  ].reduce((next, [pattern, value]) => next.replace(pattern, value), html);
};

const buildArticleSchema = (content, guide, canonical) => ({
  '@context': 'https://schema.org',
  '@type': 'Article',
  headline: guide.heroTitle,
  description: guide.heroDescription,
  mainEntityOfPage: canonical,
  datePublished: content.site.firstPublished,
  dateModified: content.site.lastUpdated,
  author: {
    '@type': 'Person',
    name: content.site.authorName
  },
  publisher: {
    '@type': 'Organization',
    name: content.site.name,
    url: content.site.host
  }
});
const buildSoftwareApplicationSchema = (content) => ({
  '@context': 'https://schema.org',
  '@type': 'SoftwareApplication',
  name: content.site.name,
  applicationCategory: 'ProductivityApplication',
  operatingSystem: 'Web',
  url: content.site.host,
  description: HOME.description,
  publisher: {
    '@type': 'Organization',
    name: content.site.name,
    url: content.site.host
  }
});
const renderHomeFallback = (content) => renderPublicPage(
  { entry: 'home', pageType: 'home' },
  renderLandingBody(content.home)
);

const renderGuideHubPage = (content) => {
  const copy = content.hubs.guides;
  const canonical = buildUrl(content.site.host, '/guides');
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(copy.title)}</title>
    <meta name="description" content="${escapeHtml(copy.description)}" />
    <meta name="robots" content="index,follow" />
    <link rel="canonical" href="${canonical}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="${escapeHtml(content.site.name)}" />
    <meta property="og:title" content="${escapeHtml(copy.title)}" />
    <meta property="og:description" content="${escapeHtml(copy.description)}" />
    <meta property="og:url" content="${canonical}" />
    <meta property="og:image" content="${buildUrl(content.site.host, '/og-image.png')}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:image" content="${buildUrl(content.site.host, '/og-image.png')}" />
    <link rel="stylesheet" href="/public-site/styles.css" />
  </head>
  <body class="public-document">
    ${renderPublicPage({ section: '/guides', entry: 'guides', pageType: 'guide' }, renderGuidesBody(content))}
  </body>
</html>`;
};

const renderExamplesPage = (content) => {
  const copy = content.hubs.examples;
  const canonical = buildUrl(content.site.host, '/examples');
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(copy.title)}</title>
    <meta name="description" content="${escapeHtml(copy.description)}" />
    <meta name="robots" content="index,follow" />
    <link rel="canonical" href="${canonical}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="${escapeHtml(content.site.name)}" />
    <meta property="og:title" content="${escapeHtml(copy.title)}" />
    <meta property="og:description" content="${escapeHtml(copy.description)}" />
    <meta property="og:url" content="${canonical}" />
    <meta property="og:image" content="${buildUrl(content.site.host, '/og-image.png')}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:image" content="${buildUrl(content.site.host, '/og-image.png')}" />
    <link rel="stylesheet" href="/guides/styles.css" />
    <script type="application/ld+json">${JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: copy.headline,
      url: canonical,
      description: copy.description,
      publisher: {
        '@type': 'Organization',
        name: content.site.name,
        url: content.site.host
      },
      hasPart: examples.map((example) => ({
        '@type': 'CreativeWork',
        name: example.title,
        url: buildUrl(content.site.host, example.href),
        description: example.description
      }))
    })}</script>
  </head>
  <body>
    <main class="seo-page">
      <article class="seo-shell">
        <header class="seo-hero">
          <p class="eyebrow">Examples</p>
          <h1>${escapeHtml(copy.headline)}</h1>
          <p class="lede">${escapeHtml(copy.lede)}</p>
          <div class="grid">
${renderStarterPackCards()}
          </div>
        </header>
        <section class="card">
          <h2>Start your own</h2>
          <div class="cta-row">
            <a class="button primary" href="/register?via=marketing&amp;entry=examples&amp;cta=examples&amp;page_type=examples">Build your own research wiki</a>
            <a class="button secondary" href="/from-saved-article-to-draft-in-noeis">See the draft workflow</a>
          </div>
        </section>
      </article>
    </main>
  </body>
</html>`;
};

const renderGuidePage = (content, slug) => {
  const guide = content.guides.find((entry) => entry.slug === slug);
  if (!guide) {
    throw new Error(`Unknown guide slug: ${slug}`);
  }

  const canonical = buildUrl(content.site.host, `/${guide.slug}`);
  const schemaNodes = [
    buildArticleSchema(content, guide, canonical),
    buildSoftwareApplicationSchema(content)
  ];
  if (Array.isArray(guide.faq) && guide.faq.length > 0) {
    schemaNodes.push({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: guide.faq.map((entry) => ({
        '@type': 'Question',
        name: entry.question,
        acceptedAnswer: {
          '@type': 'Answer',
          text: entry.answer
        }
      }))
    });
  }
  const schemaMarkup = `<script type="application/ld+json">${JSON.stringify(schemaNodes)}</script>`;

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(guide.pageTitle)}</title>
    <meta
      name="description"
      content="${escapeHtml(guide.heroDescription)}"
    />
    <meta name="robots" content="index,follow" />
    <link rel="canonical" href="${canonical}" />
    <meta property="og:type" content="article" />
    <meta property="og:site_name" content="${escapeHtml(content.site.name)}" />
    <meta property="og:title" content="${escapeHtml(guide.pageTitle)}" />
    <meta
      property="og:description"
      content="${escapeHtml(guide.heroDescription)}"
    />
    <meta property="og:url" content="${canonical}" />
    <meta property="og:image" content="${buildUrl(content.site.host, '/og-image.png')}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:image" content="${buildUrl(content.site.host, '/og-image.png')}" />
    <meta name="twitter:title" content="${escapeHtml(guide.pageTitle)}" />
    <meta
      name="twitter:description"
      content="${escapeHtml(guide.heroDescription)}"
    />
    <link rel="stylesheet" href="/public-site/styles.css" />
    ${schemaMarkup}
  </head>
  <body class="public-document">
    ${renderPublicPage({ section: '/guides', entry: guide.slug, pageType: 'guide' }, renderGuideBody(content, guide))}
  </body>
</html>`;
};

/* lastmod only where the date is known: a wrong one teaches search engines to
   ignore the field. Wikis and museums change on their own, so they go without. */
const renderSitemap = (content) => {
  const guideDate = content.site.lastUpdated;
  const urls = [
    ['/'],
    ['/guides', guideDate],
    ['/examples'],
    ...content.guides.map((guide) => [`/${guide.slug}`, guideDate]),
    ...DESK_PAGES.map((page) => [`/${page}`, deskDate(page)]),
    ...examples.map((pack) => [pack.href])
  ];

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(([path, lastmod]) => `  <url>
    <loc>${buildUrl(content.site.host, path)}</loc>${lastmod ? `
    <lastmod>${escapeHtml(lastmod)}</lastmod>` : ''}
  </url>`).join('\n')}
</urlset>`;
};

const renderPrerenderManifest = (content) => JSON.stringify({
  routes: getPrerenderRoutes(content),
  spaFallback: '/index.html'
}, null, 2);

const renderStaticRedirects = (content) => {
  const routeLines = getPrerenderRoutes(content)
    .filter((entry) => entry.route !== '/')
    .map((entry) => `${entry.route} ${entry.file} 200`);
  return `${routeLines.join('\n')}\n/* /index.html 200\n`;
};

/* No script runs but the app's own files: no inline script, no handler
   attribute, no javascript: link, whatever a saved page smuggles in.
   Pictures, styles and connections stay open, because reading is the web. */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
  'img-src * data: blob:',
  'media-src * data: blob:',
  "style-src 'self' 'unsafe-inline' https:",
  "font-src 'self' data: https:",
  "connect-src 'self' https: wss:",
  'frame-src https:',
  "worker-src 'self' blob:"
].join('; ');

/* One address any agent app can paste: www.noeis.io/mcp. The MCP endpoint and
   its sign-in live on the API; these pass them through. Any other
   /.well-known path answers 404 instead of the app, so an agent probing
   for a file we do not have is told so rather than handed HTML. */
const API_ORIGIN = 'https://note-taker-3-unrg.onrender.com';
const AGENT_REWRITES = [
  { source: '/mcp', destination: `${API_ORIGIN}/mcp` },
  { source: '/oauth/:path*', destination: `${API_ORIGIN}/oauth/:path*` },
  ...['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp', '/.well-known/oauth-authorization-server']
    .map(path => ({ source: path, destination: `${API_ORIGIN}${path}` })),
  { source: '/.well-known/:path*', destination: '/.well-known/not-here' }
];

/* Every address the app answers that is not a public page (the rooms, sign-in,
   typos) serves the homepage's HTML. Search engines are told not to index
   those, nor a lent book, nor any copy of the site on a host other than noeis.io.
   Files (anything with a dot) and the public pages stay open. */
const publicPaths = (content) => [
  'guides', 'examples', 'proof', 'privacy', 'terms', 'support',
  ...DESK_PAGES,
  ...content.guides.map((guide) => guide.slug)
];

const NOINDEX = { key: 'X-Robots-Tag', value: 'noindex' };

const robotsHeaders = (content) => [
  {
    source: `/((?!(?:${publicPaths(content).join('|')})(?:/|$)|share/|museum/.|.*\\.).+)`,
    headers: [NOINDEX]
  },
  { source: '/share/books/:path*', headers: [NOINDEX] },
  {
    source: '/(.*)',
    missing: [{ type: 'host', value: '(?:www\\.)?noeis\\.io' }],
    headers: [NOINDEX]
  }
];

const renderVercelConfig = (content) => JSON.stringify({
  // Agent branches are tested on GitHub; previews there spend the daily build limit.
  git: { deploymentEnabled: { 'claude/**': false } },
  cleanUrls: true,
  headers: [{
    source: '/(.*)',
    headers: [
      { key: 'Content-Security-Policy', value: CONTENT_SECURITY_POLICY },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' }
    ]
  }, ...robotsHeaders(content)],
  redirects: [{
    source: '/wiki/list',
    destination: '/wiki/workspace?view=list',
    permanent: false
  }],
  rewrites: [
    ...getPrerenderRoutes(content)
      .filter((entry) => entry.route !== '/')
      .map((entry) => ({
        source: entry.route,
        destination: entry.file
      })),
    ...AGENT_REWRITES,
    {
      source: '/(.*)',
      destination: '/'
    }
  ]
}, null, 2);

const renderLlmsTxt = (content) => {
  const link = (href, label, note) => `- [${label}](${buildUrl(content.site.host, href)})${note ? `: ${note}` : ''}`;
  return `# ${content.site.name}

> ${content.home.description}

${content.home.statements.map((statement) => `- **${statement.title}** ${statement.copy}`).join('\n')}

## For agents

Noeis is one workspace a person shares with all of their agents. Claude, ChatGPT, Codex, Cursor, Muse, OpenClaw and the rest read the same library, save what they read for the person, write notes and pages beside theirs, and take work the person hands them. What an agent writes stays in pencil, with its name, until the person inks it.

Connect: add the MCP server \`https://www.noeis.io/mcp\` in any app that takes a connector by address (the person approves in Noeis), or run \`npx @noeis/noeis-cli connect claude-code\` on their computer.

${link('/skill.md', 'Connect an agent', 'the remote address, the CLI for local agents, scopes, and how to work in a reader\'s library')}
${link('/shared-workspace-for-ai-agents', 'A shared workspace for you and your agents', 'what agents can do in Noeis, what stays with the person, and how pencil and ink work')}
${link('/.well-known/noeis-agent.json', 'Agent discovery manifest', 'transports, scopes, verification and capabilities')}
${link('/skill.md#keep-a-paper-for-your-reader', 'Keep a paper for your reader', 'file dated findings into an edition; every item states its source and what limits it')}
${link('/library-as-files.md', 'A library as files', 'the folder layout `noeis sync` keeps: notes, reading and wiki as Markdown any agent can open, and how pencil is marked')}

## Example wikis

${examples.map((pack) => link(pack.href, pack.title, pack.description)).join('\n')}

## Guides

${content.guides.map((guide) => link(`/${guide.slug}`, guide.title, guide.description)).join('\n')}
`;
};

const renderBingSiteAuthXml = (token = '') => `<?xml version="1.0"?>\n<users>\n  <user>${escapeHtml(token)}</user>\n</users>\n`;

module.exports = {
  renderGuideHubPage,
  renderExamplesPage,
  renderGuidePage,
  renderHomeFallback,
  patchHomeHead,
  renderSitemap,
  renderPrerenderManifest,
  renderStaticRedirects,
  renderVercelConfig,
  renderLlmsTxt,
  renderBingSiteAuthXml
};
