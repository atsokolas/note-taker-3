import React from 'react';
import { webcrypto } from 'crypto';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import Editions from './Editions';
import EditionsView from './EditionsView';
import { prepareEditions } from '../components/editions/editionPages';
import { clearCached } from '../utils/cache';
import { COVER_SNAPSHOT, endSession, recordLibraryWrite } from '../system/authScopedSnapshotCache';
import * as api from '../api/editions';
import { createNotebookEntry } from '../api/notebook';
import backendApi from '../api';
let mockId;
let mockSearch;
let mockHash;
const mockNavigate = jest.fn();
// The test DOM lacks the Web Crypto API available in the browser.
beforeAll(() => {
  if (!window.crypto) Object.defineProperty(window, 'crypto', { configurable: true, value: webcrypto });
});
jest.mock('react-router-dom', () => ({
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a>,
  useLocation: () => ({ pathname: `/editions/${mockId}`, search: mockSearch, hash: mockHash }),
  useNavigate: () => mockNavigate, useParams: () => ({ id: mockId }),
  useSearchParams: () => [new URLSearchParams(mockSearch)]
}));
jest.mock('../api/editions');
jest.mock('../api/notebook', () => ({ createNotebookEntry: jest.fn() }));
jest.mock('../api/home', () => ({ readUnderneathMonths: jest.fn(), keepFrom: jest.fn() }));
const { keepFrom, readUnderneathMonths } = require('../api/home');
jest.mock('../api', () => ({ get: jest.fn(), hasUsableStoredToken: jest.requireActual('../api').hasUsableStoredToken }));
jest.mock('../components/editions/editionReadingState', () => ({
  ...jest.requireActual('../components/editions/editionReadingState'),
  useEdition: jest.fn()
}));
const readingState = require('../components/editions/editionReadingState');
const articleFor = title => screen.getAllByRole('article')
  .find(story => within(story).queryByRole('heading', { name: title }));

const openingRange = (prose, excerpt) => {
  const text = document.createTreeWalker(prose, NodeFilter.SHOW_TEXT).nextNode();
  const range = document.createRange();
  range.setStart(text, 0);
  range.setEnd(text, excerpt.length);
  return range;
};

const findingProse = { selector: '[data-finding-text] p' };
const item = { itemId: 'one', title: 'A useful distinction', finding: 'Being informed is different from being able to use information.', boundary: 'One study cannot establish a universal rule.', sourceLabel: 'Research', url: 'https://example.com/source', section: 'ideas', filedBy: 'Jarvis' };
const edition = { _id: 'e1', profile: 'weekend', profileLabel: 'Weekend Readings', title: 'Weekend Readings', number: 2, windowStart: '2026-09-01', windowEnd: '2099-09-07', sections: [{ key: 'ideas', label: 'Ideas' }, { key: 'limits', label: 'Counterevidence' }], items: [item] };
beforeEach(() => {
  clearCached();
  jest.clearAllMocks(); mockId = 'e1'; mockSearch = ''; mockHash = '';
  readingState.useEdition.mockImplementation((issueId, kind) => (issueId === 'last' ? [null, jest.fn()] : jest.requireActual('../components/editions/editionReadingState').useEdition(issueId, kind)));
  api.listEditions.mockResolvedValue([edition]); api.getEdition.mockResolvedValue(edition);
  api.getEditionThoughts.mockResolvedValue([]); api.getEditionShare.mockResolvedValue({ shared: false });
  api.getEditionInbox.mockResolvedValue({ items: [], remaining: 0 });
  api.listEditionProfiles.mockResolvedValue([]);
  api.readEditionItem.mockResolvedValue({ content: '' });
  api.setEditionItemState.mockResolvedValue({});
  api.getEditionHeld.mockResolvedValue({ held: null });
  readUnderneathMonths.mockResolvedValue([]);
  window.scrollTo = jest.fn();
});
it('powers through what is new one finding at a time, narrowed to a paper', async () => {
  mockId = undefined;
  mockSearch = 'power=1&paper=weekend';
  api.getEditionInbox.mockResolvedValue({
    items: [
      { ...item, editionId: 'e1', profileLabel: 'Weekend Readings', issueLabel: 'Edition', number: 3 },
      { ...item, itemId: 'two', title: 'A second arrival', editionId: 'e1', profileLabel: 'Weekend Readings', issueLabel: 'Edition', number: 3 }
    ],
    remaining: 0
  });
  render(<Editions View={EditionsView} />);
  expect(await screen.findByRole('heading', { name: item.title })).toBeVisible();
  expect(screen.getByText(item.boundary)).toBeVisible();
  expect(screen.getByText('1 of 2')).toBeVisible();
  expect(api.getEditionInbox).toHaveBeenCalledWith({ cursor: '', limit: 40, view: 'power', paper: 'weekend', by: '' });
  expect(screen.getByRole('link', { name: /The original/ })).toHaveAttribute('href', item.url);
  fireEvent.keyDown(document, { key: 'e' });
  await waitFor(() => expect(api.setEditionItemState).toHaveBeenCalledWith('e1', 'one', 'opened'));
  expect(await screen.findByRole('heading', { name: 'A second arrival' })).toBeVisible();
  expect(screen.getByText('2 of 2')).toBeVisible();
  fireEvent.keyDown(document, { key: 'e' });
  expect(await screen.findByRole('heading', { name: 'All caught up.' })).toBeVisible();
});
it('powers through a source two agents read, showing each reading', async () => {
  mockId = undefined;
  mockSearch = 'power=1';
  api.getEditionInbox.mockResolvedValue({
    items: [{
      ...item, editionId: 'e1', profileLabel: 'Weekend Readings', filedByRuntime: 'openclaw',
      readings: [{ filedBy: 'Codex', filedByRuntime: 'codex', finding: 'A second view.', boundary: 'Its own limit.', note: '' }]
    }],
    remaining: 0
  });
  render(<Editions />);
  expect(await screen.findByText('A second view.')).toBeVisible();
  expect(screen.getByText(item.finding)).toBeVisible();
  expect(screen.getByText('Filed independently by two hands.')).toBeVisible();
});
it('opens the finding and its boundary, and preserves empty sections', async () => {
  render(<Editions />);
  expect(await screen.findByText(item.finding, findingProse)).toBeVisible();
  expect(screen.getByText(item.boundary)).toBeVisible();
  expect(screen.getByText('Nothing filed under Counterevidence in this issue.')).toBeVisible();
  expect(api.getEditionInbox).not.toHaveBeenCalled();
});
it('says which silence an empty section is', async () => {
  const sections = [...edition.sections, { key: 'context', label: 'Context' }];
  api.getEdition.mockResolvedValue({
    ...edition,
    sections,
    silences: [
      { key: 'limits', label: 'Counterevidence', state: 'checked', by: [{ label: 'OpenClaw · Jarvis', runtime: 'openclaw' }, { label: 'My laptop', runtime: 'codex' }] },
      { key: 'context', label: 'Context', state: 'unreported', by: [] }
    ]
  });
  render(<Editions />);
  await screen.findByText(item.finding, findingProse);
  const looked = screen.getByText(/looked; nothing met the bar\./);
  /* The marks' initials are aria-hidden; the names read as a sentence. */
  expect(looked).toHaveTextContent(/OpenClaw and Cx ?Codex looked; nothing met the bar\./);
  expect(screen.getByText('Not reported this issue.')).toBeVisible();
  expect(screen.queryByText(/Nothing filed under/)).toBeNull();
});
const issueFive = () => {
  const fixture = require('../../../design-mockups/editions-many-hands/this-week-in-ai.json');
  const keyOf = label => fixture.paper.sections.find(section => section.label === label).key;
  const sections = fixture.paper.sections;
  const runIssue = row => ({
    _id: `twia-${row.issue}`,
    profile: 'this_week_in_ai',
    profileLabel: fixture.paper.title,
    issueLabel: 'Issue',
    number: row.issue,
    windowStart: row.window.split('/')[0],
    windowEnd: row.window.split('/')[1],
    sections,
    filings: Object.entries(row.counts).flatMap(([label, count]) => Array.from({ length: count }, () => (
      { section: keyOf(label), filedBy: 'Codex Wiki account grounding audit', filedByRuntime: '', saved: false }
    ))),
    silences: []
  });
  const run = fixture.run.map(runIssue);
  const five = fixture.issue5;
  const silences = [{ key: keyOf('Infrastructure & systems'), label: 'Infrastructure & systems', state: 'checked', by: [{ label: 'OpenClaw', runtime: 'openclaw' }] }];
  run[4].silences = silences;
  run[4].filings.push({ section: keyOf('Evaluation & counterevidence'), filedBy: 'Claude', filedByRuntime: 'claude-code', filedAt: '2026-10-06T12:00:00Z', saved: true });
  const opened = {
    ...run[4],
    _id: 'twia-5',
    standfirst: five.standfirst,
    writtenBy: five.writtenBy,
    throughLine: five.throughLine,
    silences,
    items: [
      ...five.items.map((row, index) => ({ ...row, itemId: `i${index}`, section: keyOf(row.section), url: `https://arxiv.org/abs/${index}` })),
      { ...five.items[1], itemId: 'claude', title: 'A second source on recovery', url: 'https://arxiv.org/abs/9', section: keyOf('Evaluation & counterevidence'), filedBy: 'Claude', filedByRuntime: 'claude-code', filedAt: '2026-10-06T12:00:00Z', savedArticleId: 'kept' }
    ]
  };
  api.listEditions.mockResolvedValue(run);
  api.getEdition.mockResolvedValue(opened);
  return { five, run };
};
it('reads This Week in AI as a run, newest first, with what each issue held', async () => {
  mockId = undefined; mockSearch = 'paper=this_week_in_ai';
  issueFive();
  render(<Editions />);
  expect(await screen.findByRole('heading', { name: 'This Week in AI', level: 1 })).toBeVisible();
  const issues = screen.getAllByRole('link', { name: /^Issue \d/ });
  expect(issues[0]).toHaveAttribute('href', '/editions/twia-5');
  expect(screen.getByRole('img', { name: 'Models & methods: 1 filed; Infrastructure & systems: looked, nothing met the bar; Evaluation & counterevidence: 2 filed' })).toBeVisible();
  expect(screen.getByRole('img', { name: 'Models & methods: 3 filed; Infrastructure & systems: 1 filed; Evaluation & counterevidence: 1 filed' })).toBeVisible();
  const scale = screen.getByRole('navigation', { name: 'Where you are in Editions' });
  expect(within(scale).getByText('This Week in AI')).toHaveAttribute('aria-current', 'location');
  /* One paper is the whole stand, so there is no wider view to step out to. */
  expect(within(scale).queryByRole('link', { name: 'Your papers' })).toBeNull();
  expect(screen.queryByText(/Sunday 28/)).toBeNull();
});
it('opens Issue 5 headline first, in short, and narrows it to one hand from a quiet menu', async () => {
  mockId = 'twia-5';
  const { five } = issueFive();
  render(<Editions />);
  expect(await screen.findByText(five.items[0].finding)).toBeVisible();
  expect(screen.getByRole('heading', { level: 1, name: 'This Week in AI' })).toBeVisible();
  expect(screen.getByText(five.standfirst)).toBeVisible();
  /* The week it covers, and apart from it the day an agent last filed. */
  expect(screen.getByText(/^Issue 5 · covers Sep 28 – Oct 4 · Updated Tue, Oct 6\b/)).toBeVisible();
  expect(screen.getByText(/^3 findings · about (a minute|\d minutes)$/)).toBeVisible();
  const short = screen.getByRole('region', { name: 'In short' });
  expect(within(short).getAllByRole('link').map(link => link.textContent)).toEqual([
    `01${five.items[0].title}`, `02${five.items[1].title}`, '03A second source on recovery'
  ]);
  expect(within(short).getByText('Infrastructure & systems')).toBeVisible();
  expect(within(short).getByText(/looked; nothing met the bar\./)).toHaveTextContent(/OpenClaw looked; nothing met the bar\./);
  fireEvent.change(screen.getByRole('combobox', { name: /Filed by/ }), { target: { value: 'claude-code' } });
  expect(mockNavigate).toHaveBeenLastCalledWith('/editions/twia-5?by=claude-code', { replace: true });
});
it('shows only one hand’s filings and says what it hid', async () => {
  mockId = 'twia-5'; mockSearch = 'by=claude-code';
  const { five } = issueFive();
  render(<Editions />);
  expect(await screen.findByRole('heading', { name: 'A second source on recovery' })).toBeVisible();
  expect(screen.queryByText(five.items[0].finding)).toBeNull();
  expect(screen.getByText(/2 findings by other hands hidden while you read Claude’s\./)).toBeVisible();
  expect(screen.getByRole('link', { name: 'Discuss in Forum' })).toHaveAttribute('href', '/forum/share/finding/twia-5?selection=2');
  expect(api.shareEdition).not.toHaveBeenCalled();
  /* The closing receipt still counts the whole issue. */
  expect(screen.getByText(/^You kept 1 of 3\./)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Show everyone' }));
  expect(mockNavigate).toHaveBeenLastCalledWith('/editions/twia-5', { replace: true });
});
const twoPapers = () => {
  mockId = undefined;
  const lead = {
    ...item, itemId: 'x', title: 'Agents finish the task', plain: 'Few recover when a step fails.',
    figures: [{ label: 'recover from a failed step', value: '46.7%' }], passage: 'recovered 46.7%', passageCheck: 'found', confidence: 'moderate',
    why: 'It tests the view you hold on agents.', filedBy: 'Codex job', filedByRuntime: 'codex', filedAt: '2026-10-06T09:00:00Z'
  };
  const ai = { ...edition, _id: 'ai', profile: 'ai', profileLabel: 'This Week in AI', headline: 'Competence is not recovery', items: [lead] };
  api.listEditions.mockResolvedValue([
    { ...edition, items: undefined, newCount: 2, standfirst: 'A weekend of reading.' },
    { ...ai, items: undefined, newCount: 0, filings: [{ section: 'ideas', filedBy: 'Codex job', filedByRuntime: 'codex', filedAt: '2026-10-06T09:00:00Z' }] }
  ]);
  api.getEdition.mockImplementation(async id => (id === 'ai' ? ai : edition));
  readingState.useEdition.mockImplementation((issueId, kind) => (issueId === 'last' ? [{ issueId: 'e1', itemId: 'one', title: 'A useful distinction' }, jest.fn()] : jest.requireActual('../components/editions/editionReadingState').useEdition(issueId, kind)));
  return ai;
};
it('sets every paper as one front page, led by the finding with the most you can check', async () => {
  twoPapers();
  render(<Editions />);
  expect(await screen.findByRole('heading', { name: 'The Noeis Edition' })).toBeVisible();
  /* Led by what it means, then why the agent picked it, then the source one click away. */
  const lead = await screen.findByRole('link', { name: 'Few recover when a step fails.' });
  expect(lead).toHaveAttribute('href', '/editions/ai?item=x&source=1');
  expect(screen.getByText('It tests the view you hold on agents.')).toHaveTextContent('It tests the view you hold on agents.Codex');
  expect(screen.getByRole('link', { name: 'Agents finish the task' })).toHaveAttribute('href', '/editions/ai?item=x&source=1');
  expect(screen.getAllByText('Updated Tue, Oct 6', { exact: false })[0]).toBeVisible();
  expect(screen.getByText('recovered 46.7%').tagName).toBe('BLOCKQUOTE');
  expect(screen.getByRole('link', { name: 'A useful distinction' })).toHaveAttribute('href', '/editions/e1?item=one&source=1');
  const column = articleFor(item.title);
  expect(within(column).getByText(item.finding)).toBeVisible();
  expect(screen.getByText('Something new in Weekend Readings')).toBeVisible();
  expect(screen.getByRole('link', { name: /Back to where you stopped/ })).toHaveAttribute('href', '/editions/e1?item=one');
  expect(screen.getByRole('link', { name: /Power through/ })).toHaveAttribute('href', '/editions?power=1');
  fireEvent.keyDown(document, { key: ']' });
  expect(mockNavigate).toHaveBeenLastCalledWith('/editions?paper=weekend');
});
it('prints the front page from the stand alone when each newest issue comes opened', async () => {
  const ai = twoPapers();
  api.listEditions.mockResolvedValue([{ ...edition, newCount: 2 }, { ...ai, newCount: 0 }]);
  render(<Editions />);
  expect(await screen.findByRole('link', { name: 'Few recover when a step fails.' })).toHaveAttribute('href', '/editions/ai?item=x&source=1');
  expect(api.listEditions).toHaveBeenCalledWith({ limit: 500, open: 'front' });
  expect(api.getEdition).not.toHaveBeenCalled();
});
it('turns the stand into a newsstand of covers, and back', async () => {
  const ai = twoPapers();
  api.listEditions.mockResolvedValue([{ ...edition, newCount: 2 }, ai]);
  render(<Editions />);
  await screen.findByRole('heading', { name: 'The Noeis Edition' });
  fireEvent.click(screen.getByRole('button', { name: 'Newsstand' }));
  const cover = await screen.findByRole('link', { name: /This Week in AI.*46\.7%/ });
  expect(cover).toHaveAttribute('href', '/editions?open=ai');
  expect(within(cover).getByText('Competence is not recovery')).toBeVisible();
  /* New is said by name, ahead of the date, and nothing ever covers the date. */
  const weekend = screen.getByRole('link', { name: /New.*Weekend Readings/ });
  expect(weekend).toHaveAccessibleName(/^New · Edition 2.*Weekend Readings/);
  expect(screen.getByRole('button', { name: 'Newsstand' })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByRole('button', { name: 'Front page' }));
  expect(screen.getByRole('heading', { name: 'The Noeis Edition' })).toBeVisible();
});
it('features each section once and expands its other readings in place', async () => {
  const ai = twoPapers();
  const unexplained = { ...item, itemId: 'y', finding: 'Being informed is different. It is not the same as using it.', filedAt: '2026-10-07T09:00:00Z' };
  api.getEdition.mockImplementation(async id => (id === 'ai' ? { ...ai, items: [...ai.items, unexplained] } : edition));
  mockSearch = 'open=ai';
  render(<Editions />);
  const spread = await screen.findByRole('region', { name: 'This Week in AI, opened' });
  expect(await within(spread).findByRole('heading', { name: 'In this issue' })).toBeVisible();
  fireEvent.click(within(spread).getByText('Issue details'));
  expect(within(spread).getByText(/Updated Wed, Oct 7/)).toBeVisible();
  /* Every entry carries a blurb: the agent's why when it gave one, else the finding's first sentence. */
  const contents = within(spread).getByRole('list');
  expect(within(contents).getByText('It tests the view you hold on agents.')).toBeVisible();
  expect(within(contents).queryByText('Being informed is different.')).toBeNull();
  const toggle = within(contents).getByRole('button', { name: /Ideas.*2 readings/ });
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect(within(contents).getByText('Being informed is different.')).toBeVisible();
  expect(within(contents).getByRole('link', { name: 'A useful distinction' })).toHaveAttribute('href', '/editions/ai?item=y&source=1');
  expect(within(contents).getByRole('link', { name: 'Agents finish the task' })).toHaveAttribute('href', '/editions/ai?item=x&source=1');
  expect(within(contents).getByText('Few recover when a step fails.')).toBeVisible();
  expect(within(spread).getByRole('link', { name: 'Read the whole issue →' })).toHaveAttribute('href', '/editions/ai');
  expect(within(spread).getByRole('link', { name: 'Every issue of This Week in AI →' })).toHaveAttribute('href', '/editions?paper=ai');
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(mockNavigate).toHaveBeenLastCalledWith('/editions');
});
it('zooms from an issue to a finding and its source, and steps back out', async () => {
  render(<Editions />);
  await screen.findByText(item.finding, findingProse);
  fireEvent.keyDown(document, { key: 'j' });
  expect(mockNavigate).toHaveBeenLastCalledWith('/editions/e1?item=one', { replace: false });
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(mockNavigate).toHaveBeenLastCalledWith('/editions?paper=weekend');
});
it('counts a finding read only once the reader stays on it', async () => {
  mockSearch = 'item=one';
  Element.prototype.scrollIntoView = jest.fn();
  jest.useFakeTimers();
  render(<Editions />);
  await screen.findByText(item.finding, findingProse);
  act(() => { jest.advanceTimersByTime(1000); });
  expect(api.setEditionItemState).not.toHaveBeenCalled();
  act(() => { jest.advanceTimersByTime(3000); });
  expect(api.setEditionItemState).toHaveBeenCalledWith('e1', 'one', 'opened');
  jest.useRealTimers();
});
it('counts no time while the tab is hidden', async () => {
  mockSearch = 'item=one';
  Element.prototype.scrollIntoView = jest.fn();
  jest.useFakeTimers();
  const hidden = jest.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  render(<Editions />);
  await screen.findByText(item.finding, findingProse);
  act(() => { jest.advanceTimersByTime(10000); });
  expect(api.setEditionItemState).not.toHaveBeenCalled();
  hidden.mockReturnValue(false);
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); jest.advanceTimersByTime(4000); });
  expect(api.setEditionItemState).toHaveBeenCalledWith('e1', 'one', 'opened');
  hidden.mockRestore();
  jest.useRealTimers();
});
it('does not turn a Later finding back into read', async () => {
  mockSearch = 'item=one';
  Element.prototype.scrollIntoView = jest.fn();
  api.getEdition.mockResolvedValue({ ...edition, items: [{ ...item, readerStatus: 'later' }] });
  jest.useFakeTimers();
  render(<Editions />);
  await screen.findByText(item.finding, findingProse);
  act(() => { jest.advanceTimersByTime(5000); });
  expect(api.setEditionItemState).not.toHaveBeenCalled();
  jest.useRealTimers();
});
it('counts time reading a queued source while leaving the story in Up next', async () => {
  mockSearch = 'item=one&source=1';
  const queued = { ...item, readerStatus: 'later', savedArticleId: 'saved' };
  api.getEdition.mockResolvedValue({ ...edition, items: [queued] });
  jest.useFakeTimers();
  try {
    render(<Editions />);
    await screen.findByRole('dialog');
    act(() => { jest.advanceTimersByTime(4100); });
    expect(api.setEditionItemState).toHaveBeenCalledWith('e1', 'one', 'opened');
  } finally {
    jest.useRealTimers();
  }
});
it('gives a finding the page to itself, the issue a step back and the next a step on', async () => {
  mockSearch = 'item=one&by=jarvis';
  const two = { ...item, itemId: 'two', plain: 'A second plain line.', finding: 'A second finding.', title: 'Second' };
  api.getEdition.mockResolvedValue({ ...edition, items: [item, two] });
  render(<Editions />);
  await screen.findByText(item.finding, findingProse);
  expect(screen.getByText('Finding 1 of 2')).toBeVisible();
  expect(screen.queryByText(two.finding)).toBeNull();
  expect(screen.getByRole('link', { name: 'Edition 2 · Weekend Readings' })).toHaveAttribute('href', '/editions/e1?by=jarvis#edition-item-one');
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(mockNavigate).toHaveBeenLastCalledWith('/editions/e1?by=jarvis#edition-item-one');
  fireEvent.click(screen.getByRole('button', { name: 'Next: A second plain line. →' }));
  expect(mockNavigate).toHaveBeenLastCalledWith('/editions/e1?item=two&by=jarvis', { replace: true });
});
it('opens a bookmarked issue at the exact finding, even within the same column', async () => {
  mockSearch = 'section=ideas';
  mockHash = '#edition-item-two';
  Element.prototype.scrollIntoView = jest.fn();
  const two = { ...item, itemId: 'two', title: 'A second finding' };
  api.getEdition.mockResolvedValue({ ...edition, items: [item, two] });
  render(<Editions />);
  await screen.findByRole('heading', { name: two.title });
  await waitFor(() => expect(articleFor(two.title)).toHaveFocus());
});
it('copies the finding with its limit and exact issue link', async () => {
  mockSearch = 'item=one&by=jarvis';
  const previous = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  const writeText = jest.fn().mockResolvedValue();
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  try {
    render(<Editions />);
    const action = await screen.findByRole('button', { name: 'Copy clipping' });
    action.focus();
    fireEvent.click(action);
    expect(await screen.findByRole('button', { name: 'Copied.' })).toHaveFocus();
    expect(writeText).toHaveBeenCalledWith([
      item.title,
      item.finding,
      `What it doesn’t show\n${item.boundary}`,
      'Weekend Readings · Edition 2\nhttp://localhost/editions/e1#edition-item-one'
    ].join('\n\n'));
    expect(api.shareEdition).not.toHaveBeenCalled();
  } finally {
    if (previous) Object.defineProperty(navigator, 'clipboard', previous);
    else delete navigator.clipboard;
  }
});
it('keeps the same clipping selectable when clipboard access is denied', async () => {
  const previous = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  const writeText = jest.fn().mockRejectedValue(new Error('denied'));
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  try {
    render(<Editions />);
    const action = await screen.findByRole('button', { name: 'Copy clipping' });
    action.focus();
    fireEvent.click(action);
    const field = await screen.findByRole('textbox', { name: 'Copy the text manually' });
    expect(action).toHaveFocus();
    expect(field).toHaveAttribute('readonly');
    expect(field).toHaveValue(writeText.mock.calls[0][0]);
    field.focus();
    await waitFor(() => expect(field.selectionEnd - field.selectionStart).toBe(field.value.length));
  } finally {
    if (previous) Object.defineProperty(navigator, 'clipboard', previous);
    else delete navigator.clipboard;
  }
});
it('clips only selected finding text and leaves the whole-finding copy available', async () => {
  const previous = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  const writeText = jest.fn().mockResolvedValue();
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  const excerpt = 'Being informed is different';
  const selection = window.getSelection();
  try {
    render(<Editions />);
    const prose = await screen.findByText(item.finding, findingProse);
    const range = openingRange(prose, excerpt);
    selection.removeAllRanges();
    selection.addRange(range);
    fireEvent(document, new Event('selectionchange'));
    const tools = await screen.findByRole('group', { name: 'Selected text' });
    const copy = within(tools).getByRole('button', { name: 'Copy selection' });
    copy.focus();
    fireEvent.click(copy);
    expect(await within(tools).findByRole('button', { name: 'Copied.' })).toHaveFocus();
    expect(writeText).toHaveBeenCalledWith(`${item.title}\n\n${excerpt}\n\nWeekend Readings · Edition 2\nhttp://localhost/editions/e1#edition-item-one`);
    expect(within(tools).getByRole('button', { name: 'Leave a thought' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Copy clipping' })).toBeVisible();

    fireEvent.keyDown(copy, { key: 'Escape' });
    expect(tools).not.toBeInTheDocument();
    expect(articleFor(item.title)).toHaveFocus();
    expect(mockNavigate).not.toHaveBeenCalled();
  } finally {
    selection.removeAllRanges();
    if (previous) Object.defineProperty(navigator, 'clipboard', previous);
    else delete navigator.clipboard;
  }
});
it('keeps the selected words in a Notebook quote with the exact finding link', async () => {
  createNotebookEntry.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ _id: 'clipped-note' });
  render(<Editions />);
  const prose = await screen.findByText(item.finding, findingProse);
  const selection = window.getSelection();
  const excerpt = 'Being informed';
  const range = openingRange(prose, excerpt);
  selection.removeAllRanges();
  try {
    selection.addRange(range);
    fireEvent(document, new Event('selectionchange'));
    const keep = await screen.findByRole('button', { name: 'Keep in Notebook' });
    keep.focus();
    fireEvent.click(keep);
    expect(await screen.findByText('That didn’t save. Try again.')).toBeVisible();
    expect(keep).toHaveFocus();
    fireEvent.click(keep);
    const saved = await screen.findByRole('button', { name: 'Kept in Notebook' });
    expect(saved).toHaveFocus();
    expect(saved).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('link', { name: /Open note/ })).toHaveAttribute('href', '/think?tab=notebook&entryId=clipped-note');
    const payload = { source: 'edition-selection', title: item.title, blocks: [{ type: 'quote', text: excerpt, articleTitle: 'Weekend Readings · Edition 2', sourcePath: '/editions/e1#edition-item-one' }] };
    expect(createNotebookEntry.mock.calls).toEqual([[payload], [payload]]);
  } finally {
    selection.removeAllRanges();
  }
});
it('keeps the selected words for good, on the finding\'s source', async () => {
  keepFrom.mockResolvedValue({ articleId: 'a', highlightId: 'h' });
  render(<Editions />);
  const prose = await screen.findByText(item.finding, findingProse);
  const selection = window.getSelection();
  const range = openingRange(prose, 'Being informed');
  selection.removeAllRanges();
  try {
    selection.addRange(range);
    fireEvent(document, new Event('selectionchange'));
    fireEvent.click(await screen.findByRole('button', { name: 'Keep for good' }));
    expect(await screen.findByRole('button', { name: 'Kept for good' })).toHaveAttribute('aria-disabled', 'true');
    expect(keepFrom).toHaveBeenCalledWith({ url: 'https://example.com/source', title: item.title, text: 'Being informed' });
  } finally {
    selection.removeAllRanges();
  }
});
it('sets a finding aside with Not for me, and Undo brings it back', async () => {
  api.setEditionItemState.mockImplementation(async (_id, itemId, status) => ({ itemId, readerStatus: status, edition: { ...edition, items: [{ ...item, readerStatus: status }] } }));
  render(<Editions />);
  await screen.findByText(item.finding, findingProse);
  fireEvent.click(screen.getByRole('button', { name: 'Not for me' }));
  expect(await screen.findByText(`Set aside: ${item.title}`, { exact: false })).toBeVisible();
  expect(screen.queryByText(item.finding, findingProse)).toBeNull();
  expect(api.setEditionItemState).toHaveBeenCalledWith('e1', 'one', 'dismissed');
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  expect(await screen.findByText(item.finding, findingProse)).toBeVisible();
  expect(api.setEditionItemState).toHaveBeenLastCalledWith('e1', 'one', 'new');
});
it('ends with what you kept and what comes next', async () => {
  const closed = { ...edition, windowStart: '2026-09-01', windowEnd: '2026-09-07', items: [item, { ...item, itemId: 'two', title: 'Second', finding: 'Another finding.' }] };
  api.getEdition.mockResolvedValue(closed); api.listEditions.mockResolvedValue([closed]);
  render(<Editions />); await screen.findByText(item.finding, findingProse);
  expect(screen.getByText('That’s the whole issue.')).toBeVisible();
  expect(screen.getByText('Edition 3 covers Sep 8 – 14')).toBeVisible();
  api.saveEditionItem.mockResolvedValue({ edition: { ...closed, items: [{ ...item, savedArticleId: 'article' }, closed.items[1]] }, readable: true });
  fireEvent.click(within(articleFor(item.title)).getByRole('button', { name: 'Keep' }));
  expect(await screen.findByText('You kept 1 of 2. That’s the whole issue.')).toBeVisible();
});
it('does not insert new filings until Show, even when Keep returns the newer issue', async () => {
  jest.useFakeTimers();
  render(<Editions />);
  await screen.findByText(item.finding, findingProse);
  const newer = { ...edition, items: [{ ...item, itemId: 'two', title: 'An arrival' }, item] };
  api.getEdition.mockResolvedValue(newer);
  await act(async () => { jest.advanceTimersByTime(60000); });
  expect(screen.queryByRole('heading', { name: 'An arrival' })).toBeNull();
  api.saveEditionItem.mockResolvedValue({ edition: { ...newer, items: newer.items.map(i => i.itemId === 'one' ? { ...i, savedArticleId: 'article' } : i) }, readable: false });
  fireEvent.click(screen.getByRole('button', { name: 'Keep' }));
  await screen.findByRole('link', { name: '✓ Kept in your Library' });
  expect(screen.getByRole('link', { name: '✓ Kept in your Library' })).toHaveAttribute('href', '/library?articleId=article');
  expect(screen.getByText(/Saved the link/)).toBeVisible();
  expect(screen.queryByRole('heading', { name: 'An arrival' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Something new came in · Show' }));
  expect(screen.getByRole('heading', { name: 'An arrival' })).toBeVisible();
  jest.useRealTimers();
});
it('Source opens as its own power, with a URL', async () => {
  render(<Editions />); await screen.findByText(item.finding, findingProse);
  fireEvent.click(screen.getByRole('button', { name: 'Read the source' }));
  expect(mockNavigate).toHaveBeenLastCalledWith('/editions/e1?item=one&source=1', undefined);
});
it('opens the source beside a finding when the URL says so', async () => {
  mockSearch = 'item=one&source=1';
  render(<Editions />);
  const reader = within(await screen.findByRole('dialog'));
  expect(await reader.findByText(item.finding)).toBeVisible();
  expect(await screen.findByText(/Readable article text is not available/)).toBeVisible();
  expect(screen.getByRole('link', { name: 'Open original ↗' })).toHaveAttribute('href', item.url);
  fireEvent.keyDown(screen.getByRole('button', { name: 'Back to finding' }), { key: 'Escape' });
  expect(mockNavigate).toHaveBeenLastCalledWith('/editions/e1?item=one', { replace: true });
});
const passage = 'Measured under the original conditions.';
const openPassage = async repeated => {
  mockSearch = 'item=one&source=1';
  api.getEdition.mockResolvedValue({ ...edition, items: [{ ...item, passage, passageCheck: 'found', savedArticleId: 'saved' }] });
  api.readEditionItem.mockResolvedValue({ savedArticleId: 'saved', passageCheck: 'found', content: `<p>Lead. ${passage} Remaining text.</p>${repeated ? `<p>${passage}</p>` : ''}` });
  render(<Editions />);
  const dialog = await screen.findByRole('dialog');
  await within(dialog).findByRole('heading', { name: 'Saved article' });
  return within(dialog);
};

it('links to the article without marking a passage repeated in the saved copy', async () => {
  const reader = await openPassage(true);
  expect(reader.queryByText(/.+/, { selector: 'mark' })).toBeNull();
  expect(reader.getByText(/could not be located exactly/)).toBeVisible();
  expect(reader.getByRole('link', { name: /Open saved article in Library/ })).toHaveAttribute('href', '/library?articleId=saved');
});

it('marks the unique checked passage in its original sentence and links to it', async () => {
  const reader = await openPassage(false);
  const mark = reader.getByText(passage, { selector: 'mark' });
  const surrounding = reader.getByText((_, node) => node.textContent === `Lead. ${passage} Remaining text.`, { selector: 'p' });
  expect(surrounding).toContainElement(mark);
  const href = reader.getByRole('link', { name: /Open saved passage in Library/ }).getAttribute('href');
  expect(JSON.parse(decodeURIComponent(href.split('#passage=')[1]))).toMatchObject({ articleId: 'saved', text: passage });
});
it('Later calls the real API and a partial failure remains actionable', async () => {
  api.saveEditionItemLater.mockResolvedValue({ placed: false, edition: { ...edition, items: [{ ...item, savedArticleId: 'article' }] } });
  render(<Editions />); await screen.findByText(item.finding, findingProse);
  fireEvent.click(within(articleFor(item.title)).getByRole('button', { name: '+ Up next' }));
  expect(await screen.findByText(/could not add it to Up next/)).toBeVisible();
  expect(api.saveEditionItemLater).toHaveBeenCalledWith('e1', 'one');
  expect(screen.getByText(item.finding, findingProse)).toBeVisible();
});
it('resolves a direct issue older than the stand limit', async () => {
  mockId = 'old'; api.getEdition.mockResolvedValue({ ...edition, _id: 'old', profile: 'older', title: 'Older paper', profileLabel: 'Older paper' });
  render(<Editions />); expect(await screen.findByRole('heading', { name: 'Older paper', level: 1 })).toBeVisible();
  expect(api.getEdition).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('link', { name: 'Older paper' })).toHaveAttribute('href', '/editions?paper=older');
});
it('does not let a poll started before Keep restore an older Library state', async () => {
  jest.useFakeTimers();
  render(<Editions />);
  await screen.findByText(item.finding, findingProse);
  let finishPoll;
  api.getEdition.mockReturnValue(new Promise(resolve => { finishPoll = resolve; }));
  await act(async () => { jest.advanceTimersByTime(60000); });
  api.saveEditionItem.mockResolvedValue({ edition: { ...edition, items: [{ ...item, savedArticleId: 'article' }] }, readable: true });
  fireEvent.click(screen.getByRole('button', { name: 'Keep' }));
  await screen.findByRole('link', { name: '✓ Kept in your Library' });
  await act(async () => finishPoll({ ...edition, throughLine: 'A new editorial line.' }));
  fireEvent.click(screen.getByRole('button', { name: 'Something new came in · Show' }));
  expect(screen.getByRole('link', { name: '✓ Kept in your Library' })).toBeVisible();
  jest.useRealTimers();
});
it('prints the reader’s layer: the plain line, the figures, a checked passage, and an honest note for one that is not', async () => {
  const layered = {
    ...item,
    plain: 'Debate gets better when each agent picks how closely to look.',
    sourceKind: 'preprint',
    confidence: 'moderate',
    figures: [{ label: 'accuracy gain', value: '1.5–3.2%' }],
    passage: 'improved accuracy by 1.5–3.2%',
    passageCheck: 'found'
  };
  const missing = { ...item, itemId: 'two', section: 'limits', title: 'A misquote', passage: 'words the source never said', passageCheck: 'missing', filedBy: 'Codex job', filedByRuntime: 'codex' };
  api.getEdition.mockResolvedValue({ ...edition, headline: 'Debate gains; recovery lags.', items: [layered, missing] });
  render(<Editions />);
  expect(await screen.findByRole('heading', { level: 2, name: 'Debate gets better when each agent picks how closely to look.' })).toBeVisible();
  expect(screen.getByRole('heading', { level: 1, name: 'Debate gains; recovery lags.' })).toBeVisible();
  const margin = within(articleFor(layered.plain)).getByRole('complementary', { name: 'About this finding' });
  expect(within(margin).getByRole('link', { name: item.title })).toHaveAttribute('href', '/editions/e1?item=one&source=1');
  expect(within(margin).getByText('Research preprint. Not yet peer reviewed.')).toBeVisible();
  expect(within(margin).getByText('A real signal, not a settled fact.')).toBeVisible();
  expect(screen.getByText('1.5–3.2%')).toBeVisible();
  expect(screen.getByText('accuracy gain')).toBeVisible();
  expect(screen.getByText('improved accuracy by 1.5–3.2%').tagName).toBe('BLOCKQUOTE');
  expect(screen.getByText(/quoted a passage the source does not contain/)).toBeVisible();
  expect(screen.queryByText('words the source never said')).toBeNull();
});
it('names the one highlight you already hold, but only for the finding in focus', async () => {
  mockSearch = 'item=one';
  api.getEditionHeld.mockResolvedValue({ held: { highlightId: 'h1', text: 'Using information is a skill.', articleId: 'a1', articleTitle: 'On practice' } });
  render(<Editions />);
  expect(await screen.findByRole('link', { name: '“Using information is a skill.”' })).toHaveAttribute('href', '/library?articleId=a1&highlightId=h1');
  expect(api.getEditionHeld).toHaveBeenCalledTimes(1);
  expect(api.getEditionHeld).toHaveBeenCalledWith('e1', 'one');
});
it('says what became of the last watch list, and keeps the paper’s threads at the run', async () => {
  const before = { ...edition, _id: 'before', number: 1, windowStart: '2026-08-25', windowEnd: '2026-08-31', watchNext: ['A replication', 'A price cut'] };
  const after = { ...edition, number: 2, watchNext: ['A second lab'], followUps: [{ watch: 'A replication', status: 'happened', note: 'Two labs, same result.' }] };
  api.getEdition.mockResolvedValue(after);
  api.listEditions.mockResolvedValue([after, before]);
  const { unmount } = render(<Editions />);
  expect(await screen.findByRole('heading', { name: 'Since Edition 1' })).toBeVisible();
  expect(screen.getByText('Two labs, same result.')).toBeVisible();
  unmount();
  mockId = undefined; mockSearch = 'paper=weekend';
  render(<Editions />);
  const watching = await screen.findByRole('region', { name: 'What this paper is watching' });
  expect(within(watching).getAllByRole('link').map(link => link.textContent)).toEqual(['A second lab', 'A price cut', 'A replication', 'Edition 2']);
  expect(within(watching).getByRole('link', { name: 'A replication' })).toHaveAttribute('href', '/editions/before');
  expect(within(watching).getByRole('link', { name: 'Edition 2' })).toHaveAttribute('href', '/editions/e1');
  expect(within(watching).getByText('Settled')).toBeVisible();
});

it('offers a clearly labelled fictional issue before asking an agent or saving anything', async () => {
  mockId = undefined;
  api.listEditions.mockResolvedValue([]);
  render(<Editions />);
  expect(await screen.findByRole('heading', { name: 'Editions' })).toBeVisible();
  expect(screen.getByText('Fictional sample')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /Read the sample/ }));
  expect(screen.getByText('What’s missing?')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /Back to cover/ }));
  expect(api.createEditionProfile).not.toHaveBeenCalled();
  expect(screen.getByText('An example finding')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Connect an agent' })).toHaveAttribute('href', '/connections#agents');
});
it('prints your last word on the previous issue as a letter, its year in the ear, and stamps a late filing', async () => {
  const last = { ...edition, _id: 'e0', number: 1, windowStart: '2026-08-25', windowEnd: '2026-08-31', items: [] };
  const late = { ...item, itemId: 'late', title: 'Filed after press', finding: 'A finding that missed the press.', filedAt: '2026-09-09T10:00:00Z' };
  const closed = { ...edition, windowEnd: '2026-09-07', items: [{ ...item, filedAt: '2026-09-03T10:00:00Z' }, late] };
  api.listEditions.mockResolvedValue([last, closed]); api.getEdition.mockResolvedValue(closed);
  api.getEditionThoughts.mockImplementation(id => Promise.resolve(id === 'e0' ? [{ itemId: '', content: 'Recovery is the real skill.' }] : []));
  render(<Editions />); await screen.findByText(item.finding, findingProse);
  const letter = await screen.findByRole('complementary', { name: 'Letters' });
  expect(letter).toHaveTextContent('Recovery is the real skill.You, after Edition 1');
  expect(screen.getByText('Vol. I · Est. August 2026')).toBeVisible();
  expect(within(articleFor(late.title)).getByText('Late edition')).toBeVisible();
  expect(within(articleFor(item.title)).queryByText('Late edition')).toBeNull();
});

it('keeps an issue made from your own marks on the stand, even with no paper, and its back issues', async () => {
  mockId = undefined; api.listEditions.mockResolvedValue([]);
  readUnderneathMonths.mockResolvedValue(['2026-11', '2026-10']);
  render(<Editions />);
  const own = within(await screen.findByRole('region', { name: /^Underneath, November/ }));
  expect(own.getByRole('link', { name: /^Underneath, November/ })).toHaveAttribute('href', '/editions/underneath/2026-11');
  expect(own.getByRole('link', { name: /^October/ })).toHaveAttribute('href', '/editions/underneath/2026-10');
});

it('typesets a real paper and keeps the brief available after a reload', async () => {
  mockId = undefined;
  api.listEditions.mockResolvedValue([]);
  api.createEditionProfile.mockImplementation(async row => row);
  const { unmount } = render(<Editions />);
  const topic = await screen.findByLabelText('What do you want to follow?');
  fireEvent.change(topic, { target: { value: 'City life' } });
  expect(screen.getByRole('heading', { name: 'City life' })).toBeVisible();
  expect(screen.queryByText('An example finding')).toBeNull();
  fireEvent.click(screen.getByRole('radio', { name: /monthly/i }));
  fireEvent.click(screen.getByRole('button', { name: /Create paper/ }));
  const brief = await screen.findByLabelText('Agent brief');
  expect(api.createEditionProfile).toHaveBeenCalledWith(expect.objectContaining({
    key: expect.stringMatching(/^paper_[a-f0-9]{32}$/), title: 'City life', cadence: 'monthly',
    sections: expect.arrayContaining([expect.objectContaining({ key: 'counterevidence' })])
  }));
  const profile = api.createEditionProfile.mock.calls[0][0];
  expect(brief.value).toContain(profile.key);
  expect(brief.value).toContain('file_edition_items');
  unmount();
  api.listEditionProfiles.mockResolvedValue([profile]);
  render(<Editions />);
  fireEvent.click(await screen.findByRole('button', { name: /City life · View brief/ }));
  expect(screen.getByLabelText('Agent brief').value).toContain(profile.key);
  expect(api.createEditionProfile).toHaveBeenCalledTimes(1);
});

it('does not overwrite a topic and keeps input when saving fails', async () => {
  mockId = undefined;
  api.listEditions.mockResolvedValue([]);
  api.listEditionProfiles.mockResolvedValue([{ key: 'existing', title: 'City life' }]);
  api.createEditionProfile.mockRejectedValueOnce(new Error('offline'));
  render(<Editions />);
  fireEvent.click(await screen.findByRole('button', { name: /New paper/ }));
  const topic = screen.getByLabelText('What do you want to follow?');
  fireEvent.change(topic, { target: { value: ' City Life ' } });
  fireEvent.click(screen.getByRole('button', { name: /Create paper/ }));
  expect(screen.getByRole('alert')).toHaveTextContent('already have');
  expect(api.createEditionProfile).not.toHaveBeenCalled();
  fireEvent.change(topic, { target: { value: 'Civic life' } });
  fireEvent.click(screen.getByRole('button', { name: /Create paper/ }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Try again');
  expect(topic).toHaveValue('Civic life');
  expect(api.createEditionProfile).toHaveBeenCalledTimes(1);
});

it('links a follow-up to both the issue that asked and the one that answered', async () => {
  mockId = undefined;
  const watch = 'Will the reading room open?';
  api.listEditions.mockResolvedValue([
    { ...edition, _id: 'other', profile: 'other', profileLabel: 'Other paper' },
    { ...edition, _id: 'last', windowStart: '2026-08-25', number: 1, watchNext: [watch] },
    { ...edition, followUps: [{ watch, status: 'happened', note: 'Opened Friday.' }], watchNext: ['After hours?'] }
  ]);
  render(<Editions />);
  fireEvent.click(await screen.findByRole('button', { name: 'Follow-ups' }));
  expect(screen.getByText(watch)).toBeVisible();
  expect(screen.getByText(/Opened Friday/)).toBeVisible();
  expect(screen.getByText('After hours?')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Edition 1' })).toHaveAttribute('href', '/editions/last');
  expect(screen.getAllByRole('link', { name: 'Edition 2' })[0]).toHaveAttribute('href', '/editions/e1');
});

it('recovers profile loading before offering creation and keeps an active paper’s brief', async () => {
  mockId = undefined;
  api.listEditionProfiles.mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue([{ key: 'weekend', title: 'Weekend Readings', cadence: 'weekly' }]);
  render(<Editions />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t load your paper briefs');
  expect(screen.queryByRole('button', { name: /New paper/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  fireEvent.click(await screen.findByText('Paper briefs (1)'));
  fireEvent.click(screen.getByRole('button', { name: /Weekend Readings · View brief/ }));
  expect(screen.getByLabelText('Agent brief').value).toContain('watchNext');
});

it('lets a reader inspect a checked section even with no findings in the issue', async () => {
  twoPapers();
  mockSearch = 'open=weekend';
  api.getEdition.mockResolvedValue({ ...edition, items: [], silences: [{ key: 'ideas', state: 'checked' }] });
  render(<Editions />);
  expect(await screen.findByRole('link', { name: 'Read the whole issue →' })).toHaveAttribute('href', '/editions/e1');
});

it('starts a direct read alongside its issue, reuses it, and opens without waiting for the stand', async () => {
  mockSearch = 'item=one&source=1';
  let openIssue, finishRead;
  api.listEditions.mockReturnValue(new Promise(() => {}));
  api.getEdition.mockReturnValue(new Promise(resolve => { openIssue = resolve; }));
  api.readEditionItem.mockReturnValue(new Promise(resolve => { finishRead = resolve; }));
  render(<Editions />);
  expect(api.listEditions).toHaveBeenCalledTimes(1);
  expect(api.listEditions).toHaveBeenCalledWith({ limit: 500, open: 'directory' });
  expect(api.getEdition).toHaveBeenCalledWith('e1');
  expect(api.readEditionItem).toHaveBeenCalledWith('e1', 'one', expect.anything());
  await act(async () => openIssue(edition));
  const reader = within(screen.getByRole('dialog'));
  expect(reader.getByText('Opening the source…')).toBeVisible();
  await act(async () => finishRead({ content: '<p>Here before the stand.</p>' }));
  expect(reader.getByText('Here before the stand.')).toBeVisible();
  expect(api.readEditionItem).toHaveBeenCalledTimes(1);
  expect(api.saveEditionItem).not.toHaveBeenCalled();
});

it('opens an already printed cover immediately and reads on navigation alone', async () => {
  const ai = twoPapers();
  mockSearch = 'open=ai';
  api.listEditions.mockResolvedValue([edition, { ...ai, filings: [] }]);
  api.readEditionItem.mockResolvedValue({ content: '<p>The report.</p>' });
  const { rerender } = render(<Editions />);
  const spread = await screen.findByRole('region', { name: 'This Week in AI, opened' });
  const link = within(within(spread).getByRole('list')).getByRole('link', { name: 'Agents finish the task' });
  fireEvent.mouseEnter(link);
  fireEvent.focus(link);
  expect(api.readEditionItem).not.toHaveBeenCalled();
  mockId = 'ai';
  mockSearch = new URL(link.href).search;
  rerender(<Editions />);
  const reader = within(screen.getByRole('dialog'));
  expect(reader.getByText('It tests the view you hold on agents.')).toBeVisible();
  expect(await reader.findByText('The report.')).toBeVisible();
  expect(api.readEditionItem).toHaveBeenCalledTimes(1);
  expect(api.getEdition).not.toHaveBeenCalled();
  expect(api.listEditions).toHaveBeenCalledTimes(1);
});

it('abandons a pending source when navigating to another finding', async () => {
  mockSearch = 'item=one&source=1';
  let finishRead;
  api.readEditionItem.mockReturnValueOnce(new Promise(resolve => { finishRead = resolve; }))
    .mockResolvedValue({ content: '<p>Second source.</p>' });
  api.getEdition.mockResolvedValue({ ...edition, items: [item, { ...item, itemId: 'two', title: 'Second' }] });
  const { rerender } = render(<Editions />);
  await screen.findByRole('dialog');
  const signal = api.readEditionItem.mock.calls[0][2];
  mockSearch = 'item=two&source=1';
  rerender(<Editions />);
  expect(signal.aborted).toBe(true);
  await act(async () => finishRead({ content: '<p>First source.</p>' }));
  expect(screen.getByText('Second source.')).toBeVisible();
  expect(screen.queryByText('First source.')).toBeNull();
});

it('compares a warm issue without stand summaries and waits for Show before inserting late filings', async () => {
  mockId = undefined;
  api.listEditions.mockResolvedValue([{ ...edition, filings: [{ section: 'ideas' }] }]);
  jest.useFakeTimers();
  try {
    const { rerender } = render(<Editions />);
    await screen.findByRole('heading', { name: 'Weekend Readings' });
    mockId = 'e1';
    rerender(<Editions />);
    expect(screen.getByText(item.finding, findingProse)).toBeVisible();
    expect(api.getEdition).not.toHaveBeenCalled();
    await act(async () => { jest.advanceTimersByTime(60000); });
    expect(api.getEdition).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Something new came in/)).toBeNull();
    api.getEdition.mockResolvedValue({ ...edition, items: [item, { ...item, itemId: 'late', title: 'Late news' }] });
    await act(async () => { jest.advanceTimersByTime(60000); });
    expect(screen.queryByRole('heading', { name: 'Late news' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Something new came in · Show' }));
    expect(screen.getByRole('heading', { name: 'Late news' })).toBeVisible();
  } finally {
    jest.useRealTimers();
  }
});

it('shows empty saved links without visiting any article or opening a publisher', async () => {
  mockSearch = 'item=one&source=0';
  api.getEdition.mockResolvedValue({ ...edition, items: [
    { ...item, savedArticleId: 'link', savedLinkOnly: true },
    { ...item, itemId: 'two', savedArticleId: 'full' }
  ] });
  render(<Editions />);
  expect(await screen.findByText(/Saved the link/)).toBeVisible();
  expect(backendApi.get).not.toHaveBeenCalled();
  expect(api.readEditionItem).not.toHaveBeenCalled();
});

it('reads a source without saving and closes without creating a Library article', async () => {
  mockSearch = 'item=one&source=1';
  api.readEditionItem.mockResolvedValue({ content: '<p>Transient text.</p><script>hidden()</script>' });
  render(<Editions />);
  const reader = within(await screen.findByRole('dialog'));
  expect(await reader.findByText('Transient text.')).toBeVisible();
  expect(reader.queryByText('hidden()')).toBeNull();
  expect(api.readEditionItem).toHaveBeenCalledWith('e1', 'one', expect.anything());
  fireEvent.click(reader.getByRole('button', { name: 'Close without saving' }));
  expect(mockNavigate).toHaveBeenCalledWith('/editions/e1?item=one', { replace: true });
  expect(api.saveEditionItem).not.toHaveBeenCalled();
  expect(api.saveEditionItemLater).not.toHaveBeenCalled();
});

it('keeps only by choice, preserves the text and lets a failed save be retried', async () => {
  mockSearch = 'item=one&source=1';
  api.readEditionItem.mockResolvedValue({ content: '<p>A long walk home.</p>' });
  api.saveEditionItem.mockRejectedValueOnce(new Error()).mockResolvedValueOnce({
    readable: true, edition: { ...edition, items: [{ ...item, savedArticleId: 'walk' }] }
  });
  render(<Editions />);
  const reader = within(await screen.findByRole('dialog'));
  await reader.findByText('A long walk home.');
  expect(api.saveEditionItem).not.toHaveBeenCalled();
  fireEvent.click(reader.getByRole('button', { name: 'Keep in Library' }));
  expect(await reader.findByRole('alert')).toHaveTextContent('Please retry');
  fireEvent.click(reader.getByRole('button', { name: 'Keep in Library' }));
  expect(await reader.findByText('✓ In your Library')).toBeVisible();
  expect(reader.getByText('A long walk home.')).toBeVisible();
  expect(reader.getByRole('link', { name: /Open saved article/ })).toHaveAttribute('href', '/library?articleId=walk');
  expect(api.saveEditionItem).toHaveBeenCalledWith('e1', 'one');
  expect(api.readEditionItem).toHaveBeenCalledTimes(1);
});

it('can keep newly available text on a previously saved link without saving on open', async () => {
  mockSearch = 'item=one&source=1';
  const linked = { ...edition, items: [{ ...item, savedArticleId: 'link', savedLinkOnly: true }] };
  api.getEdition.mockResolvedValue(linked);
  api.readEditionItem.mockResolvedValue({ savedArticleId: null, content: '<p>Back in print.</p>' });
  api.saveEditionItem.mockResolvedValue({ readable: true, edition: linked });
  render(<Editions />);
  const reader = within(await screen.findByRole('dialog'));
  await reader.findByText('Back in print.');
  expect(screen.getByText(/Saved the link/)).toBeVisible();
  expect(api.saveEditionItem).not.toHaveBeenCalled();
  fireEvent.click(reader.getByRole('button', { name: 'Keep in Library' }));
  expect(await reader.findByText('✓ In your Library')).toBeVisible();
  expect(reader.getByRole('link', { name: /Open saved article/ })).toHaveAttribute('href', '/library?articleId=link');
  expect(screen.queryByText(/Saved the link/)).toBeNull();
  expect(api.saveEditionItem).toHaveBeenCalledTimes(1);
});

it('recovers from an unreadable source and recognizes an existing Library copy by URL', async () => {
  mockSearch = 'item=one&source=1';
  api.readEditionItem.mockRejectedValueOnce(new Error()).mockResolvedValueOnce({
    content: '<p>An existing copy.</p>', savedArticleId: 'known'
  });
  render(<Editions />);
  const reader = within(await screen.findByRole('dialog'));
  fireEvent.click(await reader.findByRole('button', { name: 'Try again' }));
  await reader.findByText('An existing copy.');
  expect(reader.queryByRole('button', { name: 'Keep in Library' })).toBeNull();
  expect(reader.getByRole('link', { name: /Open saved article/ })).toHaveAttribute('href', '/library?articleId=known');
  expect(api.saveEditionItem).not.toHaveBeenCalled();
});

it.each([null, 'bare-link'])('reads before keeping in Power through, then advances (saved ID %s)', async savedArticleId => {
  mockId = undefined;
  mockSearch = 'power=1';
  api.getEditionInbox.mockResolvedValue({ items: [
    { ...item, editionId: 'e1', savedArticleId }, { ...item, editionId: 'e1', itemId: 'two', title: 'Another piece' }
  ] });
  api.readEditionItem.mockResolvedValue({ content: '<p>From the publisher.</p>' });
  api.saveEditionItem.mockResolvedValue({ readable: true });
  render(<Editions />);
  await screen.findByRole('heading', { name: item.title });
  fireEvent.keyDown(document, { key: 'o' });
  const reader = within(await screen.findByRole('dialog'));
  await reader.findByText('From the publisher.');
  expect(api.saveEditionItem).not.toHaveBeenCalled();
  fireEvent.click(reader.getByRole('button', { name: 'Keep in Library' }));
  expect(await screen.findByRole('heading', { name: 'Another piece' })).toBeVisible();
  expect(api.saveEditionItem).toHaveBeenCalledWith('e1', 'one');
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('does not fetch the publisher on a thought or while browsing a list', async () => {
  render(<Editions />);
  fireEvent.click(await screen.findByRole('button', { name: 'Your thought' }));
  const reader = within(await screen.findByRole('dialog'));
  expect(api.readEditionItem).not.toHaveBeenCalled();
  fireEvent.click(reader.getByRole('tab', { name: 'Source' }));
  await waitFor(() => expect(api.readEditionItem).toHaveBeenCalledTimes(1));
});

it('takes a direct issue request once, without preparing a publisher read or another account’s issue', async () => {
  prepareEditions('e1');
  expect(api.getEdition).toHaveBeenCalledWith('e1');
  expect(api.readEditionItem).not.toHaveBeenCalled();
  const { unmount } = render(<Editions />);
  expect(await screen.findByText(item.finding, findingProse)).toBeVisible();
  expect(api.getEdition).toHaveBeenCalledTimes(1);
  unmount();

  prepareEditions('e1');
  endSession();
  api.getEdition.mockResolvedValue({ ...edition, items: [{ ...item, finding: 'A different account.' }] });
  render(<Editions />);
  expect(await screen.findByText('A different account.', findingProse)).toBeVisible();
  expect(screen.queryByText(item.finding, findingProse)).toBeNull();
  expect(api.getEdition).toHaveBeenCalledTimes(3);
});

it('reopens the last stand while it refreshes, without sharing it across sessions', async () => {
  mockId = undefined;
  const heading = { name: 'Weekend Readings' };
  prepareEditions();
  expect(api.listEditions).toHaveBeenCalledTimes(1);
  const { unmount } = render(<Editions />);
  expect(await screen.findByRole('heading', heading)).toBeVisible();
  expect(api.listEditions).toHaveBeenCalledTimes(1);
  unmount();

  let finish;
  api.listEditions.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const { unmount: closeAgain } = render(<Editions />);
  expect(screen.getByRole('heading', heading)).toBeVisible();
  await act(async () => finish([{ ...edition, headline: 'A new filing' }]));
  expect(screen.getByRole('heading', { name: 'A new filing' })).toBeVisible();
  closeAgain();

  endSession();
  api.listEditions.mockReturnValueOnce(new Promise(() => {}));
  render(<Editions />);
  expect(screen.queryByText('A new filing')).toBeNull();
  expect(screen.getByText('Opening your papers…')).toBeVisible();
});

it('discards a direct issue that finishes after the reader signs out', async () => {
  let finish;
  api.getEdition.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  prepareEditions('e1');
  render(<Editions />);
  await waitFor(() => expect(screen.getByTestId('editions-stand')).toBeVisible());
  endSession();
  await act(async () => finish(edition));
  expect(screen.queryByText(item.finding, findingProse)).toBeNull();
  expect(api.getEdition).toHaveBeenCalledTimes(1);
});

it('refreshes a stand overtaken by a reader action and never reopens it after another', async () => {
  mockId = undefined;
  const mark = () => recordLibraryWrite({ method: 'post', url: '/api/editions/e1/items/one/state' });
  let finish;
  api.listEditions.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const { unmount } = render(<Editions />);
  mark();
  await act(async () => finish([{ ...edition, headline: 'Stale paper' }]));
  expect(await screen.findByRole('heading', { name: 'Weekend Readings' })).toBeVisible();
  expect(api.listEditions).toHaveBeenCalledTimes(2);
  unmount();

  mark();
  api.listEditions.mockReturnValueOnce(new Promise(() => {}));
  render(<Editions />);
  expect(screen.getByText('Opening your papers…')).toBeVisible();
});

it('rechecks the stand immediately when leaving Power through after marking an item', async () => {
  mockId = undefined;
  mockSearch = 'power=1';
  api.getEditionInbox.mockResolvedValueOnce({ items: [{ ...item, editionId: 'e1' }], remaining: 0 });
  api.setEditionItemState.mockImplementationOnce(async () => {
    recordLibraryWrite({ method: 'post', url: '/api/editions/e1/items/one/state' });
    return {};
  });
  const view = render(<Editions />);
  await screen.findByRole('heading', { name: item.title });
  fireEvent.keyDown(document, { key: 'e' });
  await screen.findByRole('heading', { name: 'All caught up.' });
  expect(api.listEditions).toHaveBeenCalledTimes(1);
  mockSearch = '';
  api.listEditions.mockResolvedValueOnce([{ ...edition, headline: 'Current paper' }]);
  view.rerender(<Editions />);
  expect(await screen.findByRole('heading', { name: 'Current paper' })).toBeVisible();
  expect(api.listEditions).toHaveBeenCalledTimes(2);
});

it('loads only the featured issue and no publisher as papers change', async () => {
  const ai = twoPapers();
  const original = jest.requireActual('../components/editions/editionReadingState');
  readingState.useEdition.mockImplementation((id, kind) => id === 'stand' ? ['stand', jest.fn()] : original.useEdition(id, kind));
  const cover = ai.items.map(({ figures, filedAt }) => ({ figures, filedAt }));
  api.listEditions.mockResolvedValue([{ ...edition, items: undefined, cover: [] }, { ...ai, items: undefined, cover }]);
  const view = render(<Editions />);
  expect(await screen.findByRole('link', { name: /This Week in AI.*46.7%/ })).toHaveAttribute('href', '/editions?open=ai');
  expect(api.listEditions).toHaveBeenCalledWith({ limit: 500, open: 'covers', backIssues: 30 });
  expect(api.getEdition).toHaveBeenCalledTimes(1);
  expect(api.getEdition).toHaveBeenCalledWith('e1', expect.any(AbortSignal));
  expect(api.readEditionItem).not.toHaveBeenCalled();
  mockSearch = 'open=ai';
  view.rerender(<Editions />);
  expect(await screen.findByRole('heading', { name: /In this issue/ })).toBeVisible();
  expect(api.getEdition).toHaveBeenCalledTimes(2);
  expect(api.getEdition).toHaveBeenCalledWith('ai', expect.any(AbortSignal));
  expect(api.getEdition.mock.calls[0][1].aborted).toBe(true);
  expect(api.listEditions).toHaveBeenCalledTimes(1);
  expect(screen.getAllByText(/It tests the view you hold/)[0]).toBeVisible();
});

it('offers the direct issue when opening a magazine from a cover fails', async () => {
  const ai = twoPapers();
  mockSearch = 'open=ai';
  api.listEditions.mockResolvedValue([edition, ai].map(issue => ({ ...issue, items: undefined, cover: [] })));
  api.getEdition.mockRejectedValueOnce(new Error('offline'));
  render(<Editions />);
  expect(await screen.findByRole('link', { name: 'Try the whole issue' })).toHaveAttribute('href', '/editions/ai');
  expect(api.getEdition).toHaveBeenCalledTimes(1);
});

it('preserves a draft brief while switching from the rack to a slow front page', async () => {
  const ai = twoPapers();
  const original = jest.requireActual('../components/editions/editionReadingState');
  readingState.useEdition.mockImplementation(function useReadingState(id, kind) {
    const stand = React.useState('stand');
    const saved = original.useEdition(id, kind);
    return id === 'stand' ? stand : saved;
  });
  api.listEditionProfiles.mockResolvedValue([{ key: 'ai', title: 'This Week in AI' }]);
  api.listEditions.mockResolvedValueOnce([edition, ai].map(issue => ({ ...issue, items: undefined, cover: [] })));
  let finish;
  api.listEditions.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  render(<Editions />);
  fireEvent.click(await screen.findByRole('button', { name: /New paper/ }));
  const topic = 'What do you want to follow?';
  fireEvent.change(screen.getByLabelText(topic), { target: { value: 'Transit' } });
  fireEvent.click(screen.getByRole('button', { name: 'Front page' }));
  expect(screen.getByLabelText(topic)).toHaveValue('Transit');
  await act(async () => { finish([edition, ai]); });
  expect(await screen.findByRole('heading', { name: 'The Noeis Edition' })).toBeVisible();
  expect(screen.getByLabelText(topic)).toHaveValue('Transit');
});

describe('the last closed Newsstand in this tab', () => {
  const token = id => `header.${btoa(JSON.stringify({ id, exp: 4102444800 }))}.signature`;
  const cover = { name: /This Week in AI.*46.7%/ };
  const mount = () => render(<Editions View={EditionsView} />);
  let rows;
  beforeEach(() => {
    const ai = twoPapers();
    localStorage.setItem('token', token('reader'));
    localStorage.setItem('noeis:kept:reader:edition.stand.view', '"stand"');
    readingState.useEdition.mockImplementation(id => [id === 'stand' ? 'stand' : null, jest.fn()]);
    rows = [
      { ...edition, items: undefined, cover: [] },
      { ...ai, items: undefined, cover: [{ ...ai.items[0], readings: [{ filedAt: '2026-10-08T09:00:00Z', note: 'private note' }] }] },
      { ...edition, items: undefined, _id: 'older', windowStart: '2025-01-01', newCount: 1, headline: 'Last year' }
    ];
    api.listEditions.mockResolvedValue(rows);
  });
  afterEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });
  const returnToRack = async () => {
    const { unmount } = mount();
    await screen.findByRole('link', cover);
    unmount();
    api.getEdition.mockClear();
    clearCached(); // A hard reload drops the in-memory stand.
    api.listEditions.mockClear();
  };

  it('paints only the printed fields while the prepared request brings a new issue', async () => {
    await returnToRack();
    const saved = sessionStorage.getItem(COVER_SNAPSHOT);
    for (const text of [token('reader'), item.url, item.finding, 'private note', 'items', 'passage', 'Codex job']) {
      expect(saved).not.toContain(text);
    }
    let finish;
    api.listEditions.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    prepareEditions();
    mount();
    expect(screen.getByRole('link', cover)).toHaveTextContent(/Updated Thu, Oct 8/);
    expect(screen.getByRole('link', { name: /New.*Weekend Readings/ })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Back issues' }));
    expect(screen.getByRole('link', { name: /Last year/ })).toHaveAttribute('href', '/editions/older');
    expect(api.listEditions).toHaveBeenCalledTimes(1);
    expect(api.listEditions).toHaveBeenCalledWith({ limit: 500, open: 'covers', backIssues: 30 });
    expect(api.getEdition).not.toHaveBeenCalled();
    expect(api.readEditionItem).not.toHaveBeenCalled();
    await act(async () => finish([rows[0], { ...rows[1], headline: 'A new issue' }]));
    expect(screen.getByText('A new issue')).toBeVisible();
    expect(screen.queryByText('Last year')).toBeNull();
  });

  it.each([
    ['sign out', endSession],
    ['another token', () => localStorage.setItem('token', token('other'))],
    ['a reader mark', () => recordLibraryWrite({ method: 'post', url: '/api/editions/e1/items/one/state' })],
    ['a save', () => recordLibraryWrite({ method: 'post', url: '/api/editions/e1/items/one/save' })],
    ['damage', () => sessionStorage.setItem(COVER_SNAPSHOT, '{')],
    ['expiry', () => jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 60000)]
  ])('shows no stale rack after %s', async (_, change) => {
    await returnToRack();
    change();
    api.listEditions.mockReturnValueOnce(new Promise(() => {}));
    try {
      mount();
      expect(screen.getByText('Opening your papers…')).toBeVisible();
      expect(sessionStorage.getItem(COVER_SNAPSHOT)).toBeNull();
    } finally {
      jest.restoreAllMocks();
    }
  });

  it('keeps only cover fields when switching from a full front page to the rack', async () => {
    const ai = twoPapers();
    readingState.useEdition.mockImplementation(function useView(id) {
      return React.useState(id === 'stand' ? 'front' : null);
    });
    const backIssues = Array.from({ length: 31 }, (_, index) => ({
      ...edition, _id: 'back' + index, items: undefined, headline: 'Past paper ' + index,
      windowStart: new Date(Date.UTC(2025, 0, 31 - index)).toISOString()
    }));
    api.listEditions.mockResolvedValue([edition, ai, ...backIssues]);
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Newsstand' }));
    const saved = sessionStorage.getItem(COVER_SNAPSHOT);
    expect(saved).toContain('46.7%');
    expect(saved).toContain('Past paper 29');
    expect(JSON.parse(saved).rows).toHaveLength(32);
    expect(saved).not.toContain('Past paper 30');
    expect(saved).not.toContain(item.finding);
    expect(saved).not.toContain(item.url);
    expect(api.listEditions).toHaveBeenCalledTimes(1);
  });

  it('cannot revive a replaced preview while returning from a paper', async () => {
    await returnToRack();
    api.listEditions.mockResolvedValueOnce([rows[0], { ...rows[1], headline: 'Current issue' }])
      .mockResolvedValueOnce([edition])
      .mockReturnValueOnce(new Promise(() => {}));
    const { rerender } = mount();
    await screen.findByText('Current issue');
    mockSearch = 'paper=weekend';
    rerender(<Editions View={EditionsView} />);
    await screen.findByRole('heading', { name: 'Weekend Readings' });
    mockSearch = '';
    rerender(<Editions View={EditionsView} />);
    expect(screen.queryByText('Competence is not recovery')).toBeNull();
    expect(screen.getByText('Opening your papers…')).toBeVisible();
  });

  it('warns about a failed refresh, then replaces the rack with a single full run', async () => {
    await returnToRack();
    api.listEditions.mockRejectedValueOnce(new Error('offline'));
    mount();
    expect(await screen.findByRole('alert')).toHaveTextContent('out of date');
    expect(screen.getByRole('link', cover)).toBeVisible();
    api.listEditions.mockResolvedValueOnce([rows[0]]).mockResolvedValueOnce([edition]);
    fireEvent(document, new Event('visibilitychange'));
    expect(await screen.findByRole('heading', { name: 'Weekend Readings' })).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(sessionStorage.getItem(COVER_SNAPSHOT)).toBeNull();
  });

  it('drops mounted covers and ignores the late refresh after another tab changes accounts', async () => {
    await returnToRack();
    let finish;
    api.listEditions.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }))
      .mockReturnValueOnce(new Promise(() => {}));
    mount();
    expect(screen.getByRole('link', cover)).toBeVisible();
    localStorage.setItem('token', token('other'));
    fireEvent(window, new StorageEvent('storage', { key: 'token' }));
    await act(async () => finish(rows));
    expect(screen.getByText('Opening your papers…')).toBeVisible();
    expect(sessionStorage.getItem(COVER_SNAPSHOT)).toBeNull();
  });

  it('waits for the current issue before opening a selected magazine', async () => {
    await returnToRack();
    mockSearch = 'open=ai';
    api.listEditions.mockReturnValueOnce(new Promise(() => {}));
    mount();
    expect(screen.getByText('Opening your papers…')).toBeVisible();
    expect(api.getEdition).not.toHaveBeenCalled();
  });
});

it('shows progress and a saved reference, with technical credit only in the details', async () => {
  const ai = twoPapers();
  const picked = { ...item, filedBy: 'Noeis CLI on Mac', sourceLabel: 'NoeisCLI on Mac',
    why: 'You saved “A City Remembered”. Compare its maps.', readerStatus: 'opened',
    references: [{ title: 'A City Remembered', articleId: 'book' }] };
  const latest = { ...edition, standfirst: 'Two ways of looking at maps.', items: [
    picked,
    { ...item, itemId: 'two', title: 'Another view', readerStatus: 'later', savedArticleId: 'kept' },
    { ...item, itemId: 'three', title: 'An alternative', readerStatus: 'dismissed' }
  ] };
  mockSearch = 'open=weekend';
  api.listEditions.mockResolvedValue([latest, ai]);
  render(<Editions />);
  const spread = within(await screen.findByRole('region', { name: 'Weekend Readings, opened' }));
  expect(spread.getByText(latest.standfirst)).toBeVisible();
  expect(spread.getByText('1 of 3 read · 1 saved to Library')).toBeVisible();
  expect(spread.getByRole('link', { name: 'Continue reading →' })).toHaveAttribute('href', '/editions/e1?item=one');
  const story = spread.getByRole('article');
  expect(story).toHaveClass('is-read');
  expect(story).toHaveTextContent('example.com');
  expect(story).not.toHaveTextContent(/noeis\s*cli/i);
  expect(story).toHaveTextContent(picked.finding);
  expect(story).toHaveTextContent(picked.why);
  expect(within(story).getByRole('link', { name: 'A City Remembered' })).toHaveAttribute('href', '/library?articleId=book');
  api.saveEditionItemLater.mockResolvedValueOnce({ placed: true, articleId: 'newly-kept' });
  fireEvent.click(within(story).getByRole('button', { name: /Add .* to Up next/ }));
  expect(await spread.findByText('1 of 3 read · 2 saved to Library')).toBeVisible();
  expect(api.saveEditionItemLater).toHaveBeenCalledWith('e1', 'one');
  fireEvent.click(spread.getByText('Issue details'));
  expect(spread.getByText(/Filed by Noeis CLI on Mac/)).toBeVisible();
  expect(api.readEditionItem).not.toHaveBeenCalled();
});

it('carries the selected issue into the source without fetching it again', async () => {
  const ai = twoPapers();
  mockSearch = 'open=ai';
  api.listEditions.mockResolvedValue([edition, { ...ai, items: undefined, cover: [] }]);
  const view = render(<Editions />);
  const story = await screen.findByRole('link', { name: 'Agents finish the task' });
  expect(api.getEdition).toHaveBeenCalledTimes(1);
  mockSearch = new URL(story.href).search;
  mockId = 'ai';
  view.rerender(<Editions />);
  expect(await screen.findByRole('dialog')).toBeVisible();
  expect(api.getEdition).toHaveBeenCalledTimes(1);
  expect(api.readEditionItem).toHaveBeenCalledTimes(1);
});

it('ignores unrelated keys and finds the last visible story with bounded measurements', async () => {
  const items = Array.from({ length: 40 }, (_, index) => ({
    ...item, itemId: `row-${index}`, title: `Story ${index}`, url: `https://example.org/${index}`
  }));
  api.getEdition.mockResolvedValue({ ...edition, items });
  api.listEditions.mockResolvedValue([]);
  render(<Editions />);
  await screen.findByRole('heading', { name: 'Story 39' });
  const rows = within(screen.getByTestId('edition-read')).getAllByRole('article');
  expect(rows).toHaveLength(40);
  const measured = jest.fn();
  rows.forEach((row, index) => {
    row.getBoundingClientRect = () => { measured(); return { bottom: 160 + (index - 38) * 50 }; };
  });
  fireEvent.keyDown(document, { key: 'Shift' });
  expect(measured).not.toHaveBeenCalled();
  fireEvent.keyDown(document, { key: 'o' });
  expect(mockNavigate).toHaveBeenCalledWith('/editions/e1?item=row-39&source=1', undefined);
  expect(measured.mock.calls.length).toBeLessThanOrEqual(6);
});
