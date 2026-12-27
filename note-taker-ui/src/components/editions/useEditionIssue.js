import { useCallback, useEffect, useRef, useState } from 'react';
import { getStoredAuthScope } from '../../system/authScopedSnapshotCache';
import { readEditions } from './editionPages';
import { saveEditionItem, saveEditionItemLater, setEditionItemState } from '../../api/editions';
import { stateOf } from '../../pages/editionModel';

export default function useEditionIssue(id, listed, itemId) {
  const [edition, setEdition] = useState(() => {
    if (!listed?.items || (itemId && !listed.items.some(item => item.itemId === itemId))) return null;
    // Filings summarize the stand. Compare only issue fields on refresh.
    const issue = { ...listed };
    delete issue.filings;
    return issue;
  });
  const [pending, setPending] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [receipts, setReceipts] = useState({});
  const held = useRef(edition);
  const readerPatches = useRef(new Map());
  const active = useRef(true);
  useEffect(() => {
    if (!id) return undefined;
    active.current = true;
    const account = getStoredAuthScope();
    let fetching = false;
    const refresh = async () => {
      /* A first load never waits on visibility: a tab opened in the background
         should be ready when you turn to it. Only refreshes rest. */
      if (fetching || (held.current && document.visibilityState === 'hidden')) return;
      fetching = true;
      try {
        const response = await readEditions(id);
        if (!active.current || account !== getStoredAuthScope()) return;
        const found = {
          ...response,
          items: response.items.map((item) => ({
            ...item,
            ...readerPatches.current.get(item.itemId)
          }))
        };
        if (!held.current) {
          held.current = found;
          setEdition(found);
        } else if (JSON.stringify(found) !== JSON.stringify(held.current)) setPending(found);
        setError('');
      } catch (_) {
        if (active.current && account === getStoredAuthScope()) setError('This issue could not refresh. Your reading stays here.');
      } finally {
        fetching = false;
      }
    };
    if (!held.current) refresh();
    const interval = window.setInterval(() => {
      if (!held.current || stateOf(held.current) !== 'closed') refresh();
    }, 60000);
    return () => {
      active.current = false;
      window.clearInterval(interval);
    };
  }, [id]);
  const showPending = () => {
    held.current = pending;
    setEdition(pending);
    setPending(null);
  };
  const act = useCallback(
    async (itemId, kind) => {
      if (busy) return false;
      setBusy(`${itemId}:${kind}`);
      setError('');
      try {
        /* Keep and Later carry the source into the Library; any other choice
           (Not for me, or undoing it) is only the reader's mark on the finding. */
        const door = { keep: saveEditionItem, later: saveEditionItemLater }[kind];
        const result = await (door ? door(id, itemId) : setEditionItemState(id, itemId, kind));
        if (!active.current) return false;
        // A save response can include new agent filings. Only absorb the reader's
        // action; the full refreshed paper still waits for an explicit Show.
        const changed = result?.edition?.items?.find((item) => item.itemId === itemId);
        if (changed) {
          const patch = {
            savedArticleId: changed.savedArticleId,
            wasOpened: changed.wasOpened,
            readerStatus: changed.readerStatus
          };
          readerPatches.current.set(itemId, patch);
          setEdition((current) => {
            const next = {
              ...current,
              items: current.items.map((item) =>
                item.itemId === itemId ? { ...item, ...patch } : item
              )
            };
            held.current = next;
            return next;
          });
          setPending((current) =>
            current
              ? {
                  ...current,
                  items: current.items.map((item) =>
                    item.itemId === itemId ? { ...item, ...patch } : item
                  )
                }
              : current
          );
        }
        setReceipts((current) => ({
          ...current,
          [itemId]: {
            ...current[itemId],
            unreadable: result?.readable === undefined ? current[itemId]?.unreadable : !result.readable,
            kept: kind === 'keep' || current[itemId]?.kept
          }
        }));
        if (result?.placed === false) {
          setError(result.error || 'Saved in Library; could not add it to Up next — Retry');
          return false;
        }
        return true;
      } catch (err) {
        if (active.current)
          setError(err?.response?.data?.error || 'That did not save. Please retry.');
        return false;
      } finally {
        if (active.current) setBusy('');
      }
    },
    [id, busy]
  );
  return { edition, pending, error, busy, receipts, act, showPending };
}
