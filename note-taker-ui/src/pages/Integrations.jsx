import React, { lazy, Suspense, useEffect, useState } from 'react';
import { Page, PageHeader } from '../components/ui';
import { getMorningPaperSettings } from '../api/dailyLoop';
import ConnectionsActivity from '../components/integrations/ConnectionsActivity';
import ConnectionsAgents from '../components/integrations/ConnectionsAgents';
import useAgentTokens from '../hooks/integrations/useAgentTokens';
import DataIntegrations from './DataIntegrations';
import ExtensionCaptureCard from '../onboarding/ExtensionCaptureCard';
import { useFirstContent } from '../navigation/firstContent';
import useDocumentTitle from '../hooks/useDocumentTitle';

const ConnectionsDeveloperTools = lazy(() => import('../components/integrations/ConnectionsDeveloperTools'));

/* Email-in, said once and quietly: the reader's own address to forward to.
   Absent until email-in is configured. */
const ForwardingLine = () => {
  const [address, setAddress] = useState('');
  useEffect(() => {
    let live = true;
    getMorningPaperSettings().then(value => { if (live) setAddress(value?.inboundAddress || ''); }).catch(() => {});
    return () => { live = false; };
  }, []);
  if (!address) return null;
  return (
    <p className="connections-forwarding">
      Forward newsletters to <strong>{address}</strong>. The address is yours alone, so keep it to your own mail filters.
    </p>
  );
};

const Integrations = () => {
  useDocumentTitle('Connections');
  useFirstContent(true);
  // #queue is the agents tab with the handoff queue open under Advanced.
  const [developerPanel, setDeveloperPanel] = useState(() => window.location.hash === '#queue' ? 'open' : 'unopened');
  const [activeTab, setActiveTab] = useState(() => {
    const hash = String(window.location.hash || '').replace(/^#/, '');
    if (hash === 'queue') return 'agents';
    return ['agents', 'activity'].includes(hash) ? hash : 'sources';
  });

  const agentTokensModel = useAgentTokens();
  const agentsVisible = activeTab === 'agents';
  const developerStarted = developerPanel !== 'unopened';
  const developerOpen = developerPanel === 'open';

  useEffect(() => {
    const syncTabFromHash = () => {
      const hash = String(window.location.hash || '').replace(/^#/, '');
      if (hash === 'queue') {
        setActiveTab('agents');
        setDeveloperPanel('open');
      } else if (['sources', 'agents', 'activity'].includes(hash)) setActiveTab(hash);
      else if (['readwise', 'notion', 'evernote', 'files', 'capture'].includes(hash)) setActiveTab('sources');
    };
    window.addEventListener('hashchange', syncTabFromHash);
    window.addEventListener('popstate', syncTabFromHash);
    return () => {
      window.removeEventListener('hashchange', syncTabFromHash);
      window.removeEventListener('popstate', syncTabFromHash);
    };
  }, []);

  const selectTab = (tab) => {
    setActiveTab(tab);
    const next = `${window.location.pathname}${window.location.search}#${tab}`;
    window.history.pushState({}, '', next);
  };

  return (
    <Page className="settings-page integrations-page connections-hub">
      <PageHeader title="Connections" lede="Bring your reading in. Choose who can work with it." />

      <div className="connections-tabs" role="tablist" aria-label="Connections views">
        {[
          ['sources', 'Sources', ''],
          ['agents', 'Agents', agentTokensModel.sortedTokens?.length || ''],
          ['activity', 'Activity', '']
        ].map(([id, label, count]) => (
          <button
            key={id}
            id={`connections-tab-${id}`}
            type="button"
            role="tab"
            aria-controls={`connections-panel-${id}`}
            aria-selected={activeTab === id}
            tabIndex={activeTab === id ? 0 : -1}
            className={activeTab === id ? 'is-active' : ''}
            onClick={() => selectTab(id)}
          >
            {label}{count !== '' ? <small>{count}</small> : null}
          </button>
        ))}
      </div>

      <div
        id={`connections-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`connections-tab-${activeTab}`}
        className="connections-tab-panel"
      >
        {activeTab === 'sources' ? (
          <section id="sources" aria-label="Sources">
            <DataIntegrations />
            <ForwardingLine />
            <details id="capture" className="connections-fold connections-capture">
              <summary>
                <span>
                  <strong>Browser saver</strong>
                  <small>A page or passage, while you read.</small>
                </span>
                <em>Check setup</em>
              </summary>
              <ExtensionCaptureCard heading="Browser saver" />
            </details>
          </section>
        ) : null}

        {agentsVisible || developerStarted ? (
          <section id="agents" aria-label="Agents" hidden={!agentsVisible}>
            {agentsVisible ? <ConnectionsAgents tokenModel={agentTokensModel} /> : null}

            <details
              id="advanced"
              className="integrations-advanced-details connections-advanced"
              open={developerOpen}
              onToggle={(event) => setDeveloperPanel(event.currentTarget.open ? 'open' : 'closed')}
            >
              <summary>
                <span>
                  <strong>For developers</strong>
                  <em>MCP setup, task links, bridges and agent queues.</em>
                </span>
                <b>{developerOpen ? 'Hide' : 'Show'}</b>
              </summary>
              {developerStarted ? (
                <Suspense fallback={<p className="muted" role="status">Loading developer tools…</p>}>
                  <ConnectionsDeveloperTools visible={agentsVisible && developerOpen} />
                </Suspense>
              ) : null}
            </details>
          </section>
        ) : null}

        {activeTab === 'activity' ? (
          <ConnectionsActivity tokens={agentTokensModel.sortedTokens} />
        ) : null}
      </div>
    </Page>
  );
};

export default Integrations;
