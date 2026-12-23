import { feedPlaceHref, feedPlaces, KEPT_HREF } from './libraryPlacesModel';

describe('library places', () => {
  it('keeps Kept as a stable Library door', () => {
    expect(KEPT_HREF).toBe('/library?scope=kept');
  });

  it('prints screened folder names, never the word Feed, and drops empties', () => {
    expect(feedPlaces([
      { id: 'news', name: 'Newsletters' },
      { id: '  ', name: 'Ghost' },
      { id: 'macro', name: '  ' }
    ])).toEqual([
      // open is null when nobody counted; the desk line then says nothing
      // about this folder rather than claiming it holds none.
      { id: 'news', name: 'Newsletters', open: null, href: '/library?scope=feed&topic=news' }
    ]);
    expect(feedPlaceHref('news')).toBe('/library?scope=feed&topic=news');
    expect(feedPlaces([])).toEqual([]);
  });
});
