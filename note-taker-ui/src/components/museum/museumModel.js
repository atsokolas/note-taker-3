/*
 * The Museum: the few pieces that shaped how someone thinks, and what each led to.
 *
 * The server keeps only what the owner chose. Everything a visitor reads off
 * a plate (its size, its tag, the year it arrived, its room's column, what it stands on) is
 * worked out here from those choices, so nothing on the wall can drift from
 * the pieces it describes.
 */

// A line this short hangs as a maxim, set large; anything longer hangs as a passage.
export const MAXIM = 60;

const words = text => String(text || '').match(/\p{L}+/gu) || [];

/** "Athan Tsokolas" → "AT", "Athan" → "AT": the mark stamped before every number. */
export const markOf = (name = '') => {
  const [first = 'No', ...rest] = words(name);
  return (rest.length ? first[0] + rest.at(-1)[0] : first.slice(0, 2)).toUpperCase();
};

export const tagOf = (piece, name) => `${markOf(name)}.${piece.accession}`;

// The year it entered the collection is the first part of its number.
export const arrivedIn = piece => String(piece.accession || '').split('.')[0];

const maximSize = length => (length <= 8 ? 104 : Math.round(Math.max(40, Math.min(64, 64 - (length - 18) * 0.6))));
const passageSize = length => (length <= 120 ? 28 : length <= 220 ? 24 : 21);

// The longest word must fit across its mat: a ceiling, in hundredths of the mat's width.
const fitOf = text => Math.floor(190 / Math.max(4, ...words(text).map(word => word.length)));

/** What a frame shows and how large: the passage, or the title when nothing was quoted. */
export const frameOf = (piece = {}) => {
  const text = piece.passage || piece.title || '';
  const maxim = text.length <= MAXIM;
  return { text, maxim, quoted: Boolean(piece.passage), size: maxim ? maximSize(text.length) : passageSize(text.length), fit: fitOf(text) };
};

export const standsOn = (pieces = [], accession = '') => pieces.filter(piece => piece.ledTo?.includes(accession));

// A heading starts a run of adjacent plates. Never sort the curator’s story.
export const roomHeading = (pieces, index) => {
  const room = pieces[index].room;
  return room && room !== pieces[index - 1]?.room ? room : '';
};

export const roomsOf = (pieces = []) => [...new Set(pieces.map(piece => piece.room).filter(Boolean))];

// The tree's columns: one per room, in the order rooms first hang, and an unnamed one for pieces in none.
export const lanesOf = (pieces = []) => {
  const rooms = roomsOf(pieces);
  return !rooms.length || pieces.some(piece => !piece.room) ? [...rooms, ''] : rooms;
};

// A piece and everything it stands on, all the way back.
export const lineageOf = (pieces = [], accession = '') => {
  const lineage = new Set(accession ? [accession] : []);
  for (const at of lineage) {
    for (const { accession: under } of standsOn(pieces, at)) lineage.add(under);
  }
  return lineage;
};

const TURN = 84;
const BOW = 28;

/*
 * A branch drops down its own room's line and turns into the piece it led to,
 * the way a line on a transit map does. When another piece sits on that line
 * the branch sweeps across instead, so it never seems to pass through one.
 */
export const branchPath = (from, to, blocked = false) => {
  const rise = to.y - from.y;
  // A blocked branch within one room bows out beside its line, clear of the pieces on it.
  const bow = from.x === to.x ? BOW : 0;
  if (blocked) return `M${from.x} ${from.y}C${from.x + bow} ${from.y + rise / 2} ${to.x + bow} ${to.y - rise / 2} ${to.x} ${to.y}`;
  if (from.x === to.x) return `M${from.x} ${from.y}V${to.y}`;
  const turn = Math.sign(rise) * Math.min(TURN, Math.abs(rise) * 0.8);
  const bend = to.y - turn;
  return `M${from.x} ${from.y}V${bend}C${from.x} ${bend + turn * 0.55} ${to.x} ${to.y - turn * 0.55} ${to.x} ${to.y}`;
};

const fragment = text => encodeURIComponent(text).replace(/-/g, '%2D');

/*
 * A link that opens the original at the very lines on the wall: the browser
 * scrolls to them and marks them. A long passage is named by its first and
 * last few words, which is how text fragments name a range.
 */
export const atThePassage = (url = '', passage = '') => {
  if (!/^https?:\/\//.test(url) || !passage) return url;
  const said = passage.trim().replace(/^["“‘']|["”’']$/g, '').split(/\s+/);
  const named = said.length > 10
    ? `${fragment(said.slice(0, 4).join(' '))},${fragment(said.slice(-4).join(' '))}`
    : fragment(said.join(' '));
  return `${url.split('#')[0]}#:~:text=${named}`;
};

export const reviewedLine = (at) => (at
  ? `Last reviewed ${new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`
  : '');

export const wallTitle = (name = '') => (name ? `${name}’s wall` : 'Your wall');

export const museumPath = (handle = '', accession = '') => ['/museum', handle, accession].filter(Boolean).join('/');
