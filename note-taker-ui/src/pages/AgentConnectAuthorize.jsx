import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { approveAgentConnectSession, getAgentConnectApprovalSession } from '../api/agent';
import { Button, Page, PageHeader } from '../components/ui';
import { timeOf } from '../components/handoff/HandOff';
import ConnectionRecovery, { AGENT_CONNECTIONS, connectionExpired, connectionLoadProblem } from '../components/connections/ConnectionRecovery';

const SCOPE_LABELS = {
  read: 'Read and search everything you have saved and written',
  capture: 'Save links, files, text and passages to your Library, see Reading now and Up next, remember where you stopped reading, and ink or strike what a source added',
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
  const [codeMismatch, setCodeMismatch] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setSession(null);
    setError('');
    setProblem('');
    setCode('');
    setCodeMismatch(false);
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
  const agentName = session?.label || 'An agent';
  const canApprove = Boolean(sessionId && /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code) && status === 'pending' && !approving && !recovery);

  const handleApprove = async () => {
    if (!canApprove) return;
    if (connectionExpired(session.expiresAt)) {
      setProblem('expired');
      return;
    }
    setApproving(true);
    setError('');
    setCodeMismatch(false);
    try {
      const data = await approveAgentConnectSession(sessionId, {
        deviceCode: code
      });
      if (data.session) setSession(current => ({ ...current, ...data.session }));
      else setProblem('unconfirmed');
    } catch (err) {
      const response = err?.response;
      if (response?.status === 409 && response.data?.session) {
        setSession(current => ({ ...current, ...response.data.session }));
      } else if (response?.status === 404 || response?.status === 409) {
        setProblem('unavailable');
      } else if (response?.status === 403 && response.data?.error === 'That is not the code your agent shows.') {
        setCodeMismatch(true);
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
        title={recovery || !session ? 'Connect an agent' : `Connect ${agentName}`}
        lede={!recovery && session && status === 'pending' ? `Enter the code shown in the terminal where you started ${agentName}.` : undefined}
      />

      <section className="agent-connect-authorize-card connections-approval-card">
        {loading ? (
          <p className="muted" role="status">Opening the request…</p>
        ) : recovery ? (
          <ConnectionRecovery problem={recovery} from="agent" onRetry={() => setReload(value => value + 1)} />
        ) : session ? (
          <>
            {status === 'pending' ? (
              <div className="agent-connect-authorize-card__code">
                <label htmlFor="agent-code">Agent code</label>
                <input
                  id="agent-code"
                  value={code}
                  onChange={event => {
                    const value = event.target.value.toUpperCase();
                    setCode(/^[A-Z0-9]{8}$/.test(value) ? `${value.slice(0, 4)}-${value.slice(4)}` : value);
                    setCodeMismatch(false);
                  }}
                  placeholder="YHK4-J84A"
                  autoComplete="off"
                  spellCheck={false}
                  aria-describedby={codeMismatch ? 'agent-code-error agent-code-helper' : 'agent-code-helper'}
                  aria-invalid={codeMismatch || undefined}
                />
                {codeMismatch ? <p id="agent-code-error" className="form-error" role="alert">That code doesn't match. Check your terminal and try again.</p> : null}
                <p id="agent-code-helper">Type or paste the code from your terminal.</p>
              </div>
            ) : null}

            <dl className="connections-approval-facts">
              <div>
                <dt>Connecting agent</dt>
                <dd>{agentName} <span className="muted">({session?.runtimeLabel || 'Agent'}, as it describes itself)</span></dd>
              </div>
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
              <h3>{agentName} asks to</h3>
              <ul>
                {(session?.scopes || []).map((scope) => <li key={scope}>{SCOPE_LABELS[scope] || scope}</li>)}
              </ul>
            </div>

            {status === 'approved' ? (
              <div className="agent-connect-authorize-card__success" role="status">
                <p>{agentName} approved. Return to your terminal to finish connecting.</p>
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
                    {approving ? 'Approving…' : 'Approve and connect'}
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
