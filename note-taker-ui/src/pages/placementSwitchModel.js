import { PLACEMENT_LATER, PLACEMENT_SET_ASIDE, PLACEMENT_STREAM, normalizePlacement } from './placementModel.js';
import { timeWord } from '../utils/timeWord.js';

// Explicit .js imports also work in the extension save card.
export const homeName = ({ folderName = '', asFeed = false } = {}) => {
  const name = String(folderName || '').replace(/\s+/g, ' ').trim();
  return asFeed && name ? name : '';
};

const positions = [
  { position: PLACEMENT_LATER, label: 'UP NEXT', phrase: 'Add to Up next' },
  { position: 'reading', label: 'READING NOW', phrase: 'Move to Reading now' }
];

const currentPosition = value => value === PLACEMENT_SET_ASIDE ? PLACEMENT_LATER : normalizePlacement(value);

export const switchPositions = ({ placement, folderName, asFeed } = {}) => {
  const home = homeName({ folderName, asFeed });
  const back = home ? `Take it back to ${home}` : 'Take it back home';
  return positions.map(({ position, label, phrase }) => {
    const active = currentPosition(placement) === position;
    return { position, label, active, phrase: active ? back : phrase };
  });
};

/** A fact with three values has exactly one of them at a time. */
export const isParkedPosition = (placement) => {
  const active = normalizePlacement(placement);
  return active === PLACEMENT_LATER || active === PLACEMENT_SET_ASIDE;
};

/**
 * The cap on the end of the switch, or null.
 *
 * It is drawn only when a parked position is active — a promise needs
 * something parked to be a promise about — and it prints the promised day in
 * the product's one time word. Parked with no promise yet still gets a cap,
 * because the cap is how you make one; it simply has nothing to say until you
 * do, and says nothing rather than inventing "SOON".
 */
export const clockCap = ({ placement, dueAt = null, recurring = false, now = Date.now() } = {}) => {
  if (!isParkedPosition(placement)) return null;
  return { day: timeWord(dueAt, { now, recurring }), promised: Boolean(timeWord(dueAt, { now })) };
};

/**
 * The return strip, unfolded from the cap.
 *
 * The last line is the honest escape: a reader who wants a nudge without
 * moving the piece should not have to move the piece to get one.
 */
export const stripOptions = (presets = []) => [
  ...(Array.isArray(presets) ? presets : []).map(preset => ({
    id: preset.id,
    label: preset.label,
    dueAt: preset.dueAt,
    cadence: preset.cadence || null
  })),
  { id: 'a-date', label: 'A date…', dueAt: null, cadence: null },
  { id: 'no-clock', label: 'No clock', dueAt: null, cadence: null },
  { id: 'in-place', label: 'Just remind me — leave it where it is', dueAt: null, cadence: null, inPlace: true }
];

/**
 * What pressing a position means. Pressing the active one sends it home,
 * because a switch already at a position has nowhere else to go — and that is
 * the gesture a reader reaches for when they are done with something.
 */
export const pressPosition = ({ placement, pressed } = {}) => {
  const active = currentPosition(placement);
  const target = normalizePlacement(pressed) || PLACEMENT_STREAM;
  return target === active ? PLACEMENT_STREAM : target;
};
