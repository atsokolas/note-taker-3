// The title chooses the printing block. Each letter also places a fleck of
// foil in the drawing, so even titles with the same block and inks differ.
export function coverArt(title) {
  const name = title.normalize().trim().replace(/\s+/g, ' ').toLowerCase();
  let hash = 7;
  let ink = 0x811c9dc5;
  let flecks = '';
  for (const letter of name) {
    const code = letter.codePointAt(0);
    hash = (Math.imul(hash, 31) + code) >>> 0;
    ink = Math.imul(ink ^ code, 0x01000193) >>> 0;
    const x = (ink & 0xffff) / 65536;
    const y = (ink >>> 16) / 65536;
    flecks += `M${(x * 200).toFixed(3)} ${(y * 142).toFixed(3)}h.1`;
  }
  // Mix the whole title before placing the larger elements. Near-identical
  // titles, including consecutive volumes, should look different at a glance.
  ink = Math.imul(ink ^ (ink >>> 16), 0x85ebca6b);
  ink = Math.imul(ink ^ (ink >>> 13), 0xc2b2ae35);
  return {
    words: name.match(/[\p{L}\p{M}\p{N}]+/gu) || [],
    hash, flecks,
    x: (ink & 0xffff) / 65536,
    y: (ink >>> 16) / 65536
  };
}
