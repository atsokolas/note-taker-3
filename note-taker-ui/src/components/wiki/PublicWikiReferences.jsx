import React, { useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { isExternalSourceHref } from '../../utils/sourceRoutes';

const citationSelector = '.wiki-claim-citation[id]';
// The occurrence disambiguates repeated claim IDs and repeated source numbers.
const citationHash = (kind, scope, id, occurrence) =>
  `#public-${kind}/${encodeURIComponent(scope)}/${encodeURIComponent(id)}/${occurrence}`;

const describeCitation = (trigger, sources) => {
  const wrap = trigger.parentElement;
  const claims = [];
  for (let fragment = wrap.previousElementSibling; fragment?.matches('.wiki-claim')
    && fragment.dataset.claimId === trigger.dataset.claimId; fragment = fragment.previousElementSibling) {
    claims.unshift(fragment);
    if (!trigger.dataset.claimId) break;
  }
  const indexes = trigger.dataset.citationIndexes || trigger.dataset.contradictionIndexes || '';
  const refs = [...new Set(indexes.split(',').map(Number))].flatMap(number => (
    Number.isInteger(number) && number > 0 && sources?.[number - 1]
      ? [{ number, source: sources[number - 1] }]
      : []
  ));
  return { trigger, claims, refs };
};

const findCitation = (root, scope, hash, sources) => {
  const route = /^#public-(citation|claim)\/([^/]+)\/([^/]+)\/(\d+)$/.exec(hash);
  if (!route || route[2] !== encodeURIComponent(scope)) return null;
  const [, kind, , id, occurrence] = route;
  const trigger = Array.from(root.querySelectorAll(citationSelector))
    .filter(button => encodeURIComponent(button.id) === id)[Number(occurrence)];
  if (!trigger) return null;
  const citation = describeCitation(trigger, sources);
  return citation.refs.length ? { ...citation, open: kind === 'citation', scope } : null;
};

export const usePublicCitationReturn = (scope, sources) => {
  const root = useRef(null);
  const panel = useRef(null);
  const previous = useRef(null);
  const [visit, setVisit] = useState(null);
  const { pathname, search, hash, key, state } = useLocation();
  const navigate = useNavigate();

  useLayoutEffect(() => {
    if (!root.current) return;
    const match = findCitation(root.current, scope, hash, sources);
    const prior = previous.current;
    previous.current = match?.open ? {
      ...match,
      returnKey: state?.publicCitation?.returnKey
    } : null;
    // Native Back returns to the original entry, which may have had no hash.
    const back = !match && prior?.scope === scope && prior.returnKey === key
      && root.current.contains(prior.trigger) ? { ...prior, open: false } : null;
    setVisit(match || back);
  }, [hash, key, scope, sources, state]);

  useLayoutEffect(() => {
    if (!visit || visit.scope !== scope) return undefined;
    visit.claims.forEach(claim => claim.setAttribute('data-public-cited', ''));
    if (visit.open) visit.trigger.setAttribute('aria-expanded', 'true');
    const target = visit.open ? panel.current : visit.claims[0] || visit.trigger;
    const hadTabIndex = target?.hasAttribute('tabindex');
    if (target && !hadTabIndex) target.tabIndex = -1;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
    return () => {
      visit.claims.forEach(claim => claim.removeAttribute('data-public-cited'));
      visit.trigger.removeAttribute('aria-expanded');
      if (!hadTabIndex) target?.removeAttribute('tabindex');
    };
  }, [scope, visit]);

  const openCitation = (event) => {
    const trigger = event.target.closest?.(citationSelector);
    if (!trigger || !describeCitation(trigger, sources).refs.length) return;
    const occurrence = Array.from(root.current.querySelectorAll(citationSelector))
      .filter(button => button.id === trigger.id).indexOf(trigger);
    if (occurrence < 0) return;
    event.preventDefault();
    const replace = Boolean(visit?.open && visit.scope === scope);
    const returnKey = replace ? state?.publicCitation?.returnKey : key;
    navigate({ pathname, search, hash: citationHash('citation', scope, trigger.id, occurrence) }, {
      state: { ...state, publicCitation: returnKey ? { returnKey, scope } : null },
      replace
    });
  };

  const returnToClaim = () => {
    if (state?.publicCitation?.scope === scope) {
      navigate(-1);
    } else {
      navigate({ pathname, search, hash: hash.replace('#public-citation/', '#public-claim/') }, { replace: true });
    }
  };

  const active = visit?.scope === scope && visit.open ? visit : null;
  return { root, panel, openCitation, returnToClaim, active };
};

const sourceTitle = (source) => source.title || source.url || source.type || 'Source';

const EvidenceSource = ({ number, source }) => {
  const title = sourceTitle(source);
  const credit = /^(.*?)\s+\((trans\..+)\)$/i.exec(title);
  return (
    <div className="public-wiki-evidence__source" data-reference={`wiki-ref-${number}`}>
      <p className="public-wiki-evidence__label">Citation {number}</p>
      <h2>{credit?.[1] || title}</h2>
      {credit ? <p className="public-wiki-evidence__credit">{credit[2]}</p> : null}
      {source.snippet?.trim() ? (
        <blockquote><mark>{source.snippet}</mark></blockquote>
      ) : <p className="public-wiki-evidence__empty">This citation has no public excerpt.</p>}
      {isExternalSourceHref(source.url) ? (
        <a href={source.url} target="_blank" rel="noopener noreferrer">Open original <span aria-hidden="true">↗</span></a>
      ) : null}
    </div>
  );
};

export default function PublicWikiReferences({ sources, citation, anchors = false }) {
  if (!Array.isArray(sources) || !sources.length) return null;
  const active = citation.active;
  return (
    <aside className="public-wiki-reading__margin" aria-label="Sources and citations">
      {active ? (
        <section className="public-wiki-evidence" ref={citation.panel} aria-label="Cited evidence">
          <button type="button" className="shared-wiki-page__citation-return" onClick={citation.returnToClaim}>
            <span aria-hidden="true">← </span>Back to claim
          </button>
          {active.refs.map(ref => <EvidenceSource key={ref.number} {...ref} />)}
          {active.claims.length ? (
            <div className="public-wiki-evidence__context">
              <p className="public-wiki-evidence__label">Cited for</p>
              <p>{active.claims.map(claim => claim.textContent).join('')}</p>
            </div>
          ) : null}
        </section>
      ) : null}
      <section className="shared-wiki-page__sources" aria-label="References" hidden={Boolean(active)}>
        <h2>Sources</h2>
        <ol>
          {sources.map((source, index) => {
            const id = `wiki-ref-${index + 1}`;
            return (
              <li key={source._id || source.id || index} id={anchors ? id : undefined} data-reference={id} tabIndex={-1}>
                {isExternalSourceHref(source.url)
                  ? <a href={source.url} target="_blank" rel="noopener noreferrer">{sourceTitle(source)}</a>
                  : <span>{sourceTitle(source)}</span>}
                {source.snippet ? <p>{source.snippet}</p> : null}
              </li>
            );
          })}
        </ol>
      </section>
    </aside>
  );
}
