import React from 'react';
import { Link } from 'react-router-dom';
import { Button, buttonClass } from '../ui';

export const AGENT_CONNECTIONS = '/connections#agents';

const titles = {
  missing: 'This connection request is missing.',
  unavailable: 'This connection request is no longer available.',
  expired: 'This connection request has expired.',
  load: 'This connection request could not be loaded.',
  unconfirmed: 'The connection result could not be confirmed.'
};

export const connectionLoadProblem = error => error?.response?.status === 404 ? 'unavailable' : 'load';
export const connectionExpired = expiresAt => Boolean(expiresAt) && new Date(expiresAt).getTime() <= Date.now();

export default function ConnectionRecovery({ problem, from, onRetry }) {
  const detail = problem === 'unconfirmed'
    ? `Return to your ${from} and check the connection. Start a new request if needed.`
    : problem === 'load'
      ? 'You can try loading the request again.'
      : `Return to your ${from} and start a new connection request.`;
  return (
    <>
      <div role="alert">
        <h2>{titles[problem]}</h2>
        <p>{detail}</p>
      </div>
      <div className="settings-actions">
        {problem === 'load' ? <Button onClick={onRetry}>Try loading again</Button> : null}
        <Link to={AGENT_CONNECTIONS} className={buttonClass()}>Open Connections</Link>
      </div>
    </>
  );
}
