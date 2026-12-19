import {
  applyUiSettingsToRoot,
  loadUiSettingsFromStorage,
  normalizeUiSettings,
  persistUiSettingsToStorage,
  resolveActiveTheme,
  THEME_OPTIONS,
  DEFAULT_UI_SETTINGS
} from './uiPreferences';
import { colorsFromHash, takeOmarchyColors } from './omarchyColors';

describe('uiPreferences', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    document.documentElement.removeAttribute('data-ui-theme');
    document.documentElement.removeAttribute('data-ui-density');
    document.documentElement.removeAttribute('data-ui-typography');
  });

  it('persists settings and applies root classes and variables', () => {
    const saved = {
      typographyScale: 'large',
      density: 'compact',
      theme: 'dark',
      motion: 'system',
      backdrop: 'great-wave'
    };

    persistUiSettingsToStorage(saved);
    const restored = loadUiSettingsFromStorage();
    expect(restored).toEqual(saved);

    applyUiSettingsToRoot(document.documentElement, restored);

    expect(document.documentElement.getAttribute('data-ui-theme')).toBe('dark');
    expect(document.documentElement.getAttribute('data-ui-scheme')).toBe('dark');
    expect(document.documentElement.getAttribute('data-ui-density')).toBe('compact');
    expect(document.documentElement.getAttribute('data-ui-typography')).toBe('large');
  });

  it('resets the Painted crop when switching styles or clearing the wall', () => {
    const root = document.documentElement;
    for (const backdrop of ['prairie/oil', 'great-wave', '']) {
      applyUiSettingsToRoot(root, { backdrop: 'prairie/base' });
      expect(root.dataset.paintedSky).toBe('prairie');
      applyUiSettingsToRoot(root, { backdrop });
      expect(root.hasAttribute('data-painted-sky')).toBe(false);
    }
  });

  it('hangs a sky in three lights and a painting in one, whatever the theme', () => {
    const root = document.documentElement;
    applyUiSettingsToRoot(root, { theme: 'dracula', backdrop: 'coast/oil' });
    expect(root.hasAttribute('data-ui-wall')).toBe(true);
    expect(root.style.getPropertyValue('--wall-day')).toBe('url("/skies/coast/oil-day.webp")');
    expect(root.style.getPropertyValue('--wall-golden')).toBe('url("/skies/coast/oil.webp")');
    expect(root.style.getPropertyValue('--wall-night')).toBe('url("/skies/coast/oil-night.webp")');
    applyUiSettingsToRoot(root, { theme: 'light', backdrop: 'great-wave' });
    expect(root.style.getPropertyValue('--wall-night')).toBe('url("/walls/great-wave.webp")');
    applyUiSettingsToRoot(root, { theme: 'light', backdrop: 'nowhere' });
    expect(root.hasAttribute('data-ui-wall')).toBe(false);
    expect(root.style.getPropertyValue('--wall-day')).toBe('');
  });

  it('opens a reader who has saved nothing on Omarchy with Winding road and respects a saved wall', () => {
    expect(DEFAULT_UI_SETTINGS).toMatchObject({ theme: 'omarchy', backdrop: 'road/base' });
    expect(loadUiSettingsFromStorage()).toMatchObject({ theme: 'omarchy', backdrop: 'road/base' });
    applyUiSettingsToRoot(document.documentElement, loadUiSettingsFromStorage());
    expect(document.documentElement.style.getPropertyValue('--wall-night')).toContain('/skies/road/base-night.webp');
    expect(normalizeUiSettings({ theme: 'light' })).toMatchObject({ theme: 'light', backdrop: '' });
    expect(normalizeUiSettings({ theme: 'auto', backdrop: '' })).toMatchObject({ theme: 'auto', backdrop: '' });
    expect(THEME_OPTIONS.map((option) => option.value)).toEqual([
      'auto', 'light', 'dark', 'tokyo-midnight',
      'tokyo-night', 'catppuccin', 'dracula', 'nord', 'gruvbox-dark',
      'rose-pine', 'everforest', 'monokai', 'solarized-dark', 'solarized-light',
      'omarchy'
    ]);
    expect(THEME_OPTIONS.find((option) => option.value === 'tokyo-midnight').label).toBe('Tokyo Midnight');
  });

  it('resolveActiveTheme returns explicit values verbatim', () => {
    expect(resolveActiveTheme('light')).toBe('light');
    expect(resolveActiveTheme('dark')).toBe('dark');
    expect(resolveActiveTheme('tokyo-midnight')).toBe('tokyo-midnight');
  });

  it('resolveActiveTheme honors a stub mediaQuery for auto', () => {
    expect(resolveActiveTheme('auto', { matches: false })).toBe('light');
    expect(resolveActiveTheme('auto', { matches: true })).toBe('dark');
  });

  it('resolveActiveTheme falls back through window.matchMedia when no stub', () => {
    const original = window.matchMedia;
    window.matchMedia = jest.fn().mockReturnValue({ matches: true });
    expect(resolveActiveTheme('auto')).toBe('dark');
    window.matchMedia = jest.fn().mockReturnValue({ matches: false });
    expect(resolveActiveTheme('auto')).toBe('light');
    window.matchMedia = original;
  });

  it('applyUiSettingsToRoot exposes both resolved theme and the user preference', () => {
    window.matchMedia = jest.fn().mockReturnValue({ matches: true });
    applyUiSettingsToRoot(document.documentElement, {
      ...DEFAULT_UI_SETTINGS,
      theme: 'auto'
    });
    expect(document.documentElement.getAttribute('data-ui-theme')).toBe('dark');
    expect(document.documentElement.getAttribute('data-ui-theme-pref')).toBe('auto');

    applyUiSettingsToRoot(document.documentElement, {
      ...DEFAULT_UI_SETTINGS,
      theme: 'light'
    });
    expect(document.documentElement.getAttribute('data-ui-theme')).toBe('light');
    expect(document.documentElement.getAttribute('data-ui-theme-pref')).toBe('light');
    expect(document.documentElement.getAttribute('data-ui-scheme')).toBe('light');
  });

  it('wears the desktop colours Omarchy sent, light or dark, and only the ones it knows', () => {
    window.matchMedia = jest.fn().mockReturnValue({ matches: false });
    window.history.replaceState({}, '', '/library?scope=later#omarchy-colors&background=%23f2e9e1&foreground=575279&accent=286983&color1=nope&script=1');
    takeOmarchyColors();
    expect(window.location.hash).toBe('');
    expect(window.location.search).toBe('?scope=later');
    applyUiSettingsToRoot(document.documentElement, { ...DEFAULT_UI_SETTINGS, theme: 'omarchy' });
    const root = document.documentElement;
    expect(root.getAttribute('data-ui-theme')).toBe('omarchy');
    expect(root.getAttribute('data-ui-scheme')).toBe('light');
    expect(root.style.getPropertyValue('--omarchy-background')).toBe('#f2e9e1');
    expect(root.style.getPropertyValue('--omarchy-accent')).toBe('#286983');
    expect(root.style.getPropertyValue('--omarchy-color1')).toBe('');
    expect(root.style.getPropertyValue('--omarchy-script')).toBe('');
    expect(colorsFromHash('#sources')).toBeNull();
    expect(colorsFromHash('#omarchy-colors&background=1a1b26')).toEqual({ background: '#1a1b26', scheme: 'dark', clear: false });
  });

  it('uses the desktop only in a window launched with a valid clear palette', () => {
    window.matchMedia = jest.fn().mockReturnValue({ matches: false });
    const root = document.documentElement;
    const launch = (hash) => {
      window.history.replaceState({}, '', '/library' + hash);
      takeOmarchyColors();
      applyUiSettingsToRoot(root, { ...DEFAULT_UI_SETTINGS, backdrop: '' });
    };
    launch('#omarchy-colors&window=clear&background=invalid');
    expect(root.hasAttribute('data-ui-wall')).toBe(false);
    launch('#omarchy-colors&window=clear&background=1a1b26');
    expect(root.dataset.uiWall).toBe('desktop');
    expect(root.dataset.uiTheme).toBe('omarchy');
    expect(JSON.parse(localStorage.getItem('omarchy-colors.v1'))).not.toHaveProperty('clear');
    launch('');
    expect(root.dataset.uiWall).toBe('desktop');
    for (const backdrop of ['great-wave', 'coast/oil']) {
      applyUiSettingsToRoot(root, { ...DEFAULT_UI_SETTINGS, backdrop });
      expect(root.dataset.uiWall).toBe('');
      expect(root.style.getPropertyValue('--wall-day')).toContain('url(');
    }
    launch('');
    expect(root.dataset.uiWall).toBe('desktop');
    expect(root.style.getPropertyValue('--wall-day')).toBe('');
    launch('#omarchy-colors&background=1a1b26');
    expect(root.hasAttribute('data-ui-wall')).toBe(false);
  });

  it('persists Tokyo Midnight and keeps stored light and dark preferences', () => {
    persistUiSettingsToStorage({ ...DEFAULT_UI_SETTINGS, theme: 'tokyo-midnight' });
    expect(loadUiSettingsFromStorage().theme).toBe('tokyo-midnight');

    persistUiSettingsToStorage({ ...DEFAULT_UI_SETTINGS, theme: 'dark' });
    expect(loadUiSettingsFromStorage().theme).toBe('dark');

    persistUiSettingsToStorage({ ...DEFAULT_UI_SETTINGS, theme: 'light' });
    expect(loadUiSettingsFromStorage().theme).toBe('light');

    persistUiSettingsToStorage({ ...DEFAULT_UI_SETTINGS, theme: 'not-a-theme' });
    expect(loadUiSettingsFromStorage().theme).toBe('omarchy');
  });

  it('keeps Tokyo Midnight when the OS color scheme changes', () => {
    expect(resolveActiveTheme('tokyo-midnight', { matches: true })).toBe('tokyo-midnight');
    expect(resolveActiveTheme('tokyo-midnight', { matches: false })).toBe('tokyo-midnight');
    expect(resolveActiveTheme('auto', { matches: true })).toBe('dark');
    expect(resolveActiveTheme('auto', { matches: false })).toBe('light');
  });

  it('applies Tokyo Midnight without clearing an in-progress draft', () => {
    window.matchMedia = jest.fn().mockReturnValue({ matches: false });
    document.body.innerHTML = '<textarea id="draft">a sentence in progress</textarea>';
    applyUiSettingsToRoot(document.documentElement, {
      ...DEFAULT_UI_SETTINGS,
      theme: 'tokyo-midnight'
    });
    expect(document.getElementById('draft').value).toBe('a sentence in progress');
    expect(document.documentElement.getAttribute('data-ui-theme')).toBe('tokyo-midnight');
    expect(document.documentElement.getAttribute('data-ui-theme-pref')).toBe('tokyo-midnight');
    expect(document.documentElement.getAttribute('data-ui-scheme')).toBe('dark');
    document.body.innerHTML = '';
  });
});
