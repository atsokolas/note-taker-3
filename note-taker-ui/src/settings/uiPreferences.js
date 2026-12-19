import { applySemanticThemeSnapshot, buildSemanticThemeSnapshot } from './semanticTheme';
import { THEME_CATALOG } from './themeCatalog';
import { backdropById } from './backdrops';
import { applyOmarchyColors, hasDesktopBackground, loadOmarchyColors } from './omarchyColors';

export const UI_SETTINGS_STORAGE_KEY = 'ui-settings.v1';

// Match first paint and the account defaults. Stored themes and walls take precedence.
export const DEFAULT_UI_SETTINGS = {
  typographyScale: 'default',
  density: 'comfortable',
  theme: 'omarchy',
  motion: 'system',
  backdrop: 'road/base'
};

const TYPOGRAPHY_VALUES = new Set(['small', 'default', 'large']);
const DENSITY_VALUES = new Set(['comfortable', 'compact']);
const MOTION_VALUES = new Set(['system', 'reduced']);

// 'auto' tracks the OS between Light and Dark. Every named theme is explicit
// and does not follow prefers-color-scheme. Unknown stored values fall back to
// the default; existing values stay.
export const THEME_OPTIONS = [
  { value: 'auto', label: 'System', shortLabel: 'System' },
  ...THEME_CATALOG.map(({ id, label }) => ({ value: id, label, shortLabel: label }))
];
export const THEME_VALUES = new Set(THEME_OPTIONS.map((option) => option.value));

export const MOTION_OPTIONS = [
  { value: 'system', label: 'Follow device' },
  { value: 'reduced', label: 'Less motion' }
];

const normalizeOption = (value, allowedValues, fallbackValue) => {
  const candidate = String(value || '').trim().toLowerCase();
  if (allowedValues.has(candidate)) return candidate;
  return fallbackValue;
};

export const normalizeUiSettings = (input = {}) => ({
  typographyScale: normalizeOption(input.typographyScale, TYPOGRAPHY_VALUES, DEFAULT_UI_SETTINGS.typographyScale),
  density: normalizeOption(input.density, DENSITY_VALUES, DEFAULT_UI_SETTINGS.density),
  theme: normalizeOption(input.theme, THEME_VALUES, DEFAULT_UI_SETTINGS.theme),
  motion: normalizeOption(input.motion, MOTION_VALUES, DEFAULT_UI_SETTINGS.motion),
  backdrop: backdropById(input.backdrop) ? input.backdrop : ''
});

export const effectiveReducedMotion = (motionPreference, mediaQuery) => {
  const pref = normalizeOption(motionPreference, MOTION_VALUES, DEFAULT_UI_SETTINGS.motion);
  if (pref === 'reduced') return true;
  if (mediaQuery && typeof mediaQuery.matches === 'boolean') return mediaQuery.matches;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
  return false;
};

export const persistUiSettingsToStorage = (settings, storage = window.localStorage) => {
  try {
    storage.setItem(UI_SETTINGS_STORAGE_KEY, JSON.stringify(normalizeUiSettings(settings)));
  } catch (error) {
    console.warn('Unable to persist UI settings:', error?.message || error);
  }
};

export const loadUiSettingsFromStorage = (storage = window.localStorage) => {
  try {
    const raw = storage.getItem(UI_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_UI_SETTINGS };
    return normalizeUiSettings(JSON.parse(raw));
  } catch (error) {
    return { ...DEFAULT_UI_SETTINGS };
  }
};

/**
 * resolveActiveTheme — given the user's preference, resolve the concrete
 * theme attribute that should land on <html>. 'auto' tracks the OS via the
 * standard prefers-color-scheme media query.
 */
export const resolveActiveTheme = (preferredTheme, mediaQuery) => {
  const pref = THEME_VALUES.has(preferredTheme) ? preferredTheme : DEFAULT_UI_SETTINGS.theme;
  if (pref !== 'auto') return pref;
  // auto: defer to OS. Tests can pass a stub mediaQuery.
  if (mediaQuery && typeof mediaQuery.matches === 'boolean') {
    return mediaQuery.matches ? 'dark' : 'light';
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
};

export const applyUiSettingsToRoot = (root, settings) => {
  if (!root) return normalizeUiSettings(settings);
  const normalized = normalizeUiSettings(settings);
  const activeTheme = resolveActiveTheme(normalized.theme);

  applySemanticThemeSnapshot(root, buildSemanticThemeSnapshot({
    activeTheme,
    preferredTheme: normalized.theme,
    density: normalized.density,
    typographyScale: normalized.typographyScale
  }));
  const omarchy = loadOmarchyColors();
  applyOmarchyColors(root, omarchy);
  if (activeTheme === 'omarchy') root.setAttribute('data-ui-scheme', omarchy.scheme);

  // The wall around the page: one picture for each light of the day. Where the
  // window paints the desktop's background (the Noeis app for Omarchy), a
  // plain wall is left clear for it.
  const backdrop = backdropById(normalized.backdrop);
  if (backdrop?.style === 'base') root.setAttribute('data-painted-sky', backdrop.landscape);
  else root.removeAttribute('data-painted-sky');
  if (backdrop) root.setAttribute('data-ui-wall', '');
  else if (hasDesktopBackground()) root.setAttribute('data-ui-wall', 'desktop');
  else root.removeAttribute('data-ui-wall');
  if (backdrop?.landscape) root.setAttribute('data-ui-sky', '');
  else root.removeAttribute('data-ui-sky');
  ['day', 'golden', 'night', 'rain', 'snow'].forEach((light) => {
    const src = backdrop?.light[light];
    if (src) root.style.setProperty(`--wall-${light}`, `url("${src}")`);
    else root.style.removeProperty(`--wall-${light}`);
  });

  const reducedMotion = effectiveReducedMotion(normalized.motion);
  root.setAttribute('data-ui-motion', reducedMotion ? 'reduced' : 'system');
  if (typeof document !== 'undefined' && document.body) {
    document.body.classList.toggle('noeis-reduced-motion', reducedMotion);
  }

  return normalized;
};
