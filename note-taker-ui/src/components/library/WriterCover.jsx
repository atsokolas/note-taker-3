import React from 'react';
import { clothHash } from '../../utils/cloth';
import '../../styles/reading.css';

const designs = [
  <g transform="translate(122 218) rotate(-14)" stroke="currentColor" strokeWidth="2">
    {Array.from({ length: 76 }, (_, i) => {
      const a = i * Math.PI / 38;
      const x = 86 * Math.cos(a), y = 48 * Math.sin(2 * a);
      const u = 27 * Math.sin(1.5 * a), v = 27 * Math.cos(1.5 * a);
      return <line key={i} x1={x + u} y1={y + v} x2={x - u} y2={y - v} />;
    })}
  </g>,
  <g transform="translate(125 209)" fill="none" stroke="currentColor" strokeWidth="1.6">
    {Array.from({ length: 36 }, (_, i) => <ellipse key={i} rx="84" ry="28" transform={'rotate(' + i * 5 + ')'} />)}
  </g>,
  <g transform="translate(25 20)">
    {Array.from({ length: 35 }, (_, i) => (
      <path key={i} transform={`translate(${i % 7 * 29} ${Math.floor(i / 7)*29}) rotate(${(i + Math.floor(i/2)) * 90} 14.5 14.5)`}
        d="M0 0H29A29 29 0 0 1 0 29Z" fill={i % 6 === 2 ? 'var(--noeis-ink)' : 'currentColor'} />
    ))}
  </g>
];

export default function WriterCover({ name }) {
  const design = clothHash(name) % designs.length;
  const words = name.trim().split(/\s+/);
  const lines = [words.shift(), words.join(' ')].filter(Boolean);
  return <svg aria-hidden="true" className="writer-cover" data-design={design} viewBox="0 0 240 330">
    <rect width="240" height="330" fill="var(--cover)" />
    <rect width="9" height="330" fill="currentColor" opacity=".24" />
    {designs[design]}
    {lines.map((line, i) => <text key={i} x="24" y={(design === 2 ? 231 : 51) + i*39} fontSize={Math.min(38, 355 / line.length)} fill="currentColor">{line}</text>)}
  </svg>;
}
