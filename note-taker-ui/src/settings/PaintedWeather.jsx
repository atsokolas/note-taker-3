import React, { useEffect, useRef } from 'react';
import { precipitation } from './precipitation';

// Extract every red span, including gaps under arches, between branches and
// around blades. Adjacent identical scan lines share a rectangle.
export function skyPath(pixels, width, height) {
  const path = new Path2D();
  let previous = new Map();
  for (let y = 0; y <= height; y++) {
    const row = new Map();
    for (let x = 0; y < height && x < width;) {
      if (pixels[(y*width+x)*4] <= 128) { x++; continue; }
      const left = x;
      while (x < width && pixels[(y*width+x)*4] > 128) x++;
      const key = left*(width+1)+x;
      row.set(key, previous.get(key) || {left, top:y, length:x-left});
    }
    for (const [key, span] of previous) {
      if (!row.has(key)) path.rect(span.left,span.top,span.length,y-span.top);
    }
    previous = row;
  }
  return path;
}

function silhouette(mask) {
  const sheet = document.createElement('canvas');
  const w = sheet.width = Math.min(512, mask.naturalWidth);
  const h = sheet.height = Math.round(w*mask.naturalHeight/mask.naturalWidth);
  const ctx = sheet.getContext('2d');
  ctx.drawImage(mask,0,0,w,h);
  const opening = skyPath(ctx.getImageData(0,0,w,h).data,w,h);
  return (canvas, aspect) => {
    const {clientWidth:width, clientHeight:height} = canvas;
    const pw = Math.max(width,height*aspect), ph = pw/aspect;
    const [x,y] = getComputedStyle(canvas).backgroundPosition.split(' ').map(s => parseFloat(s)/100);
    const path = new Path2D();
    path.addPath(opening, {a:pw/w, d:ph/h, e:(width-pw)*x, f:(height-ph)*y});
    return path;
  };
}

async function decode(src) {
  const img = new Image();
  img.src = src;
  await img.decode();
  return img;
}

// Direction follows the streaks already present in the artwork.
const leftward = /\/(city|lake|road)\/base-rain\.webp$/;

export default function PaintedWeather({image, mask, condition, light, windKmh, position, active = true, className}) {
  const ref = useRef(null);
  const wind = useRef(9);
  wind.current = Number.isFinite(windKmh) ? Math.max(0, Math.min(45,windKmh*.621)) : 9;

  useEffect(() => {
    const canvas = ref.current;
    if (!active || !canvas || typeof Path2D === 'undefined') return undefined;
    const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    let visible = typeof IntersectionObserver === 'undefined';
    let disposed = false, loading = false, failed = false;
    let frame = 0, last = 0, fall, project, aspect;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    const loop = now => {
      if (!last || now-last >= 1000/30-.5) {
        ctx.clearRect(0,0,canvas.width,canvas.height);
        fall(ctx,last ? Math.min(.1,(now-last)/1000) : 0,wind.current,light === 'night');
        last = now;
      }
      frame = requestAnimationFrame(loop);
    };
    const sync = () => {
      if (disposed || failed) return;
      const width = canvas.clientWidth, height = canvas.clientHeight;
      if (document.hidden || !visible || motion?.matches || !width || !height) {
        cancelAnimationFrame(frame);
        frame = last = 0;
        if (motion?.matches) ctx.clearRect(0,0,canvas.width,canvas.height);
        return;
      }
      if (!project) {
        if (loading) return;
        loading = true;
        Promise.all([decode(image),decode(mask)]).then(([picture, cutout]) => {
          if (disposed) return;
          project = silhouette(cutout);
          aspect = picture.naturalWidth / picture.naturalHeight;
          sync();
        }).catch(() => { failed = true; }); // The original plate is the fallback.
        return;
      }
      if (!fall) {
        const dpr = Math.min(window.devicePixelRatio || 1,1.25);
        canvas.width = Math.round(width*dpr);
        canvas.height = Math.round(height*dpr);
        ctx.setTransform(dpr,0,0,dpr,0,0);
        fall = precipitation(width,height,condition,project(canvas,aspect),leftward.test(image) ? -1 : 1);
      }
      if (!frame) frame = requestAnimationFrame(loop);
    };
    const seen = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(entries => {
      visible = entries[entries.length-1].isIntersecting;
      sync();
    });
    const resize = () => { fall = null; sync(); };
    const size = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize);
    size?.observe(canvas);
    if (!size) window.addEventListener('resize',resize);
    seen?.observe(canvas);
    motion?.addEventListener?.('change',sync);
    document.addEventListener('visibilitychange',sync);
    sync();
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      seen?.disconnect();
      size?.disconnect();
      window.removeEventListener('resize',resize);
      document.removeEventListener('visibilitychange',sync);
      motion?.removeEventListener?.('change',sync);
      ctx.clearRect(0,0,canvas.width,canvas.height);
    };
  }, [active, image, mask, condition, light, position]);

  return <canvas aria-hidden="true" className={className} style={{backgroundPosition:position}} ref={ref}/>;
}
