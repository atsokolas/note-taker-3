import { FirstPage } from './navigation/firstContent';
import React, { lazy, Suspense, useEffect, useLayoutEffect, useState } from 'react';
import { BrowserRouter, matchPath, Routes, Route } from 'react-router-dom';
import { Analytics } from '@vercel/analytics/react';
import { clearStoredTokens, hasUsableStoredToken } from './api';
import RouteLoadingFallback from './layout/RouteLoadingFallback';
import { prepareCollection } from './components/library/collectionPage';
import { readOwnMuseum } from './api/museum';
import { prepareEditions } from './components/editions/editionPages';
import { EDITIONS_ROUTE, prepareRoom, roomModules } from './navigation/roomModules';
import Register from './components/Register';
import Login from './components/Login';
import Landing from './pages/Landing';
import './styles/home.css';
import './styles/theme.css';
import './styles/global.css';
import './App.css';
import './styles/reading-layout.css';
import './styles/dashboard-refresh.css';
import './styles/editions.css';
// The Museum hangs from every reading surface, so its wall, case and label sheet load with the app.
import './styles/museum.css';
import './styles/think-notes.css';
import './surface/surface-frame.css';
import './styles/semantic-theme.css';

const loadApp = () => import('./App');
const LazyApp = lazy(loadApp);

const bootstrapDevTokenFromLocation = () => {
  if (process.env.NODE_ENV !== 'development') return false;
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    const devToken = params.get('devToken');
    if (!devToken) return false;
    localStorage.setItem('token', devToken);
    localStorage.setItem('authToken', devToken);
    localStorage.setItem('jwt', devToken);
    return true;
  } catch (_error) {
    return false;
  }
};

export default function Entry() {
  const [signedIn, setSignedIn] = useState(() => bootstrapDevTokenFromLocation() || hasUsableStoredToken());
  const [startup, setStartup] = useState(() => {
    const path = window.location.pathname;
    if (signedIn && path === '/library') return { room: path, view: 'Library' };
    const route = signedIn && matchPath(EDITIONS_ROUTE, path);
    return route ? { room: '/editions', view: 'EditionsView', id: route.params.id } : { App: LazyApp };
  });
  const signIn = () => setSignedIn(true);
  const signOut = () => {
    clearStoredTokens();
    window.location.href = '/';
  };

  useLayoutEffect(() => {
    document.body.classList.add('noeis-editorial');
    return () => document.body.classList.remove('noeis-editorial');
  }, []);

  useEffect(() => {
    if (startup.room) {
      // Fetch the first page alongside both modules, then reveal them together.
      const { room, id } = startup;
      const params = new URLSearchParams(window.location.search);
      if (room === '/library') prepareCollection(params);
      else if (params.get('power') !== '1') prepareEditions(id, params);
      Promise.all([loadApp(), roomModules[room]()]).then(
        ([shell, view]) => setStartup({ App: shell.default, [startup.view]: view.default }),
        () => setStartup({ App: LazyApp })
      );
    } else if (signedIn) {
      if (startup.App === LazyApp) {
        const path = window.location.pathname;
        if (path === '/museum') readOwnMuseum().catch(() => {});
        prepareRoom(path);
      }
    } else {
      clearStoredTokens();
    }
  }, [signedIn, startup]);

  useEffect(() => {
    if (process.env.NODE_ENV !== 'development') return;
    try {
      const params = new URLSearchParams(window.location.search);
      const devToken = params.get('devToken');
      if (!devToken) return;
      params.delete('devToken');
      const nextQuery = params.toString();
      const nextUrl = `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash || ''}`;
      window.history.replaceState({}, '', nextUrl);
      setSignedIn(true);
    } catch (_error) {
      // Ignore malformed dev bootstrap parameters.
    }
  }, []);

  const { App, ...views } = startup;
  const app = App
    ? <App isAuthenticated={signedIn} onLogout={signOut} {...views} />
    : <RouteLoadingFallback />;
  const prepare = () => {
    if (!navigator.connection?.saveData) loadApp().catch(() => {});
  };
  return (
    <BrowserRouter>
      {/* A share address can name the private source of an unfinished draft. */}
      <Analytics beforeSend={event => new URL(event.url, window.location.origin).pathname.startsWith('/forum') ? null : event} />
      <Suspense fallback={<RouteLoadingFallback />}>
        {signedIn ? <FirstPage>{app}</FirstPage> : (
          <Routes>
            <Route path="/" element={<div className="auth-pages-container auth-pages-container--public"><Landing /></div>} />
            <Route path="/login" element={<div className="auth-pages-container" onInput={prepare}><Login onLoginSuccess={signIn} /></div>} />
            <Route path="/register" element={<div className="auth-pages-container" onInput={prepare}><Register onLoginSuccess={signIn} /></div>} />
            <Route path="*" element={app} />
          </Routes>
        )}
      </Suspense>
    </BrowserRouter>
  );
}
