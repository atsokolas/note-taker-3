import { arrivedIn, atThePassage, branchPath, frameOf, lanesOf, lineageOf, markOf, roomsOf, standsOn, tagOf, wallTitle } from './museumModel';

describe('the museum model', () => {
  it('stamps every number with a mark worked out from the wall’s name', () => {
    expect(markOf('Athan Tsokolas')).toBe('AT');
    expect(markOf('Athan')).toBe('AT');
    expect(markOf('')).toBe('NO');
    expect(tagOf({ accession: '2016.1' }, 'Athan Tsokolas')).toBe('AT.2016.1');
    expect(arrivedIn({ accession: '2016.1' })).toBe('2016');
  });

  it('hangs a short line as a maxim, large, and a longer one as a passage', () => {
    expect(frameOf({ passage: 'Taste', title: 'On taste' })).toMatchObject({ text: 'Taste', maxim: true, quoted: true, size: 104 });
    const passage = frameOf({ passage: 'x'.repeat(200) });
    expect(passage).toMatchObject({ maxim: false, size: 24 });
    expect(frameOf({ passage: '', title: 'You and Your Research' })).toMatchObject({ text: 'You and Your Research', quoted: false });
  });

  it('opens the original at the lines on the wall', () => {
    expect(atThePassage('https://example.com/essay#top', 'Work on the important problems.'))
      .toBe('https://example.com/essay#:~:text=Work%20on%20the%20important%20problems.');
    expect(atThePassage('https://example.com/a', 'one two three four five six seven eight nine ten eleven twelve'))
      .toBe('https://example.com/a#:~:text=one%20two%20three%20four,nine%20ten%20eleven%20twelve');
    expect(atThePassage('https://example.com/a', 'well-known')).toBe('https://example.com/a#:~:text=well%2Dknown');
    expect(atThePassage('/share/wiki/page', 'Anything')).toBe('/share/wiki/page');
  });

  it('reads what a piece stands on from what led to it', () => {
    const pieces = [{ accession: '2016.1', ledTo: ['2019.1'], room: 'Craft' }, { accession: '2019.1', ledTo: [], room: 'Craft' }, { accession: '2020.1', ledTo: ['2019.1'], room: '' }];
    expect(standsOn(pieces, '2019.1').map(piece => piece.accession)).toEqual(['2016.1', '2020.1']);
    expect(roomsOf(pieces)).toEqual(['Craft']);
    expect(wallTitle('Athan')).toBe('Athan’s wall');
    expect(wallTitle('')).toBe('Your wall');
  });

  it('gives every room a column in the tree, and the pieces in no room one more', () => {
    expect(lanesOf([{ room: 'Craft' }, { room: 'Time' }, { room: 'Craft' }])).toEqual(['Craft', 'Time']);
    expect(lanesOf([{ room: 'Craft' }, { room: '' }])).toEqual(['Craft', '']);
    expect(lanesOf([{ room: '' }])).toEqual(['']);
  });

  it('traces everything a piece stands on, all the way back', () => {
    const pieces = [
      { accession: '2009.1', ledTo: ['2012.1'] },
      { accession: '2012.1', ledTo: ['2026.1'] },
      { accession: '2016.1', ledTo: [] },
      { accession: '2026.1', ledTo: [] }
    ];
    expect([...lineageOf(pieces, '2026.1')].sort()).toEqual(['2009.1', '2012.1', '2026.1']);
    expect(lineageOf(pieces, '').size).toBe(0);
  });

  it('drops a branch down its room and turns it into the piece it led to, or sweeps across when the line is taken', () => {
    expect(branchPath({ x: 10, y: 0 }, { x: 10, y: 200 })).toBe('M10 0V200');
    expect(branchPath({ x: 10, y: 0 }, { x: 100, y: 200 })).toBe('M10 0V116C10 162.2 100 153.8 100 200');
    expect(branchPath({ x: 10, y: 0 }, { x: 100, y: 200 }, true)).toBe('M10 0C10 100 100 100 100 200');
    expect(branchPath({ x: 10, y: 0 }, { x: 10, y: 200 }, true)).toBe('M10 0C38 100 38 100 10 200');
  });
});
