import React, { lazy, Suspense, useEffect, useLayoutEffect, useState } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { Analytics } from '@vercel/analytics/react';
import { clearStoredTokens, hasUsableStoredToken } from './api';
import RouteLoadingFallback from './layout/RouteLoadingFallback';
import { prepareCollection } from './components/library/collectionPage';
import { prepareRoom, roomModules } from './navigation/roomModules';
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
  const [startup, setStartup] = useState(() =>
    signedIn && window.location.pathname === '/library' ? null : { App: LazyApp }
  );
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
    if (!startup) {
      // Mount the catalogue as soon as its code arrives. A Suspense reveal
      // can leave a ready page waiting behind the loading message.
      prepareCollection(new URLSearchParams(window.location.search));
      Promise.all([loadApp(), roomModules['/library']()]).then(
        ([shell, library]) => setStartup({ App: shell.default, Library: library.default }),
        () => setStartup({ App: LazyApp })
      );
    } else if (signedIn) {
      // Start a deep link alongside the shell, before its router mounts.
      const path = window.location.pathname;
      if (path !== '/library') prepareRoom(path.startsWith('/editions/') ? '/editions' : path);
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

  const { App, Library } = startup || {};
  const app = App
    ? <App isAuthenticated={signedIn} onLogout={signOut} Library={Library} />
    : <RouteLoadingFallback />;
  const prepare = () => {
    if (!navigator.connection?.saveData) loadApp().catch(() => {});
  };
  return (
    <BrowserRouter>
      <Analytics />
      <Suspense fallback={<RouteLoadingFallback />}>
        {signedIn ? app : (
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
