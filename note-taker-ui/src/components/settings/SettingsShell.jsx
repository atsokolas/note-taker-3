import React from 'react';
import { Link } from 'react-router-dom';
import { SETTINGS_SECTIONS, searchSettingsRegistry } from '../../settings/settingsRegistry';
import { PageHeader } from '../ui';

/* Every section reads the same way: a title and one line, then ruled blocks,
   each with a heading, a sentence and its controls. */
export const SettingsSection = ({ title, lede, children, ...rest }) => (
  <section {...rest}>
    <header className="settings-redesign__pagehead">
      <h2>{title}</h2>
      {lede ? <p className="settings-redesign__help">{lede}</p> : null}
    </header>
    {children}
  </section>
);

export const SettingsBlock = ({ as: Tag = 'div', title, help, children, ...rest }) => (
  <Tag className="settings-block" {...rest}>
    {title ? <h3>{title}</h3> : null}
    {help ? <p className="settings-redesign__help">{help}</p> : null}
    {children}
  </Tag>
);

// Where a match lives, said before what it does: "Account. Give the current one…"
const whereAndWhat = entry => [SETTINGS_SECTIONS[entry.section]?.label, entry.description].filter(Boolean).join('. ');

const SettingsShell = ({
  section,
  onSectionChange,
  searchQuery,
  onSearchQueryChange,
  onSearchSelect,
  children
}) => {
  const results = searchQuery ? searchSettingsRegistry(searchQuery) : [];

  return (
    <div className="settings-redesign__shell">
      <aside className="settings-redesign__sidebar">
        <PageHeader title="Settings" />
        <input
          className="settings-redesign__search"
          type="search"
          placeholder="Find a setting"
          aria-label="Find a setting"
          value={searchQuery}
          onChange={(event) => onSearchQueryChange(event.target.value)}
        />
        <nav className="settings-redesign__nav" aria-label="Settings sections">
          {Object.values(SETTINGS_SECTIONS).map((item) => (
            <button
              key={item.id}
              type="button"
              className={section === item.id && !searchQuery ? 'is-active' : ''}
              aria-current={section === item.id && !searchQuery ? 'page' : undefined}
              onClick={() => onSectionChange(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>
        <nav className="settings-redesign__sidelinks" aria-label="Elsewhere">
          <Link to="/connections">Connections</Link>
          <Link to="/how-to-use">Help</Link>
        </nav>
      </aside>
      <main className="settings-redesign__main">
        {searchQuery ? (
          <SettingsSection
            title="Find a setting"
            lede={results.length
              ? `${results.length} ${results.length === 1 ? 'match' : 'matches'} for “${searchQuery}”.`
              : `Nothing matches “${searchQuery}”. Try text, email, export or agent.`}
          >
            {results.map((entry) => (
              <button key={entry.id} type="button" className="settings-block settings-redesign__result" onClick={() => onSearchSelect(entry)}>
                <h3>{entry.title}</h3>
                <p className="settings-redesign__help">{whereAndWhat(entry)}</p>
              </button>
            ))}
            <div className="settings-block">
              <button type="button" className="settings-redesign__link" onClick={() => onSearchQueryChange('')}>
                Back to {SETTINGS_SECTIONS[section]?.label}
              </button>
            </div>
          </SettingsSection>
        ) : children}
      </main>
    </div>
  );
};

export default SettingsShell;
