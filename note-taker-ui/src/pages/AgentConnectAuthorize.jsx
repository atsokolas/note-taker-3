import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { approveAgentConnectSession, getAgentConnectApprovalSession } from '../api/agent';
import { Button, Page, PageHeader } from '../components/ui';
import { timeOf } from '../components/handoff/HandOff';
import ConnectionRecovery, { AGENT_CONNECTIONS, connectionExpired, connectionLoadProblem } from '../components/connections/ConnectionRecovery';

const SCOPE_LABELS = {
  read: 'Read and search everything you have saved and written',
  capture: 'Save links, files, text and passages to your Library, see your Nightstand, remember where you stopped reading, and ink or strike what a source added',
  'agent-write': 'Save notes, file research to Editions and draft wiki pages',
  work: 'Open Work: its notes, follow-ups, folders and projects'
};

const AgentConnectAuthorize = ({ searchOverride = '' }) => {
  const location = useLocation();
  const sessionId = new URLSearchParams(searchOverride || location.search).get('session') || '';
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(Boolean(sessionId));
  const [error, setError] = useState('');
  const [problem, setProblem] = useState('');
  const [approving, setApproving] = useState(false);
  const [code, setCode] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setSession(null);
    setError('');
    setProblem('');
    setCode('');
    const load = async () => {
      if (!sessionId) {
        setProblem('missing');
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const data = await getAgentConnectApprovalSession(sessionId);
        if (!cancelled) {
          if (data.session) setSession(data.session);
          else setProblem('unavailable');
        }
      } catch (err) {
        if (!cancelled) setProblem(connectionLoadProblem(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [sessionId, reload]);

  const status = session?.status;
  const expired = status === 'expired' || (status === 'pending' && connectionExpired(session?.expiresAt));
  const recovery = problem || (expired ? 'expired' : session && status !== 'pending' && status !== 'approved' ? 'unavailable' : '');
  const canApprove = Boolean(sessionId && code.trim() && status === 'pending' && !approving && !recovery);

  const handleApprove = async () => {
    if (!canApprove) return;
    if (connectionExpired(session.expiresAt)) {
      setProblem('expired');
      return;
    }
    setApproving(true);
    setError('');
    try {
      const data = await approveAgentConnectSession(sessionId, {
        deviceCode: code
      });
      if (data.session) setSession(data.session);
      else setProblem('unconfirmed');
    } catch (err) {
      const response = err?.response;
      if (response?.status === 409 && response.data?.session) {
        setSession(response.data.session);
      } else if (response?.status === 404 || response?.status === 409) {
        setProblem('unavailable');
      } else if (!response || response.status >= 500) {
        setProblem('unconfirmed');
      } else {
        setError(response?.data?.error || 'That did not go through. Try again.');
      }
    } finally {
      setApproving(false);
    }
  };

  const expiresAt = session?.expiresAt ? new Date(session.expiresAt) : null;
  const expiryLabel = expiresAt && !Number.isNaN(expiresAt.getTime())
    ? `At ${timeOf(expiresAt)}`
    : 'Not said';

  return (
    <Page className="settings-page agent-connect-authorize-page connections-approval-page">
      <PageHeader
        title={recovery ? 'Connect an agent' : 'Is this the request you started?'}
        lede={recovery ? undefined : 'Approve only if you just asked an agent to connect. Type the code it shows you.'}
      />

      <section className="agent-connect-authorize-card connections-approval-card">
        {loading ? (
          <p className="muted" role="status">Opening the request…</p>
        ) : recovery ? (
          <ConnectionRecovery problem={recovery} from="agent" onRetry={() => setReload(value => value + 1)} />
        ) : session ? (
          <>
            <div className="connections-approval-card__account">
              <div>
                <h2>{session?.label || 'An agent'}</h2>
                <p>{session?.runtimeLabel || 'Agent'}, as it describes itself</p>
              </div>
            </div>

            {status === 'pending' ? (
              <label className="agent-connect-authorize-card__code">
                <span>The code your agent shows</span>
                <input value={code} onChange={event => setCode(event.target.value)} placeholder="ABCD-1234" autoComplete="off" spellCheck={false} />
              </label>
            ) : null}

            <dl className="connections-approval-facts">
              <div>
                <dt>Connects to</dt>
                <dd>{session?.requestedApiUrl || 'Noeis'}</dd>
              </div>
              <div>
                <dt>Request expires</dt>
                <dd>{expiryLabel}</dd>
              </div>
            </dl>

            <div className="agent-connect-authorize-card__scope-list">
              <h3>It asks to</h3>
              <ul>
                {(session?.scopes || []).map((scope) => <li key={scope}>{SCOPE_LABELS[scope] || scope}</li>)}
              </ul>
            </div>

            {status === 'approved' ? (
              <div className="agent-connect-authorize-card__success" role="status">
                <strong>Approved.</strong>
                <p className="muted small">Go back to the agent. It finishes connecting on its own, and shows as working in Connections once it has.</p>
              </div>
            ) : (
              <>
                {error ? <p className="form-error" role="alert">{error}</p> : null}
                <div className="settings-actions">
                  <Button
                    variant="primary"
                    onClick={handleApprove}
                    disabled={!canApprove}
                  >
                    {approving ? 'Approving…' : 'Approve'}
                  </Button>
                  <Link to={AGENT_CONNECTIONS}>Not now</Link>
                </div>
              </>
            )}
          </>
        ) : null}
      </section>
    </Page>
  );
};

export default AgentConnectAuthorize;
