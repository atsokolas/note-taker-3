const CLOTHS = 6;

/* A book's cloth, the same every visit: a name always wears the same colour. */
export const clothHash = name => [...String(name)].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) >>> 0, 7);

export const clothOf = name => `var(--noeis-cloth-${(clothHash(name) % CLOTHS) + 1})`;
