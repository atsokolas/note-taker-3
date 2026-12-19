import fs from 'fs';
import path from 'path';
import { DEFAULT_UI_SETTINGS } from './uiPreferences';
import { THEME_CATALOG } from './themeCatalog';

const uiRoot = path.join(__dirname, '..', '..');
const css = fs.readFileSync(path.join(uiRoot, 'src', 'styles', 'semantic-theme.css'), 'utf8');
const blockFor = (id) => css.match(new RegExp(`html\\[data-ui-theme='${id}'\\] \\{[\\s\\S]*?\\n\\}`))?.[0] || '';

describe('theme catalog', () => {
  it('gives every named theme its own palette block with the right colour scheme', () => {
    THEME_CATALOG.forEach(({ id, scheme }) => {
      const block = id === 'light' ? css.match(/:root,[\s\S]*?\n\}/)[0] : blockFor(id);
      expect(block).toContain(`color-scheme: ${scheme};`);
    });
  });

  it('draws each community swatch from the palette the theme actually wears', () => {
    THEME_CATALOG.filter((entry) => entry.origin === 'community').forEach(({ id, swatch }) => {
      const block = blockFor(id);
      expect(block).toContain(`--noeis-paper: ${swatch.paper};`);
      expect(block).toContain(`--noeis-action: ${swatch.accent};`);
      expect(block).toContain(`--noeis-ink: ${swatch.ink};`);
      expect(block).toContain(`--noeis-danger: ${swatch.danger};`);
    });
  });

  /* The quietest words (dates, key hints, shelf names) are set in the subtle
     ink, often at 11px, so it must still pass WCAG AA on every paper it sits
     on. Themes that derive these colours with color-mix are measured in the
     browser instead; every literal palette is held here. */
  it('keeps the subtle ink readable on its paper in every literal palette', () => {
    const channel = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    const luminance = (hex) => {
      const [r, g, b] = [1, 3, 5].map((i) => channel(parseInt(hex.slice(i, i + 2), 16)));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (a, b) => {
      const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    };
    const hexOf = (block, name) => block.match(new RegExp(`--noeis-${name}: (#[0-9a-f]{6});`))?.[1];
    THEME_CATALOG.forEach(({ id }) => {
      const block = id === 'light' ? css.match(/:root,[\s\S]*?\n\}/)[0] : blockFor(id);
      const subtle = hexOf(block, 'ink-subtle');
      if (!subtle) return;
      ['paper', 'canvas', 'chrome'].map((name) => hexOf(block, name)).filter(Boolean).forEach((ground) => {
        expect({ id, ground, ratio: contrast(subtle, ground) >= 4.5 }).toEqual({ id, ground, ratio: true });
      });
    });
  });

  it('keeps the first-paint script and the saved-settings schema in step with the catalog', () => {
    const html = fs.readFileSync(path.join(uiRoot, 'public', 'first-paint.js'), 'utf8');
    expect(html).toContain("theme: '" + DEFAULT_UI_SETTINGS.theme + "'");
    const models = fs.readFileSync(path.join(uiRoot, '..', 'server', 'models', 'account.js'), 'utf8');
    THEME_CATALOG.forEach(({ id, scheme, family }) => {
      expect(html).toContain(`'${id}': ['${scheme}', '${family}', `);
      expect(models).toContain(`'${id}'`);
    });
  });
});
