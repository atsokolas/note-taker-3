const fs = require('fs');
const path = require('path');

const libraryCss = fs.readFileSync(path.join(__dirname, 'library-column.css'), 'utf8');
const readingCss = fs.readFileSync(path.join(__dirname, 'reading.css'), 'utf8');
const themeCss = fs.readFileSync(path.join(__dirname, 'semantic-theme.css'), 'utf8');

describe('the 1px meander', () => {
  it('is one living-ink material, not a second stylesheet', () => {
    expect(themeCss).toMatch(/\.noeis-meander::before\s*\{[^}]*mask-image:/s);
    expect(fs.existsSync(path.join(__dirname, 'library-delight.css'))).toBe(false);
  });

  it('keeps a single edge on the feed', () => {
    expect(libraryCss).not.toMatch(/Full meander polish is a later pass/);
    expect(libraryCss).not.toMatch(/\.library-feed\s*\{[^}]*border-left:\s*1px solid/s);
  });
});

describe('Library at 1440, ~1320, and ~430', () => {
  it('holds the two-column shell at the Safari-sidebar width', () => {
    expect(libraryCss).toMatch(/\.library-page-shell\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*208px\)/s);
    expect(libraryCss).toMatch(/@media \(max-width: 1320px\) and \(min-width: 901px\)/);
    expect(libraryCss).toMatch(/@media \(min-width: 1440px\)/);
  });

  it('folds to one column and lets reading controls wrap on phones', () => {
    expect(libraryCss).toMatch(
      /@media \(max-width: 900px\)[\s\S]*?\.library-page-shell\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/s
    );
    expect(readingCss).toMatch(
      /@media \(max-width: 620px\)[\s\S]*?\.reading-row :is\(\.reading-when, \.reading-actions\)\s*\{[^}]*flex-wrap:\s*wrap/
    );
  });
});

describe('reduced motion in Library', () => {
  it('disables shelf transitions and landing animations', () => {
    expect(libraryCss).toMatch(
      /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.library-shelf__branch[^}]*transition:\s*none;\s*\}\s*\.library-shelf__branch\.is-landing[^}]*animation:\s*none/
    );
  });
});
