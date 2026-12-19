import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import TourContext from './TourContext';
import { AGENT_CONNECTIONS } from '../components/connections/ConnectionRecovery';

export const stops = [
  {
    name: 'Appearance', path: '/', title: 'Choose your colors and background',
    detail: 'A theme changes the colors. The wall is the picture behind the page.'
  },
  {
    name: 'Library', path: '/library', title: 'Save something to read later',
    detail: <>Paste an article link to save it in your <b>Inbox</b>. Move it to <b>Up next</b> when you’re ready to read it.</>,
    withSource: title => '“' + title + '” is in your Library. Search for a few words from it to find it again.'
  },
  {
    name: 'Think', path: '/think', title: 'Start a note',
    detail: <>Write a sentence in <b>New idea</b>. Choose <b>Keep</b> to open it as a note.</>,
    withSource: title => <>What stood out in “{title}”? Write it in <b>New idea</b> and choose <b>Keep</b>. Your note will link back to what you read.</>
  },
  {
    name: 'Agents', path: AGENT_CONNECTIONS, title: 'Ask an agent about your reading',
    detail: <>With <b>Read</b> access, an agent can search your Library without changing it. You can remove access under <b>Manage</b>.</>
  },
  {
    name: 'Editions', path: '/editions', title: 'Get updates on a topic',
    detail: <>Enter a topic and pick how often you want updates. <b>Create paper</b> gives you instructions to share with your agent.</>
  },
  {
    name: 'Books', path: '/books', title: 'Keep quotes from a book',
    detail: <>Enter the title and choose <b>Open</b>. You can save a quote and its page number, even from a paper book.</>
  },
  {
    name: 'Wiki', path: '/wiki', title: 'Make a wiki page from your reading',
    detail: <>Enter a topic and choose <b>Build page</b>. Noeis writes the page and links to the sources it used.</>
  },
  {
    name: 'Judgment', path: '/judgment', title: 'Test a hunch',
    detail: <>Write down something you believe. Choose <b>Hold it</b> and Noeis will look through your Library for evidence on both sides.</>
  },
  {
    name: 'Work', path: '/work', title: 'Plan your day',
    detail: <>Open <b>Today</b> to see your tasks. Use <b>Review</b> at the end of the week to plan the next one.</>
  },
  {
    name: 'Museum', path: '/museum', title: 'Put your favorites on the wall',
    detail: <>Add a quote or a page you’ve written. In <b>Wall settings</b>, you can keep your wall private or open it to visitors.</>
  },
  {
    name: 'Home', path: '/', title: 'Pick up where you left off',
    detail: 'Start with a link or a short read. Home remembers where you stopped.',
    withSource: title => 'Come back here to continue reading “' + title + '”.'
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
