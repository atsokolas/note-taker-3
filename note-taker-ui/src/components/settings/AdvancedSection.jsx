import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { resetTourState } from '../../api/tourApi';
import { scopedKey } from '../../utils/browserScope';
import { TOUR_CACHE_KEY } from '../../tour/tourConfig';
import SystemInventoryCard from './SystemInventoryCard';
import { Button, Card } from '../ui';
import { SettingsBlock, SettingsSection } from './SettingsShell';
import { buildSettingsDiagnosticReport } from '../../settings/settingsDiagnostics';
import { getAccount } from '../../api/account';

const AdvancedSection = ({ uiSettings = {}, section = 'advanced' }) => {
  const [diagnosticOpen, setDiagnosticOpen] = useState(false);
  const [copyStatus, setCopyStatus] = useState('');
  const [status, setStatus] = useState('');
  /* Operator tools are for the admin list only; a reader never sees them. */
  const [admin, setAdmin] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getAccount().then(account => { if (!cancelled) setAdmin(Boolean(account?.admin)); }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const diagnosticReport = buildSettingsDiagnosticReport({
    section,
    uiSettings,
    saveStage: 'idle'
  });

  const copyDiagnostic = async () => {
    const text = JSON.stringify(diagnosticReport, null, 2);
    try {
      await navigator.clipboard.writeText(text);
      setCopyStatus('Copied. Paste it into your email to support.');
    } catch (_error) {
      setCopyStatus('Clipboard unavailable. Select the report below.');
    }
  };

  return (
    <SettingsSection title="Advanced" lede="Rarely needed.">
      <SettingsBlock id="settings-diagnostics" title="Diagnostics" help="A small report for support, with no reading text and no passwords in it.">
        <Button onClick={() => setDiagnosticOpen(true)}>Review the report</Button>
      </SettingsBlock>

      <SettingsBlock title="The guide" help="Walk through Noeis again. Nothing you have written or brought in changes.">
        <Button
          onClick={async () => {
            try {
              await resetTourState();
            } catch (error) {
              console.error('Failed to reset tour state:', error);
            }
            localStorage.removeItem(scopedKey(TOUR_CACHE_KEY));
            setStatus('The guide starts again next time you open a room.');
          }}
        >
          Show the guide again
        </Button>
        {status ? <p className="settings-redesign__receipt" role="status">{status}</p> : null}
      </SettingsBlock>

      {admin ? (
        <SettingsBlock title="Running Noeis" help="For the people who run it. Readers never see this.">
          <div className="settings-block__actions">
            <Link to="/marketing-analytics" className="settings-redesign__link">Marketing analytics</Link>
            <Link to="/search-console-opportunities" className="settings-redesign__link">Search Console</Link>
          </div>
          <SystemInventoryCard Card={Card} theme={uiSettings.theme} />
        </SettingsBlock>
      ) : null}

      {diagnosticOpen ? (
        <dialog className="settings-redesign__dialog" open aria-labelledby="diagnostic-title">
          <h2 id="diagnostic-title">Diagnostic report</h2>
          <pre>{JSON.stringify(diagnosticReport, null, 2)}</pre>
          <div className="settings-block__actions">
            <Button onClick={copyDiagnostic}>Copy the report</Button>
            <Button variant="quiet" onClick={() => setDiagnosticOpen(false)}>Close</Button>
          </div>
          {copyStatus ? <p className="settings-redesign__help" role="status">{copyStatus}</p> : null}
        </dialog>
      ) : null}
    </SettingsSection>
  );
};

export default AdvancedSection;
