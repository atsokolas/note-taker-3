import { formatSurfaceDate } from '../../utils/dateDisplay';

const STALE_MS = 15 * 60 * 1000;
const since = value => {
  const date = new Date(value);
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : formatSurfaceDate(value);
};

/* What a waiting request is waiting on, in words: an agent hears of it only
   when it asks, so say whether it has asked since, and when to stop waiting. */
export function waitingLine(handoff, now = Date.now()) {
  const { waitingOn, createdAt } = handoff;
  const name = waitingOn?.label || handoff.reading?.recipient || 'your agent';
  const asked = `Waiting for ${name} since ${since(createdAt)}.`;
  if (handoff.to === 'noeis') return { text: 'Noeis is starting.', offer: false };
  if (!waitingOn) return { text: asked, offer: now - Date.parse(createdAt) > STALE_MS };
  if (waitingOn.gone) return { text: `${name} was disconnected, so nothing will pick this up.`, offer: true };
  if (!waitingOn.checkedAt) return { text: `${asked} ${name} has never checked Noeis for work, so it won't see this until you ask it to.`, offer: true };
  const sawIt = Date.parse(waitingOn.checkedAt) >= Date.parse(createdAt);
  return {
    text: sawIt ? `${asked} It checked ${formatSurfaceDate(waitingOn.checkedAt)} and hasn't started.` : `${asked} ${name} hasn't checked Noeis since you asked (last ${formatSurfaceDate(waitingOn.checkedAt)}).`,
    offer: now - Date.parse(createdAt) > STALE_MS
  };
}
