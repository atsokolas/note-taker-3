import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import TourContext from './TourContext';
import { AGENT_CONNECTIONS } from '../components/connections/ConnectionRecovery';

export const stops = [
  {
    name: 'Appearance', path: '/', title: 'Pick a light to read by',
    detail: 'Try a new palette or stroll through the paintings. The skies change with the hour.'
  },
  {
    name: 'Library', path: '/library', title: 'A home for the good stuff',
    detail: 'Save a link or import your reading. Put an article on the Nightstand for later, then open it to read or keep a passage.',
    withSource: title => '“' + title + '” is here. Search by title, file it in a folder or put it on the Nightstand for later.'
  },
  {
    name: 'Think', path: '/think', title: 'Catch a thought before it escapes',
    detail: 'Type a new idea and choose Keep. Open the note to write, pull in a passage or turn the idea into a question.',
    withSource: title => 'What surprised you in “' + title + '”? Type it in New idea and choose Keep. Your note will open with a link back to the source.'
  },
  {
    name: 'Agents', path: AGENT_CONNECTIONS, title: 'Give an agent a library card',
    detail: 'Start with read access. Use Manage to see permissions or revoke access later.'
  },
  {
    name: 'Editions', path: '/editions', title: 'Be the editor',
    detail: 'Try a question like “Are night trains making a comeback?” Pick a rhythm and create a paper. Give the brief to your agent to bring back evidence for each issue.'
  },
  {
    name: 'Books', path: '/books', title: 'Start a book with just its title',
    detail: 'Name what you’re reading, then add a quote and its page number. Kindle and Readwise books arrive here too. When you finish, keep one sentence to remember it by.'
  },
  {
    name: 'Wiki', path: '/wiki', title: 'See what your sources agree on',
    detail: 'Choose New page and name a topic you’ve saved a few things about. Build the page, follow a citation back to the original, then review proposed changes as you read more.'
  },
  {
    name: 'Judgment', path: '/judgment', title: 'What would change your mind?',
    detail: 'Write one sentence you believe and choose Hold it. Look for passages that challenge it as well as ones that agree. You decide which evidence to file.'
  },
  {
    name: 'Work', path: '/work', title: 'Give Monday a head start',
    detail: 'Catch a loose task in Inbox. Move it into a project, pick what belongs in Today, then use Review to decide what to carry into next week.'
  },
  {
    name: 'Museum', path: '/museum', title: 'Curate a tiny exhibition',
    detail: 'Hang a favorite quote or a page of your own. Give your wall a name and write a line for visitors. Check Wall settings before opening it to anyone else.'
  },
  {
    name: 'Home', path: '/', title: 'Back to your reading chair',
    detail: 'Resume a piece where you left off. Kept holds favorites, For now shows recent reading, and Underneath brings older work back into view.'
  }
];

// One history entry for the whole visit. Back, reload and leaving the
// current stop all end it. Nothing can start a tour on a later sign-in.
export default function TourProvider({ children }) {
  const navigate = useNavigate();
  const { state, key: locationKey } = useLocation();
  const sequence = useRef(0);
  const [visit, setVisit] = useState(null);
  const active = visit && visit.key === state?.guide ? visit : null;

  useEffect(() => {
    if (visit && !active && locationKey !== visit.from) setVisit(null);
  }, [active, visit, locationKey]);

  function show(path, next, replace = false) {
    const key = ++sequence.current;
    setVisit({ ...next, key, from: locationKey });
    navigate(path, { replace, state: { guide: key } });
  }

  const tour = {
    ...active,
    stop: stops[active?.step],
    saved: (path, source, message) => show(path, { source, message }),
    dismiss: () => setVisit(null),
    start: source => show(stops[0].path, { source, step: 0, reading: !!active?.message }),
    go: step => show(stops[step].path, { ...active, step }, true),
    end: () => {
      setVisit(null);
      navigate(-1);
    }
  };
  return <TourContext.Provider value={tour}>{children}</TourContext.Provider>;
}
