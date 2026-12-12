export const SETTINGS_SECTIONS = Object.freeze({
  account: { id: 'account', label: 'Account' },
  appearance: { id: 'appearance', label: 'Appearance' },
  delivery: { id: 'delivery', label: 'Delivery' },
  data: { id: 'data', label: 'Your data' },
  advanced: { id: 'advanced', label: 'Advanced' }
});

export const SETTINGS_REGISTRY = Object.freeze([
  {
    id: 'password',
    section: 'account',
    title: 'Change your password',
    description: 'Give the current one and a new one.',
    keywords: 'password change reset account security login',
    focusId: 'account-password'
  },
  {
    id: 'close-account',
    section: 'account',
    title: 'Close your account',
    description: 'End access everywhere and have your data erased.',
    keywords: 'delete close remove account erase leave cancel',
    focusId: 'account-close'
  },
  {
    id: 'reading-size',
    section: 'appearance',
    title: 'Reading size',
    description: 'Make article and note text easier to read.',
    keywords: 'text type typography small tiny font bigger large reading',
    focusId: 'reading-size'
  },
  {
    id: 'list-spacing',
    section: 'appearance',
    title: 'List spacing',
    description: 'Choose comfortable or compact lists.',
    keywords: 'density space compact comfortable rows crowded',
    focusId: 'list-spacing'
  },
  {
    id: 'theme',
    section: 'appearance',
    title: 'Theme and background',
    description: 'Choose a theme and preview skies and paintings behind your page.',
    keywords: 'theme light dark night bright auto system tokyo midnight omarchy wall painting style background wallpaper sky skies landscape backdrop',
    focusId: 'theme'
  },
  {
    id: 'motion',
    section: 'appearance',
    title: 'Motion',
    description: 'Follow the device or choose less motion.',
    keywords: 'animation motion moving wiggle reduce dizzy',
    focusId: 'motion'
  },
  {
    id: 'email',
    section: 'delivery',
    title: 'Morning paper by email',
    description: 'Recipient, local hour and time zone.',
    keywords: 'email mail paper morning schedule timezone delivery',
    focusId: 'delivery-email'
  },
  {
    id: 'export',
    section: 'data',
    title: 'Export your data',
    description: 'Everything as one file, or a copy to read anywhere.',
    keywords: 'export backup download json pdf data copy archive',
    focusId: 'export-json'
  },
  {
    id: 'diagnostics',
    section: 'advanced',
    title: 'Diagnostics',
    description: 'A small report with no secrets or reading contents.',
    keywords: 'support debug failure report diagnostics',
    focusId: 'settings-diagnostics'
  },
  {
    id: 'connections',
    section: 'connections',
    title: 'Agent access is in Connections',
    description: 'Agents and imports you’ve connected.',
    keywords: 'agent token mcp permission access integration connect',
    externalPath: '/connections'
  },
  {
    id: 'help',
    section: 'help',
    title: 'Help and shortcuts',
    description: 'What each room is for, and the keys.',
    keywords: 'help onboarding tour shortcut keyboard',
    externalPath: '/how-to-use'
  }
]);

export const searchSettingsRegistry = (query = '') => {
  const words = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return SETTINGS_REGISTRY.filter((entry) => {
    const haystack = `${entry.title} ${entry.description} ${entry.keywords}`.toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
};

export const buildSettingsPaletteRows = () => SETTINGS_REGISTRY
  .filter((entry) => entry.section !== 'help' && entry.section !== 'connections')
  .map((entry) => ({
    id: `settings.${entry.id}`,
    label: entry.title,
    hint: SETTINGS_SECTIONS[entry.section]?.label || entry.section,
    path: `/settings?section=${entry.section}&focus=${entry.focusId || entry.id}`,
    kind: 'settings'
  }));

export const parseSettingsLocation = (search = '', hash = '') => {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const section = params.get('section') || (hash ? hash.replace(/^#/, '') : 'appearance');
  const focus = params.get('focus') || '';
  const safeSection = SETTINGS_SECTIONS[section] ? section : 'appearance';
  return { section: safeSection, focus };
};
