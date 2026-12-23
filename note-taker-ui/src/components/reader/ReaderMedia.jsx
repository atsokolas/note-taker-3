import React, { useEffect, useRef, useState } from 'react';
import { restoreArticleMedia } from '../../api/readingRoom';
import '../../styles/reader-media.css';

export function RestoreMedia({ article, onRestored }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (article.readerMedia || !/^https?:\/\//i.test(article.url) ||
      /<(?:img|video|audio|iframe)\b/i.test(article.content)) return null;
  const restore = async () => {
    setBusy(true);
    setError('');
    try {
      const { readerMedia } = await restoreArticleMedia(article._id);
      onRestored({ id: article._id, readerMedia });
    } catch (err) {
      setError(err.response?.data?.error || 'Could not restore media. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return <>
    <button type="button" className="source-decision" onClick={restore} disabled={busy}>
      {busy ? 'Checking original…' : 'Restore media'}
    </button>
    {error && <span role="status">{error}</span>}
  </>;
}

export function enlargeImage(event, show) {
  const image = event.target.closest?.('img[role="button"]');
  if (!image) return false;
  event.preventDefault();
  const src = image.currentSrc || image.src;
  const original = image.closest('a')?.href;
  const href = original && /^https?:/.test(original) && /\.(png|jpe?g|webp|gif|avif)(?:[?#]|$)/i.test(original)
    ? original : src;
  show({ src, href, alt: image.alt, caption: image.closest('figure')?.querySelector('figcaption')?.textContent });
  return true;
}

export function ImageViewer({ image, close }) {
  const dialog = useRef(null);
  const [zoom, setZoom] = useState(false);
  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);
  return <dialog className="reader-image" ref={dialog} aria-label={image.alt || 'Article image'}
    onCancel={close} onClick={event => { if (event.target === dialog.current) close(); }}>
    <div className="reader-image__bar">
      <button type="button" onClick={() => setZoom(!zoom)}>{zoom ? 'Fit' : 'Zoom in'}</button>
      <a href={image.href} target="_blank" rel="noreferrer">Open original ↗</a>
      <button type="button" onClick={close}>Close</button>
    </div>
    <div className="reader-image__view" data-zoom={zoom || undefined}>
      <img alt={image.alt} src={image.href} referrerPolicy="no-referrer"
        onError={event => { if (event.target.src !== image.src) event.target.src = image.src; }} />
    </div>
    {image.caption && <p>{image.caption}</p>}
  </dialog>;
}
