/* What a person pastes is rarely a clean URL: a bare domain, a trailing space,
   a link copied with its angle brackets. Anything that reads as a web address
   becomes one; anything else is not a link. */
export const linkFrom = (value = '') => {
  const text = String(value || '').trim().replace(/^<|>$/g, '');
  if (!text || /\s/.test(text)) return '';
  const candidate = /^https?:\/\//i.test(text) ? text : `https://${text}`;
  try {
    const url = new URL(candidate);
    // A bare number parses as an IPv4 host, so the dot is asked of what was typed.
    return /^https?:$/.test(url.protocol) && url.hostname.includes('.') && text.includes('.') ? url.toString() : '';
  } catch (_) {
    return '';
  }
};
