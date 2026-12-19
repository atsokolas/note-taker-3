import { passageTitle, readwiseReceipt, savedOn } from './welcomeModel';

describe('welcomeModel', () => {
  it('names a pasted passage by how it begins', () => {
    expect(passageTitle('Remote teams write. They meet less.')).toBe('Remote teams write');
    expect(passageTitle('Why checklists beat expertise\n\nIn fields where failure costs lives.')).toBe('Why checklists beat expertise');
    expect(passageTitle('Remote teams that write things down make better decisions than teams that rely on meetings.'))
      .toBe('Remote teams that write things down make better decisions…');
  });

  it('says what came in from Readwise in plain numbers', () => {
    expect(readwiseReceipt({ importedHighlights: 1, importedArticles: 1 })).toBe('1 highlight from 1 source came in from Readwise.');
    expect(readwiseReceipt({ importedHighlights: 2, importedArticleIds: ['existing'] })).toBe('2 highlights from 1 source came in from Readwise.');
    expect(readwiseReceipt({})).toBe('Readwise is connected. Nothing new came in.');
  });

  it('dates a save without the year when it is this year', () => {
    const now = new Date('2026-10-11T12:00:00Z');
    expect(savedOn('2026-10-09T12:00:00Z', now)).toBe('saved Oct 9');
    expect(savedOn('2025-03-02T12:00:00Z', now)).toBe('saved Mar 2, 2025');
    expect(savedOn('', now)).toBe('');
  });
});
