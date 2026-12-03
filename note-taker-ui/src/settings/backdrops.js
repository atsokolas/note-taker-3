/*
 * What can hang on the wall around the page, borrowed whole from Avlio:
 * thirteen public-domain paintings (public/walls, credited there) and eight
 * painted landscapes in five styles (public/skies). A landscape is painted
 * three times, by day, at golden hour and at night, and the wall shows the
 * one for the reader's hour (roomHours sets data-light). A painting is the
 * same at every hour.
 *
 * The choice is kept as one string: '' for a plain wall, a painting's id, or
 * 'landscape/style' for a sky.
 */
const painting = (id, label, artist, year) => {
  const src = `/walls/${id}.webp`;
  return Object.freeze({
    id,
    label,
    credit: `${artist}, ${year}`,
    thumb: `/walls/thumbs/${id}.webp`,
    light: Object.freeze({ day: src, golden: src, night: src })
  });
};

export const PAINTINGS = Object.freeze([
  painting('las-meninas', 'Las Meninas', 'Diego Velázquez', 1656),
  painting('whistlers-mother', 'Whistler’s Mother', 'James McNeill Whistler', 1871),
  painting('fighting-temeraire', 'The Fighting Temeraire', 'J. M. W. Turner', 1839),
  painting('starry-night-over-the-rhone', 'Starry Night Over the Rhône', 'Vincent van Gogh', 1888),
  painting('starry-night', 'The Starry Night', 'Vincent van Gogh', 1889),
  painting('grande-jatte', 'A Sunday on La Grande Jatte', 'Georges Seurat', 1886),
  painting('wheatfield-with-crows', 'Wheatfield with Crows', 'Vincent van Gogh', 1890),
  painting('great-wave', 'The Great Wave off Kanagawa', 'Katsushika Hokusai', 1831),
  painting('hunters-in-the-snow', 'The Hunters in the Snow', 'Pieter Bruegel the Elder', 1565),
  painting('ophelia', 'Ophelia', 'John Everett Millais', 1852),
  painting('impression-sunrise', 'Impression, Sunrise', 'Claude Monet', 1872),
  painting('calling-of-saint-matthew', 'The Calling of Saint Matthew', 'Caravaggio', 1600),
  painting('moonrise-over-the-sea', 'Moonrise over the Sea', 'Caspar David Friedrich', 1822)
]);

const named = (pairs) => Object.freeze(pairs.map(([id, label]) => Object.freeze({ id, label })));

export const LANDSCAPES = named([
  ['coast', 'Coast'],
  ['lake', 'Lake & mountains'],
  ['rural', 'Rural'],
  ['prairie', 'Prairie'],
  ['desert', 'Desert'],
  ['city', 'Tokyo at night'],
  ['road', 'Winding road'],
  ['dusklake', 'Sunset lake']
]);

export const SKY_STYLES = named([
  ['base', 'Painted'],
  ['oil', 'Oil'],
  ['watercolor', 'Watercolor'],
  ['woodblock', 'Woodblock'],
  ['pixel', 'Pixel']
]);

const sky = (landscape, style) => {
  const at = `/skies/${landscape.id}/${style.id}`;
  return Object.freeze({
    id: `${landscape.id}/${style.id}`,
    landscape: landscape.id,
    style: style.id,
    label: `${landscape.label}, ${style.label.toLowerCase()}`,
    thumb: `/skies/${landscape.id}/thumbs/${style.id}.webp`,
    light: Object.freeze({ day: `${at}-day.webp`, golden: `${at}.webp`, night: `${at}-night.webp` })
  });
};

const SKIES = LANDSCAPES.flatMap((landscape) => SKY_STYLES.map((style) => sky(landscape, style)));
const BY_ID = new Map([...PAINTINGS, ...SKIES].map((backdrop) => [backdrop.id, backdrop]));

export const backdropById = (id) => BY_ID.get(id) || null;
export const skyId = (landscape, style = SKY_STYLES[0].id) => `${landscape}/${style}`;
