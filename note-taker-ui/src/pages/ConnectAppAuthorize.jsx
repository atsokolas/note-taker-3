import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { getConsentRequest, decideConsent } from '../api/oauthConsent';
import { Button, Card, Page, PageHeader, buttonClass } from '../components/ui';
import ConnectionRecovery, { AGENT_CONNECTIONS, connectionExpired, connectionLoadProblem } from '../components/connections/ConnectionRecovery';

const READ = { title: 'Read your sources', detail: 'Search and read your Library, exact source passages, highlights, notes, and Wikis.' };
// ChatGPT's reviewed app keeps a short list; any other app works like an agent you connected yourself.
const SCOPES = {
  reviewed: {
    read: READ,
    'agent-write': { title: 'Write to your workspace', detail: 'Save private thoughts on source passages, add research with its sources to Editions, and prepare Wiki sources and candidates for your review. Wiki publication, sharing, deletion, and changes to accepted pages remain in NOEIS.' }
  },
  agent: {
    read: READ,
    'agent-write': { title: 'Work in your workspace', detail: 'Save what it reads, write notes, draft and edit Wiki pages, file to Editions, and take work you hand it. Notes and reading it saves stay in pencil, with its name, until you ink them.' }
  }
};
const NOTES = {
  reviewed: 'Wiki candidates require your review and acceptance in NOEIS.',
  agent: 'It can do what an agent you connect from Noeis can do; read-only is the safer start.'
};
const redirect = (url) => window.location.assign(url);

// The return destination is the one detail a look-alike app cannot fake, so it is said plainly.
const returnLine = (to) => {
  if (to?.kind === 'site') return <>After you choose, you'll return to <strong>{to.name}</strong>.</>;
  if (to?.kind === 'local') return 'After you choose, you\'ll return to an app on this computer.';
  if (to?.kind === 'app') return <>After you choose, you'll return to the <strong>{to.name}</strong> app on this computer.</>;
  return null;
};

export default function ConnectAppAuthorize({ navigateToClient = redirect }) {
  const location = useLocation();
  const requestId = new URLSearchParams(location.search).get('request') || '';
  const [request, setRequest] = useState(null);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [reload, setReload] = useState(0);
  const submittedRequest = useRef(null);

  useEffect(() => {
    let active = true;
    setRequest(null);
    setCompleted(false);
    setProblem('');
    setLoading(true);
    if (!requestId) {
      setProblem('missing');
      setLoading(false);
      return undefined;
    }
    getConsentRequest(requestId).then((data) => {
      if (!active) return;
      if (data) setRequest(data);
      else setProblem('unavailable');
    }).catch((err) => {
      if (active) setProblem(connectionLoadProblem(err));
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [requestId, reload]);

  const app = request?.clientName || 'This app';
  const decide = async (approved, scopes) => {
    if (submittedRequest.current === requestId || !request) return;
    if (connectionExpired(request.expiresAt)) {
      setProblem('expired');
      return;
    }
    submittedRequest.current = requestId;
    setSubmitting(true);
    try {
      const result = await decideConsent(requestId, approved, scopes);
      if (!result?.redirectUrl) throw new Error('Missing return destination');
      setCompleted(true);
      navigateToClient(result.redirectUrl);
    } catch (error) {
      // A lost response can follow a completed decision. Never automatically replay consent.
      setRequest(null);
      setProblem(error?.response?.status === 409 && error.response.data?.error === 'invalid_request' ? 'unavailable' : 'unconfirmed');
    } finally {
      setSubmitting(false);
    }
  };
  const recovery = problem || (connectionExpired(request?.expiresAt) ? 'expired' : '');
  const scopes = Array.isArray(request?.scopes) ? request.scopes : [];
  const kind = request?.clientVerified ? 'reviewed' : 'agent';
  const supported = scopes.length > 0 && scopes.every((scope) => Boolean(SCOPES[kind][scope]));
  const asksToWrite = scopes.includes('agent-write') && scopes.includes('read');
  const blocked = submitting || !supported;

  return (
    <Page className="settings-page agent-connect-authorize-page connections-approval-page">
      <PageHeader
        eyebrow="Account connection"
        title="Connect an app to your NOEIS"
        lede={recovery ? undefined : 'Your reading stays tied to its source. Your own thoughts remain yours.'}
      />
      <Card className="settings-card agent-connect-authorize-card connections-approval-card">
        {loading ? <p role="status">Loading connection request…</p> : completed ? <p role="status">Returning to {app}…</p> : recovery ? (
          <ConnectionRecovery problem={recovery} from="app" onRetry={() => setReload(value => value + 1)} />
        ) : request ? (
          <>
            <h2>{app} wants to connect</h2>
            {request.returnTo ? <p>{returnLine(request.returnTo)}{request.clientVerified === false ? ` The name “${app}” comes from the app itself; NOEIS has not checked it.` : null}</p> : null}
            <div className="agent-connect-authorize-card__scope-list">
              {scopes.map((scope) => <div key={scope} className="agent-connect-authorize-card__scope"><strong>{SCOPES[kind][scope]?.title || scope}</strong><p>{SCOPES[kind][scope]?.detail || 'This permission is not supported by this screen.'}</p></div>)}
            </div>
            <p className="connections-approval-note">Connect only if you just asked this app to connect. Connection does not start research or a recurring task. The app must follow your instructions before saving or changing your work. {NOTES[kind]} You can revoke access in Connections.</p>
            {!supported ? <p role="alert">These permissions cannot be approved. Start a new connection request.</p> : null}
            <div className="settings-actions">
              {asksToWrite ? <>
                <Button variant="primary" disabled={blocked} onClick={() => decide(true, ['read'])}>Allow reading only</Button>
                <Button disabled={blocked} onClick={() => decide(true)}>Allow reading and writing</Button>
              </> : <Button variant="primary" disabled={blocked} onClick={() => decide(true)}>{submitting ? `Returning to ${app}…` : 'Allow connection'}</Button>}
              <Button disabled={submitting} onClick={() => decide(false)}>Deny connection</Button>
            </div>
            <Link to={AGENT_CONNECTIONS} className={buttonClass()}>Open Connections</Link>
          </>
        ) : null}
      </Card>
    </Page>
  );
}
