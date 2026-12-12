import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource-variable/newsreader/opsz.css';
import '@fontsource-variable/newsreader/opsz-italic.css';
import './index.css';
import Entry from './Entry';
import { takeOmarchyColors } from './settings/omarchyColors';

takeOmarchyColors();

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <Entry />
  </React.StrictMode>
);

// Offline reading (public/sw.js) is for the deployed app; in development it
// would serve yesterday's bundle.
if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js'));
}
