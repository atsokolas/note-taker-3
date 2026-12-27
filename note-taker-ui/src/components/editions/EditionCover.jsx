import React from 'react';
import { issueLine, newestFilingAt, plural, readingCount, windowLine } from '../../pages/editionModel';
import { coverArt } from '../coverArt';
import './EditionCover.css';

// A publication keeps its print and type. Only the scene moves between issues.
const prints = [
  { subject: /\b(ai|ml|robotics|intelligence)\b/i, art: Signal, paper: '#172640', ink: '#fff1ce' },
  { subject: /\b(curation|curated|astronomy|science|space|physics)\b/i, art: Orrery, paper: '#123f3d', ink: '#fcf0ce' },
  { subject: /\b(weekend|saturday|sunday|nature|outdoors|travel)\b/i, art: Lake, paper: '#f6e7c6', ink: '#102f43' },
  { subject: /\b(papers?|research|capital|architecture|cities|markets?)\b/i, art: Towers, paper: '#f2ebd7', ink: '#192633' }
];

const filingDate = new Intl.DateTimeFormat('en-US', { dateStyle: 'long' });
const windowDate = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' });

function dateOf(issue) {
  const filed = newestFilingAt(issue);
  if (filed) return filingDate.format(filed);
  const start = Date.parse(issue.windowStart);
  return Number.isFinite(start) ? windowDate.format(start) : '';
}

// Keep a short masthead's natural word breaks. Balance longer ones across
// three lines without measuring the DOM each time a thumbnail mounts.
function masthead(title, art) {
  const words = title.split(' ');
  if (title.length > 28) {
    const letters = Array.from(title);
    const rows = [];
    for (let left = 3; left > 0 && letters.length; left--) {
      const target = Math.ceil(letters.length / left);
      const space = letters.lastIndexOf(' ', target + 3);
      const width = left > 1 && space > target / 2 ? space : target;
      rows.push(letters.splice(0, width).join('').trim());
    }
    return rows;
  }
  if (words.length === 1) return words;
  if (art === Towers && words.length > 2) return [words[0], words[1], words.slice(2).join(' ')];
  return art === Lake
    ? [words[0], words.slice(1).join(' ')]
    : [words.slice(0, -1).join(' '), words.at(-1)];
}

// Approximate the print width in em. SVG fits only lines that could
// overflow, leaving the normal letterforms and tracking intact.
function lineWidth(text) {
  let width = 0;
  for (const char of text) {
    if (/[ iIljtfr]/.test(char)) width += .29;
    else if (/[WwMm]/.test(char)) width += .93;
    else if (/[a-z]/.test(char)) width += .5;
    else if (/[A-Z]/.test(char)) width += .73;
    else width += 1;
  }
  return width;
}

function Nameplate({ title, art }) {
  const lines = masthead(title, art);
  const towers = art === Towers;
  // Each masthead has its own baseline and type scale.
  const type = towers ? [[118, 72, 287], [181, 71, 344], [245, 71, 208]]
    : lines.length === 1 ? [[142, 89]]
    : lines.length === 3 ? [[88, 43], [131, 43], [174, 43]]
    : art === Lake ? [[116, 89], [174, 53]]
    : [[100, 48], [173, 90]];
  return lines.map((line, i) => {
    const [y, size, width = 350] = type[i];
    const italic = towers ? i === 0 : i === lines.length - 1 && i > 0;
    const em = lineWidth(line) * (italic ? .89 : 1);
    return (
      <text key={i} x={towers ? 20 : 198} y={y} textAnchor={towers ? 'start' : 'middle'}
        fontSize={Math.min(size, width * 1.2 / em)} fontStyle={italic ? 'italic' : 'normal'}
        fontWeight={italic ? 450 : towers || art === Lake ? 580 : 440} letterSpacing={size > 55 ? '-.06em' : '-.045em'}
        textLength={em * size > width ? width : undefined} lengthAdjust="spacingAndGlyphs">{line}</text>
    );
  });
}

// Draw repeated marks as one path per ink.
const strokes = (count, draw) => Array.from({ length: count }, (_, i) => draw(i)).join('');
const pine = 'M-1 0L0 -100L1 0Z' + strokes(26, i => {
  const row = i * 3 - 97;
  const w = 2 + Math.round(i * (.4 + i * 13 % 7 / 40));
  return `M0 ${row}l${w} 8 -2 0 2 2 -${w} -3 -${w} 4 3 -3 -3 0Z`;
});
const birds = 'M-15 -3Q-5 -4 0 1Q6 -6 14 -5Q4 -2 0 5Q-5 0 -15 -3Z';

function Lake({ ink, paper, x, y }) {
  const tree = React.useId();
  const sun = '#ef582a';
  const mist = '#faf0d1';
  const sunset = Math.round(196 + x * 78);
  const ripples = i => `M${(i * 77 + sunset) % 412 - 20} ${333 + i * 3}h${4 + (i * 19) % 57}`;
  return (
    <>
      <g transform={`translate(${sunset} 291)`} stroke="#ea9e52" fill="none">
        <circle r="95" opacity=".5" /><circle r="88" /><circle r="80" fill={sun} />
      </g>
      <path fill={mist} d="M0 245H72L91 242H133L166 246H96L62 249H0ZM400 222H329L276 226L400 225ZM400 257L334 256L295 260H400ZM28 274L182 268H247L221 271Z" />
      <path fill="#b8bba5" d="M0 233L25 232L101 267H136L187 303L213 296L254 309L321 285L362 263L383 265L400 252V358H0Z" />
      <path fill="#769fa2" d="M0 253L51 257L120 287L143 290L170 305L223 320L279 313L307 299L329 297L384 273L400 279V520H0Z" />
      <path fill="#427688" d="M0 278Q48 286 91 304Q162 325 209 328L196 332H0ZM400 283L359 297L327 302L277 324L254 327L252 330H400Z" />
      <path fill="#e2d8b3" d="M0 330H400L356 337L95 338L320 340L301 345L174 355L270 365L201 378L0 409Z" />
      <path d={strokes(36, ripples)} stroke={paper} opacity=".75" />
      <path d={strokes(36, ripples)} transform="translate(27 1.5)" stroke={ink} opacity=".36" />
      <g transform={`translate(${sunset} 332)`} strokeWidth="1.8">
        <path stroke="#f5c768" d={strokes(34, i => `M${-11 + i * 13 % 27 - i} ${2 * i}h${5 + (i * 23) % 34}`)} />
        <path stroke={sun} d={strokes(10, i => `M${-14 + i * 9 % 17 - i * 2} ${6 * i}h16`)} />
      </g>
      <path fill="#245369" d="M0 274l45 17 7 -2 8 7 24 9 2 -3 4 6 17 6 7 8 4 -2 5 7 20 9 14 9H0ZM400 282l-25 12 -8 -2 -7 8 -24 8 -8 8 -7 -2 -5 7 -23 9 -4 6 -15 9H400Z" />
      <path d="M0 330L62 333L112 358L115 363L61 365L0 385ZM400 311L379 317L351 326L338 343L318 350L309 357L400 360Z" />
      <g transform={`translate(${Math.round(151 + y * 97)} 401)`}>
        <path d="M-24 -1H21L14 6H-17Z" />
        <path d="M0 -59V0M-14 10H15M-7 14H4M2 18H-7" stroke={ink} strokeWidth="1.3" />
        <path d="M-2 -58L-4 -4H-22Q-17 -27 -2 -58Z" fill={mist} />
        <path d="M2 -50Q15 -26 18 -5H2Z" fill={sun} />
      </g>
      {[[71,206,1], [98,220,.8], [127,224,.42], [118,201,.6], [151,212,.5], [75,231,.4]].map(([cx,cy,s], i) =>
        <path key={cx} transform={`translate(${cx} ${cy}) scale(${s}) rotate(${-12 + i * 4})`} d={birds} />)}
      <path d="M0 364L47 393L78 397L132 432L171 453L197 470L241 455L275 446L330 407L358 411L390 372L400 372V520H0Z" />
      <defs><path id={tree} d={pine} /></defs>
      {[[10,423,2.14], [48,412,1.29], [76,431,1], [374,421,1.57], [341,440,1.15], [324,431,.61], [28,405,.65]].map(([cx,cy,s]) =>
        <use key={cx} href={`#${tree}`} transform={`translate(${cx} ${cy}) scale(${s})`} />)}
    </>
  );
}

function Towers({ ink, paper, x, y }) {
  const red = '#de4627';
  function building(left, top, width, height, side, color, ribs) {
    return (
      <g transform={`translate(${left} ${top})`} fill={color}>
        <path d={`M0 0L${width} -${height}V245H0Z`} fill={paper} />
        <path d={`M${width} -${height}l${side} ${height}V245H${width}Z`} />
        <path d={strokes(ribs, i => {
          const a = i / ribs;
          const b = (i + .6) / ribs;
          return `M${Math.round(width * a)} ${-Math.round(height * a)}L${Math.round(width * b)} ${-Math.round(height * b)}V245H${Math.round(width * a)}Z`;
        })} />
        <path d={strokes(19, i => `M${width} ${7 + i * 13 - height}l${side} ${height}`)} stroke={paper} strokeWidth="1.25" />
      </g>
    );
  }
  return (
    <>
      <g transform="translate(348 98)" stroke={red} strokeWidth="2.7">
        {Array.from({ length: 10 }, (_, i) => <path key={i} d="M-25 0H25" transform={`rotate(${i * 18})`} />)}
      </g>
      <circle cx={282 + x * 39} cy="330" r={79 + y * 21} fill={red} />
      <path d="M-10 399L431 167M-10 429L431 196" stroke={ink} strokeWidth=".8" />
      {building(-47, 397, 197, 106, 34, ink, 20)}
      {building(225, 367, 113, 67, 75, ink, 14)}
      {building(60 + x * 50, 437, 165, 79 + Math.round(y * 62), 76, red, 16)}
      <path d="M0 394L67 374V520H0ZM198 507L399 376L401 527H198Z" />
      <path d={strokes(6, i => `M0 ${400 + 17 * i}l67 -20`)} stroke={paper} />
      <path d={strokes(18, i => `M${206 + i * 11} ${509 - i * 7}v139`)} stroke={paper} strokeWidth="2" />
      <path d="M0 484H400V520H0Z" />
    </>
  );
}

function Orrery({ paper, x, y }) {
  const sea = '#72b6a2';
  const star = '#ed845a';
  return (
    <>
      <path d={strokes(126, i => `M${15 + i * 233 % 370} ${182 + i * i * 57 % 289}h.1`)}
        stroke="currentColor" strokeLinecap="round" strokeWidth="1.5" />
      <g transform={`translate(200 333) scale(.99 .87) rotate(${-33 + x * 31})`}>
        <g fill="none" strokeWidth=".9">
          {Array.from({ length: 25 }, (_, i) =>
            <ellipse key={i} rx={27 + i * 4.1} ry="124" stroke={sea} transform={`rotate(${i * 3})`} />)}
          {Array.from({ length: 8 }, (_, i) =>
            <ellipse key={i} rx="197" ry={29 + i * 8} stroke="currentColor" transform={`rotate(${-32 + i * 6})`} />)}
        </g>
        <circle r="57" fill={star} />
        <path stroke={paper} strokeWidth="2" d={strokes(17, i => {
          const row = i * 6 - 48;
          const half = Math.floor(Math.sqrt(57 * 57 - row * row));
          return `M-${half} ${row}H${half}`;
        })} />
        <g transform={`rotate(${y * 125 - 65})`}>
          <circle cx="-161" cy="-7" r="11" /><circle cx="124" cy="-37" r="9" fill={star} />
          <circle cx="-12" cy="-115" r="5" /><circle cx="58" cy="111" r="6" />
        </g>
      </g>
      {[[50,264,.9], [306,214,.6], [363,394,.45], [98,453,.38], [338,277,.3]].map(([cx,cy,s]) =>
        <path key={cx} transform={`translate(${cx} ${cy}) scale(${s})`} d="M0 -19Q1 -1 14 0Q1 0 0 19Q-1 1 -14 0Q-1 0 0 -19Z" />)}
      <path stroke={sea} d="M24 484H376" />
    </>
  );
}

function Signal({ paper, x, y }) {
  const aqua = '#69ddd3';
  return (
    <>
      <path fill="#ed7754" d="M82 367a118 118 0 0 1 236 0Z" />
      <path d={strokes(16, i => `M80 ${309 + i * 4}h240`)} stroke={paper} strokeWidth="2" />
      <path d={strokes(27, i => `M${70 + i * 10} 367L${-600 + i * 62} 484`) +
        strokes(12, i => `M0 ${367 + i * i * .94}H400`)} fill="none" stroke={aqua} opacity=".7" />
      <g transform={`translate(${160 + x * 80} ${252 + y * 30})`} stroke={aqua}>
        <path d="M0 -63L62 -31V37L0 69L-62 37V-31Z" fill={paper} />
        <path d="M-62 -31L0 1L62 -31L0 -63Z" fill={aqua} />
        <path d={strokes(12, i => `M-62 ${-30 + i * 6}l62 32`)} />
        <path d={strokes(12, i => `M${5 * i} ${1 - i * 2.6}v68`)} />
        <circle cx="-123" cy="-31" r="4" /><circle cx="121" cy="66" r="7" />
        <path d="M-123 -31H-62M62 23h59v43M0 70v96" fill="none" />
      </g>
      <path stroke={aqua} d="M0 484H400" />
    </>
  );
}

export default function EditionCover({ paper, issue }) {
  const title = (paper.title || paper.profile || 'Edition').trim().replace(/\s+/g, ' ');
  const profile = paper.profile || title;
  const print = prints.find(({ subject }) => subject.test(title))
    || prints[coverArt(profile).hash % prints.length];
  const { art: Art, ink, paper: stock } = print;
  const date = dateOf(issue);
  const { x, y } = coverArt(`${profile} ${issue.windowStart || issue._id || date} ${issue.number || ''}`);
  const towers = Art === Towers;
  const count = readingCount(issue);
  const number = issueLine({ issueLabel: paper.issueLabel, number: issue.number });
  const sections = (issue.sections || []).map(section => section.label).filter(Boolean).join(' / ');
  const footer = sections && sections.length <= 44 ? sections
    : number || (issue.sections?.length ? plural(issue.sections.length, 'section') : windowLine(issue));
  return (
    <span className="edition-cover" aria-hidden="true">
      <svg viewBox="0 0 400 520" focusable="false" fill={ink} color={ink}>
        <path d="M0 0H400V520H0Z" fill={stock} />
        <path d={towers ? 'M24 24H376' : 'M24 42H376'} stroke={ink} strokeWidth={towers ? 3 : 1} />
        <g className="edition-cover__type" transform={towers ? 'translate(0 18)' : undefined}>
          <text x="25" y="30">{date}</text>
          {count != null && <text x="375" y="30" textAnchor="end">{plural(count, 'reading')}</text>}
        </g>
        <Nameplate title={title} art={Art} />
        <Art ink={ink} paper={stock} x={x} y={y} />
        <text className="edition-cover__type" x="200" y={Art === Lake ? 499 : 506}
          textLength={footer.length > 36 ? 343 : undefined} lengthAdjust="spacingAndGlyphs"
          textAnchor="middle" fill={towers || Art === Lake ? stock : ink}>{footer}</text>
      </svg>
    </span>
  );
}
