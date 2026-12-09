import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { dispatchAgentTaskLink, getAgentTaskLink } from '../api/agent';
import { Button, Card, Page, PageHeader, buttonClass } from '../components/ui';
import { AGENT_CONNECTIONS } from '../components/connections/ConnectionRecovery';

const AgentTaskRun = ({ taskIdOverride = '' }) => {
  const { taskId = '' } = useParams();
  const resolvedTaskId = taskIdOverride || taskId;
  const [task, setTask] = useState(null);
  const [handoff, setHandoff] = useState(null);
  const [loading, setLoading] = useState(Boolean(resolvedTaskId));
  const [dispatching, setDispatching] = useState(false);
  const [error, setError] = useState('');
  const [connectionRequired, setConnectionRequired] = useState(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!resolvedTaskId) {
        setError('Agent task link is missing.');
        setLoading(false);
        return;
      }
      setLoading(true);
      setError('');
      try {
        const data = await getAgentTaskLink(resolvedTaskId);
        if (!cancelled) setTask(data.task || null);
      } catch (err) {
        if (!cancelled) setError(err?.response?.data?.error || 'Failed to load this agent task.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [resolvedTaskId]);

  const handleDispatch = async () => {
    setDispatching(true);
    setError('');
    setConnectionRequired(null);
    try {
      const data = await dispatchAgentTaskLink(resolvedTaskId);
      setTask(data.task || task);
      setHandoff(data.handoff || null);
    } catch (err) {
      const payload = err?.response?.data || {};
      if (err?.response?.status === 409 && payload.status === 'connection_required') {
        setConnectionRequired(payload);
        setTask(payload.task || task);
      } else {
        setError(payload.error || 'Failed to run this agent task.');
      }
    } finally {
      setDispatching(false);
    }
  };

  const target = task?.target || {};
  const dispatched = task?.status === 'dispatched' || Boolean(handoff);

  return (
    <Page className="settings-page agent-task-run-page">
      <PageHeader
        title={`Run with ${task?.runtimeLabel || 'Noeis'}`}
        lede="Check what it will do, then hand it over. Nothing starts until you do."
      />

      <Card className="settings-card agent-task-run-card">
        {loading ? (
          <p className="muted" role="status">Opening the task…</p>
        ) : error && !task ? (
          <>
            <h2>This task link does not open.</h2>
            <p className="muted">It may have been used already, or copied only in part. Ask the agent for a new link.</p>
            <Link to={AGENT_CONNECTIONS} className={buttonClass()}>Open Connections</Link>
          </>
        ) : (
          <>
            <div className="settings-appearance-header">
              <div>
                <h2>{task?.title || 'Untitled task'}</h2>
                <p className="muted">{task?.objective || 'No objective provided.'}</p>
              </div>
              <p className="muted-label">{task?.status || 'pending'}</p>
            </div>

            <div className="agent-task-run-card__meta">
              <div>
                <span>Runs in</span>
                <strong>{task?.runtimeLabel || 'Noeis agent'}</strong>
              </div>
              <div>
                <span>Kind</span>
                <strong>{task?.taskType || 'custom'}</strong>
              </div>
              <div>
                <span>Priority</span>
                <strong>{task?.priority || 'normal'}</strong>
              </div>
            </div>

            {(target.title || target.type || target.id) && (
              <div className="agent-task-run-card__target">
                <span>Target</span>
                <strong>{target.title || target.id || target.type}</strong>
                <p className="muted small">{[target.type, target.id].filter(Boolean).join(' · ')}</p>
              </div>
            )}

            {connectionRequired ? (
              <div className="agent-task-run-card__warning" role="status">
                <strong>Connect {connectionRequired.runtimeLabel} first.</strong>
                <p className="muted small">Run this in your terminal, approve in Noeis, then return to this link.</p>
                <pre className="external-bridge-pre">{connectionRequired.connectCommand}</pre>
                <Link to={connectionRequired.connectPath || AGENT_CONNECTIONS} className={buttonClass()}>
                  Open Connections
                </Link>
              </div>
            ) : dispatched ? (
              <div className="agent-task-run-card__success" role="status">
                <strong>Handed over.</strong>
                <p className="muted small">It waits in the queue until the agent takes it.</p>
                <Link to={`/connections${handoff?.handoffId ? `?handoffId=${encodeURIComponent(handoff.handoffId)}` : ''}#queue`} className={buttonClass('primary')}>
                  Open it in the queue
                </Link>
              </div>
            ) : (
              <>
                {error ? <p className="form-error">{error}</p> : null}
                <div className="settings-actions">
                  <Button
                    variant="primary"
                    onClick={handleDispatch}
                    disabled={dispatching || task?.status !== 'pending'}
                  >
                    {dispatching ? 'Handing it over…' : `Run with ${task?.runtimeLabel || 'agent'}`}
                  </Button>
                  <Link to={AGENT_CONNECTIONS} className={buttonClass()}>Not now</Link>
                </div>
              </>
            )}
          </>
        )}
      </Card>
    </Page>
  );
};

export default AgentTaskRun;
