import { editionArtwork } from './EditionPrint';

it('chooses six illustrated subjects from ordinary paper titles', () => {
  const titles = ['Train Routes', 'Space Research', 'Forest Notes', 'Island Trade', 'Urban Economics', 'The Poetry Review'];
  expect(titles.map(t => editionArtwork(t, 1).scene)).toEqual([
    'railway', 'observatory', 'river', 'harbor', 'skyline', 'balloons'
  ]);
});

it('keeps a publication recognizable across issues without depending on issue order', () => {
  const first = editionArtwork('An Atlas of Punctuation', 1);
  const second = editionArtwork('An Atlas of Punctuation', 2);
  expect(first).toEqual(editionArtwork('  an atlas of punctuation ', 1));
  expect(second.scene).toBe(first.scene);
  expect(second.phase).not.toBe(first.phase);
  expect(second.palette).toBe(first.palette);
});

it('avoids matching the letters AI inside another word', () => {
  expect(editionArtwork('Streets and Public Space', 1).scene).toBe('skyline');
  expect(editionArtwork('Air and Water', 2).scene).toBe('harbor');
});

it('gives papers on the same subject different first issues even when the old hashes collide', () => {
  const first = editionArtwork('Trade an', 1);
  const second = editionArtwork('Trade c0', 1);
  expect(first.scene).toBe(second.scene);
  expect(first.palette).toBe(second.palette);
  expect(first.flecks).not.toEqual(second.flecks);
  expect([first.x, first.y]).not.toEqual([second.x, second.y]);
});
