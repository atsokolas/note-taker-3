import React from 'react';
import { Link } from 'react-router-dom';
import './PassageCredit.css';

const date = value => new Date(value).toLocaleDateString('en-GB', { dateStyle: 'medium' });

export default function PassageCredit({ mark }) {
  const credit = mark?.forum;
  if (!credit) return null;
  return (
    <div className="passage-credit">
      <strong>{credit.edited ? 'Edited locally · Original source' : 'Source'} · <a href={credit.sourceUrl} rel="noreferrer">{credit.author || credit.sourceUrl}</a></strong>
      <p>Shared by {credit.byline} · {date(credit.publishedAt)}</p>
      {credit.framing && <q>{credit.framing}</q>}
      <p><Link to={'/forum/' + credit.discussion}>Forum discussion</Link> · Private copy from {date(credit.savedAt)} · Copy {credit.version.slice(0, 8)}</p>
    </div>
  );
}
