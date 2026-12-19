import React from 'react';
import { Link } from 'react-router-dom';
import '../../styles/reading.css';

export const readingSections = {
  reading: { id: 'reading-now', placement: 'reading', label: 'Reading now' },
  next: { id: 'up-next', placement: 'later', label: 'Up next' },
  saw: { id: 'inbox', placement: 'inbox', label: 'Inbox' }
};

export const readingShortcuts = [readingSections.next, readingSections.saw];

// Standalone Library pages have a back link in place of the shelf rail.
export default function LibraryLinks() {
  return <span className="library-links">
    <Link to="/library">← Library</Link>
    {readingShortcuts.map(({ id, label }) => <Link key={id} to={'/library#' + id}>{label}</Link>)}
  </span>;
}
