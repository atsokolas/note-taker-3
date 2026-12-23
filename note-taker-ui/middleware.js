import { HOST, injectSnapshot, routeFor } from './src/seo/shareSnapshot';

/* The matcher is read at build time, so it is written out in full; a test
   keeps it in step with the routes in shareSnapshot.

   Public wiki, edition, museum and desk addresses answer with their own HTML, so search
   engines and agents that do not run JavaScript read the page instead of the homepage.
   Anything that goes wrong falls through to the app exactly as before.
   Think's retired share links answer with a permanent redirect to the shared
   wiki page they settled into; with nowhere to go, the app says so in one line. */

export const config = {
  matcher: [
    '/share/wiki/:path*', '/share/editions/:path*', '/share/notebooks/:path*', '/share/volumes/:path*', '/share/concepts/:path*',
    '/museum/:handle/:path*', '/manifesto', '/changelog'
  ]
};

const RETIRED = /^\/share\/(notebooks|volumes|concepts)\/([^/]+)\/?$/;

const API_BASE = process.env.NOEIS_PUBLIC_API_BASE || 'https://note-taker-3-unrg.onrender.com';
const passThrough = () => new Response(null, { headers: { 'x-middleware-next': '1' } });

export default async function middleware(request) {
  if (request.method !== 'GET') return passThrough();
  const url = new URL(request.url);
  const retired = url.pathname.match(RETIRED);
  if (retired) return redirectRetired(url, retired[1], retired[2]);
  const found = routeFor(url.pathname);
  if (!found) return passThrough();
  const { route, params } = found;

  const [shellResponse, payload] = await Promise.all([
    // Forward cookies so a protected preview deployment serves its own shell.
    fetch(new URL('/index.html', url), { headers: { cookie: request.headers.get('cookie') || '' } }).catch(() => null),
    readPayload(route, params)
  ]);
  if (!shellResponse?.ok) return passThrough();
  const shell = await shellResponse.text();
  // The shell carries the content security policy from vercel.json; keep it.
  const policy = shellResponse.headers.get('content-security-policy');
  // A public share can be withdrawn between two requests.
  const headers = { ...(route.api && { 'cache-control': 'private, no-store' }), 'content-type': 'text/html; charset=utf-8', ...(policy && { 'content-security-policy': policy }) };
  const answer = (status, html, extra = {}) => new Response(html, { status, headers: { ...headers, ...extra } });

  if (payload === GONE) return answer(404, shell.replace('content="index,follow"', 'content="noindex"'));
  /* The API is asleep or down. The reader still gets the app, which loads the
     page itself; a search engine is asked to come back rather than handed the
     homepage, canonical and all, at this address. */
  if (payload === AWAY) {
    return answer(503, shell.replace(/(<link\s+rel="canonical"\s+href=")[^"]*(")/, `$1${HOST}${url.pathname}$2`), { 'retry-after': '120' });
  }
  let snapshot;
  try {
    snapshot = route.render(payload, url.pathname, ...params);
  } catch (error) {
    return passThrough();
  }
  if (!snapshot) return answer(404, shell.replace('content="index,follow"', 'content="noindex"'));
  return answer(200, injectSnapshot(shell, snapshot), route.api ? {} : { 'cache-control': 'public, max-age=0, s-maxage=300, stale-while-revalidate=60' });
}

const GONE = Symbol('gone');
const AWAY = Symbol('away');

/* The page's public JSON, or GONE when the API says there is no such page.
   The API host sleeps when idle; never hold a reader longer than six seconds. */
async function readPayload(route, params) {
  if (!route.api) return null;
  try {
    const response = await fetch(`${API_BASE}${route.api(...params)}`, { cache: 'no-store', headers: { accept: 'application/json' }, signal: AbortSignal.timeout(6000) });
    if (response.status === 404) return GONE;
    return response.ok ? await response.json() : AWAY;
  } catch (error) {
    return AWAY;
  }
}

async function redirectRetired(url, kind, slug) {
  try {
    const response = await fetch(`${API_BASE}/api/public/retired/${kind}/${slug}`, { signal: AbortSignal.timeout(6000) });
    const { to } = response.ok ? await response.json() : {};
    return to ? Response.redirect(new URL(to, url), 301) : passThrough();
  } catch (error) {
    return passThrough();
  }
}
