import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import WorkNotes from './WorkNotes';
import api from '../api';
import { forgetWorkSession } from './workSessions';
import { createWorkSession, draftKey } from './workSession';
import { runInNovember2026 } from './testClock';

// ⌘S saves now; a quiet save mark has nothing to say until it is done.
const saveNow = () => fireEvent.keyDown(document, { key: 's', metaKey: true });
const saved = () => waitFor(() => expect(document.querySelector('.save-mark[data-pending]')).toBeNull());

runInNovember2026();

jest.mock('react-router-dom', () => {
  const React = require('react');
  return { Link: ({ to, children, ...rest }) => <a href={to} {...rest}>{children}</a>, useNavigate: () => jest.fn(), useSearchParams: () => {
    const [search, setSearch] = React.useState(() => global.window.location.search);
    const set = React.useCallback(next => setSearch(new URLSearchParams(next).toString()), []);
    React.useEffect(() => { const moved = () => setSearch(global.window.location.search); global.window.addEventListener('popstate', moved); return () => global.window.removeEventListener('popstate', moved); }, []);
    return [new URLSearchParams(search), set];
  } };
});
jest.mock('../api', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn(), put: jest.fn() }, clearStoredTokens: jest.fn(() => global.localStorage.removeItem('token')) }));
jest.mock('./WorkNoteEditor', () => ({ note, onChange, fresh, heading, returnLine, footer, onRename, onTrash }) => <>{heading}<button onClick={onRename}>Rename</button><button onClick={onTrash}>Delete note</button>{returnLine}<textarea aria-label="Work note writing" autoFocus={fresh} value={note.content || ''} onChange={e => onChange({ content: e.target.value })} />{footer}</>);
const deviceWords = () => JSON.stringify(Object.entries(localStorage).filter(([key]) => key.startsWith(draftKey('owner'))));
const source = { _id: 'a', title: 'Charging windows', content: 'Original account', folder: 'f', revision: 2, occurredOn: '2026-10-26', withText: 'Mira', workingState: { revision: 2, nextTimeLine: { text: '  Check the window.\n', target: null } } };
const older = { ...source, _id: 'b', title: 'Smaller depot', occurredOn: '2026-10-12', workingState: { revision: 1, nextTimeLine: { text: '' } } };
// Opening a note refreshes the session even when its current text is already visible.
const openFrom = trigger => act(async () => { fireEvent.click(trigger); });
const open = async () => {
  render(<WorkNotes />);
  const rail = within(screen.getByRole('complementary', { name: 'Work notes' }));
  fireEvent.click(await rail.findByRole('button', { name: 'Pilot' }));
  await openFrom(rail.getByRole('button', { name: /Charging windows/ }));
  fireEvent.click(screen.getByLabelText('Note information'));
  fireEvent.click(screen.getByRole('region', { name: 'Open' }).querySelector('summary'));
};
beforeEach(() => {
  forgetWorkSession('owner'); forgetWorkSession('other'); jest.clearAllMocks(); window.history.replaceState({}, '', '/think?context=work&date=2026-10-26'); localStorage.clear(); localStorage.setItem('token', `x.${btoa(JSON.stringify({ id: 'owner' }))}.x`);
  api.get.mockResolvedValue({ data: { entries: [source, older], items: [], folders: [{ _id: 'f', name: 'Pilot' }] } });
  api.put.mockImplementation(async (_, body) => ({ data: { ...source, ...body, revision: body.expectedRevision + 1 } }));
  api.post.mockImplementation(async (path, body) => ({ data: path.endsWith('/continue') ? { _id: 'c', title: '', content: '', folder: 'f', occurredOn: '2026-11-02', revision: 0, continuesFromEntryId: 'a', continuationBridge: { entryId: 'a', title: source.title, occurredOn: source.occurredOn, text: source.workingState.nextTimeLine.text } } : { _id: 'new', ...body, revision: 0 } }));
});
test('opens Work without personal rooms; search and inbox are scoped', async () => {
  await open(); expect(screen.queryByText('Partner')).toBeNull();
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'smaller' } });
  expect(within(screen.getByRole('complementary', { name: 'Work notes' })).queryByRole('button', { name: /Charging windows/ })).toBeNull(); expect(screen.getByRole('button', { name: /Smaller depot/ })).toBeInTheDocument();
  expect(api.get.mock.calls.every(([path]) => path.startsWith('/api/work-notes'))).toBe(true);
});
test('the day picker lives on Today only', async () => {
  await open(); expect(screen.getByText('Choose a day')).toBeInTheDocument();
  fireEvent.click(within(screen.getByRole('complementary', { name: 'Work notes' })).getByRole('button', { name: 'Inbox' }));
  expect(screen.queryByText('Choose a day')).toBeNull();
});
test('the picker keeps its disclosure and gives focus to the selected date across weeks and months', async () => {
  window.history.replaceState({}, '', '/work?date=2026-10-31');
  render(<WorkNotes />);
  await screen.findByText('Calendar', { selector: 'summary' });
  const days = within(screen.getByRole('group', { name: 'Calendar navigation' }));
  const saturday = days.getByRole('button', { name: 'Sat 31 Oct' });
  saturday.focus();
  fireEvent.keyDown(saturday, { key: 'ArrowRight' });
  const sunday = days.getByRole('button', { name: 'Sun 1 Nov' });
  expect(sunday).toHaveFocus();
  expect(sunday).toHaveAttribute('aria-pressed', 'true');
  expect(saturday).toHaveAttribute('tabindex', '-1');
  fireEvent.keyDown(sunday, { key: 'ArrowRight' });
  const monday = days.getByRole('button', { name: 'Mon 2 Nov' });
  expect(monday).toHaveFocus();
  fireEvent.keyDown(monday, { key: 'End' });
  expect(days.getByRole('button', { name: 'Sun 8 Nov' })).toHaveFocus();
  expect(screen.getByText('Calendar', { selector: 'summary' }).closest('details')).toHaveAttribute('open');
});
test('new note is untitled and untouched capture closes without creating anything', async () => {
  await open(); fireEvent.click(screen.getByRole('button', { name: 'New note' }));
  expect(screen.getByRole('textbox', { name: 'Work note writing' })).toHaveFocus();
  fireEvent.keyDown(document, { key: 'Escape' }); expect(api.post).not.toHaveBeenCalled();
});
test('source confirmation names exact title, date, with text and line; Escape cancels', async () => {
  await open();
  const returnLine = screen.getByRole('textbox', { name: 'Return line' });
  const writing = screen.getByRole('textbox', { name: 'Work note writing' });
  expect(returnLine).toHaveValue(source.workingState.nextTimeLine.text);
  expect(returnLine.compareDocumentPosition(writing) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /Continue this note/ }));
  const sheet = await screen.findByRole('dialog', { name: 'Continue from this note' });
  expect(within(sheet).getByText('Charging windows')).toBeInTheDocument(); expect(within(sheet).getByText(/Mon 26 Oct/)).toHaveTextContent('Mira');
  expect(sheet.querySelector('blockquote').textContent).toBe(source.workingState.nextTimeLine.text);
  fireEvent.keyDown(document, { key: 'Escape' }); expect(screen.queryByRole('dialog')).toBeNull(); expect(api.post).not.toHaveBeenCalled();
});
test('choose another replaces the sheet; no note exists before explicit confirmation', async () => {
  await open(); fireEvent.click(screen.getByRole('button', { name: /Continue this note/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Choose another note' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Smaller depot/ }));
  expect(screen.getAllByRole('dialog')).toHaveLength(1); expect(api.post).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole('button', { name: 'Continue →' }));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/work-notes/b/continue', expect.objectContaining({ expectedRevision: 2 }), expect.anything()));
});
test('confirm creates one fresh page with immutable line outside editable prose and original intact', async () => {
  await open(); fireEvent.click(screen.getByRole('button', { name: /Continue this note/ }));
  const confirm = await screen.findByRole('button', { name: 'Continue →' }); fireEvent.click(confirm); fireEvent.click(confirm);
  await screen.findByText(/you left yourself/); expect(api.post).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('textbox', { name: 'Work note writing' })).toHaveValue('');
  expect(screen.getByText('Check the window.')).toBeInTheDocument();
  await openFrom(within(screen.getByRole('complementary', { name: 'Work notes' })).getByRole('button', { name: /Charging windows.*26 Oct/ }));
  expect(screen.getByRole('textbox', { name: 'Work note writing' })).toHaveValue('Original account');
});
test('changed source asks for re-review and a new explicit confirmation', async () => {
  api.post.mockRejectedValueOnce({ response: { status: 409, data: { current: { ...source, revision: 3, workingState: { revision: 3, nextTimeLine: { text: 'Changed line' } } } } } });
  await open(); fireEvent.click(screen.getByRole('button', { name: /Continue this note/ })); fireEvent.click(await screen.findByRole('button', { name: 'Continue →' }));
  expect(await screen.findByText(/original changed/i)).toBeInTheDocument(); expect(within(screen.getByRole('dialog')).getByText('Changed line')).toBeInTheDocument(); expect(api.post).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Continue →' })); await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
  expect(api.post.mock.calls[1][1].expectedRevision).toBe(3); expect(api.post.mock.calls[1][1].operationId).not.toBe(api.post.mock.calls[0][1].operationId);
});
test('filing from the place line changes only metadata, and the rail follows the note to its new place', async () => {
  await open(); const place = screen.getByRole('group', { name: 'Where this note lives' });
  fireEvent.click(within(place).getByRole('button', { name: 'Pilot' })); fireEvent.click(within(place).getByRole('button', { name: 'Inbox' }));
  await waitFor(() => expect(api.put).toHaveBeenCalled()); expect(api.put.mock.calls[0][1]).toMatchObject({ folder: null, occurredOn: '2026-10-26', content: 'Original account' });
  expect(await screen.findByText('Filed in the inbox.')).toBeInTheDocument();
  expect(screen.getByRole('group', { name: 'Where this note lives' })).toHaveTextContent(/^In your Inbox, written Mon 26 Oct, with Mira\. File in Pilot or a new folder\./);
  const rail = screen.getByRole('complementary', { name: 'Work notes' });
  expect(within(rail).getByRole('button', { name: /Charging windows/ })).toHaveAttribute('aria-current', 'page');
  expect(within(rail).getByLabelText('1 unfiled')).toBeInTheDocument();
});
test('storage failure keeps page open with copy and recovery choices', async () => {
  await open(); const set = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
  fireEvent.change(screen.getByLabelText('Note title'), { target: { value: 'Unsaved' } });
  fireEvent.click(within(screen.getByRole('complementary', { name: 'Work notes' })).getByRole('button', { name: /^Today/ }));
  expect(screen.getByRole('dialog', { name: 'Keep your writing' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Download a copy' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Stay' })); set.mockRestore();
});

test('development StrictMode remount still loads and edits Work notes', async () => {
  render(<React.StrictMode><WorkNotes /></React.StrictMode>);
  await openFrom(await screen.findByRole('button', { name: /Charging windows/ }));
  expect(screen.getByRole('textbox', { name: 'Work note writing' })).toHaveValue('Original account');
});
test('cancelling changed-source review does not rebase an unseen body onto a newer revision', async () => {
  api.post.mockRejectedValueOnce({ response: { status: 409, data: { current: { ...source, revision: 3, content: 'Other device body', workingState: { revision: 3, nextTimeLine: { text: 'New return line' } } } } } });
  await open(); fireEvent.click(screen.getByRole('button', { name: /Continue this note/ })); fireEvent.click(await screen.findByRole('button', { name: 'Continue →' }));
  await screen.findByText(/original changed/i); fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByRole('textbox', { name: 'Work note writing' })).toHaveValue('Original account');
  fireEvent.change(screen.getByLabelText('Note title'), { target: { value: 'Still my version' } }); saveNow();
  await waitFor(() => expect(api.put).toHaveBeenCalled()); expect(api.put.mock.calls[0][1].expectedRevision).toBe(2);
});
test('conflict review presents server prose without exposing stored HTML markup', async () => {
  await open(); api.put.mockRejectedValue({ response: { status: 409, data: { current: { ...source, revision: 3, content: '<p>Other device <strong>words</strong>.</p>' } } } });
  fireEvent.change(screen.getByLabelText('Note title'), { target: { value: 'Local version' } }); saveNow();
  await screen.findByText('This note was changed somewhere else. Both versions are kept.');
  fireEvent.click(screen.getByText('See the other version'));
  const details = screen.getByText('See the other version').closest('details');
  expect(details.textContent).toContain('Other device words'); expect(details.textContent).not.toContain('<p>'); expect(details.textContent).not.toContain('<strong>');
});

test('pending continuation recovery takes priority over a quick-capture arrival', async () => {
  localStorage.setItem(`${draftKey('owner')}:continuation`, JSON.stringify({ source, operationId: 'pending', occurredOn: '2026-10-26' }));
  window.history.replaceState({}, '', '/think?context=work&capture=1');
  render(<WorkNotes />);
  await screen.findByRole('dialog', { name: 'Continue from this note' });
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  expect(screen.queryByRole('dialog', { name: 'Work inbox · private' })).toBeNull(); expect(api.post).not.toHaveBeenCalled();
});
test('Cancel and reopening Continue restore the uncertain request and prevent choosing a new source', async () => {
  api.post.mockRejectedValueOnce(new Error('lost reply'));
  await open(); fireEvent.click(screen.getByRole('button', { name: /Continue this note:/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Continue →' })); await screen.findByText('lost reply');
  const original = api.post.mock.calls[0][1].operationId;
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'smaller' } });
  fireEvent.click(within(screen.getByRole('complementary', { name: 'Work notes' })).getByRole('button', { name: /Smaller depot/ }));
  fireEvent.click(screen.getByRole('button', { name: /Continue this note:/ }));
  const dialog = await screen.findByRole('dialog', { name: 'Continue from this note' });
  expect(within(dialog).getByText('Charging windows')).toBeInTheDocument();
  expect(within(dialog).getByRole('button', { name: 'Choose another note' })).toBeDisabled();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Continue →' }));
  await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
  expect(api.post.mock.calls[1][1].operationId).toBe(original);
});
test('account lock truthfully retains memory-only writing and unlocks when its original owner returns', async () => {
  await open(); const originalSet = Storage.prototype.setItem;
  const set = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(function(key, value) {
    if (key.startsWith(draftKey('owner'))) throw new Error('quota'); originalSet.call(this, key, value);
  });
  fireEvent.change(screen.getByLabelText('Note title'), { target: { value: 'Only in this page' } });
  localStorage.setItem('token', `x.${btoa(JSON.stringify({ id: 'other' }))}.x`);
  fireEvent(window, new StorageEvent('storage', { key: 'token' }));
  expect(screen.getByText(/not saved on this device/i)).toBeInTheDocument();
  expect(screen.queryByDisplayValue('Only in this page')).toBeNull();
  expect(screen.getByRole('button', { name: 'Log in to that account' })).toBeInTheDocument();
  set.mockRestore(); localStorage.setItem('token', `x.${btoa(JSON.stringify({ id: 'owner' }))}.renewed`);
  fireEvent(window, new StorageEvent('storage', { key: 'token' }));
  expect(await screen.findByDisplayValue('Only in this page')).toBeInTheDocument();
});

test('existing inline login restores original-owner memory with refreshed captured credentials', async () => {
  await open(); const originalSet = Storage.prototype.setItem;
  const set = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(function(key, value) {
    if (key.startsWith(draftKey('owner'))) throw new Error('quota'); originalSet.call(this, key, value);
  });
  fireEvent.change(screen.getByLabelText('Note title'), { target: { value: 'Recover these words' } });
  localStorage.setItem('token', `x.${btoa(JSON.stringify({ id: 'other' }))}.x`);
  fireEvent(window, new StorageEvent('storage', { key: 'token' }));
  fireEvent.click(screen.getByRole('button', { name: 'Log in to that account' }));
  expect(screen.queryByDisplayValue('Recover these words')).toBeNull(); expect(screen.queryByText('Register here')).toBeNull();
  fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'fictional-owner' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'fictional-test-password' } });
  const renewed = `x.${btoa(JSON.stringify({ id: 'owner', exp: 9999999999 }))}.renewed`;
  api.post.mockResolvedValueOnce({ data: { token: renewed } });
  fireEvent.click(screen.getByRole('button', { name: 'Log in' }));
  expect(await screen.findByDisplayValue('Recover these words')).toBeInTheDocument();
  set.mockRestore(); saveNow();
  await waitFor(() => expect(api.put).toHaveBeenCalled());
  expect(api.put.mock.calls[0][2].headers.Authorization).toBe(`Bearer ${renewed}`);
});

const expired = { response: { status: 401, data: { error: 'Token expired' } } };
const renewedToken = `x.${btoa(JSON.stringify({ id: 'owner', exp: 9999999999 }))}.renewed`;
const login = async (response = { data: { token: renewedToken } }) => {
  fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'fictional-owner' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'fictional-password' } });
  api.post.mockResolvedValueOnce(response);
  fireEvent.click(screen.getByRole('button', { name: 'Log in' }));
};
test.each([false, true])('same-owner expiry offers existing login and preserves exact writing (storage failure: %s)', async failedStorage => {
  await open(); const originalSet = Storage.prototype.setItem;
  const set = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(function(key, value) {
    if (failedStorage && key.startsWith(draftKey('owner'))) throw new Error('quota'); originalSet.call(this, key, value);
  });
  try {
    const words = '  Exact writing.\nAnother line.  ';
    fireEvent.change(screen.getByLabelText('Work note writing'), { target: { value: words } });
    api.put.mockRejectedValueOnce(expired); saveNow();
    fireEvent.click(await screen.findByRole('button', { name: 'Log in to sync' }));
    expect(screen.queryByDisplayValue(words)).toBeNull();
    await login(); expect(await screen.findByLabelText('Work note writing')).toHaveValue(words);
    saveNow();
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(2));
    expect(api.put.mock.calls[1][1].content).toBe(words);
    expect(api.put.mock.calls[1][2].headers.Authorization).toBe(`Bearer ${renewedToken}`);
    await saved();
  } finally { set.mockRestore(); }
});
test('failed and wrong-owner expiry logins hide retained writing until the original owner returns', async () => {
  await open(); fireEvent.change(screen.getByLabelText('Note title'), { target: { value: 'Private retained words' } });
  api.put.mockRejectedValueOnce(expired); saveNow();
  fireEvent.click(await screen.findByRole('button', { name: 'Log in to sync' }));
  api.post.mockRejectedValueOnce({ response: { data: { error: 'Incorrect password' } } });
  fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'fictional-owner' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'fictional-password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Log in' })); await screen.findByText('Incorrect password');
  expect(screen.queryByDisplayValue('Private retained words')).toBeNull();
  await login({ data: { token: `x.${btoa(JSON.stringify({ id: 'other' }))}.other` } });
  await screen.findByText(/That’s a different account/); expect(screen.queryByDisplayValue('Private retained words')).toBeNull();
  expect(api.put).toHaveBeenCalledTimes(1);
  await login(); expect(await screen.findByDisplayValue('Private retained words')).toBeInTheDocument();
  saveNow(); await waitFor(() => expect(api.put).toHaveBeenCalledTimes(2));
  expect(api.put.mock.calls[1][2].headers.Authorization).toBe(`Bearer ${renewedToken}`);
});
test('initial-load expiry has an actionable login and reloads the shelf after authentication', async () => {
  api.get.mockRejectedValueOnce(expired); render(<WorkNotes />);
  fireEvent.click(await screen.findByRole('button', { name: 'Log in to sync' })); await login();
  expect(await screen.findByRole('button', { name: /Charging windows/ })).toBeInTheDocument();
  expect(api.get.mock.calls[1][1].headers.Authorization).toBe(`Bearer ${renewedToken}`);
});
test('Continue expiry opens login without a second dialog and retains the operation for retry', async () => {
  await open(); fireEvent.click(screen.getByRole('button', { name: /Continue this note:/ }));
  api.post.mockRejectedValueOnce(expired); fireEvent.click(await screen.findByRole('button', { name: 'Continue →' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Log in to sync' })); expect(screen.queryByRole('dialog')).toBeNull();
  await login(); const dialog = await screen.findByRole('dialog', { name: 'Continue from this note' });
  expect(screen.getAllByRole('dialog')).toHaveLength(1); fireEvent.click(within(dialog).getByRole('button', { name: 'Continue →' }));
  await screen.findByText(/you left yourself/);
  const requests = api.post.mock.calls.filter(([path]) => path.endsWith('/continue'));
  expect(requests[1][1].operationId).toBe(requests[0][1].operationId);
  expect(requests[1][2].headers.Authorization).toBe(`Bearer ${renewedToken}`);
});
test('Quick Work note from the palette opens a fresh note when Work is already open', async () => {
  await open(); expect(screen.queryByRole('dialog', { name: 'Work inbox · private' })).toBeNull();
  act(() => { window.history.pushState({}, '', '/work?capture=1'); window.dispatchEvent(new PopStateEvent('popstate')); });
  expect(await screen.findByRole('dialog', { name: 'Work inbox · private' })).toBeInTheDocument();
  expect(screen.getByLabelText('Work note writing')).toHaveValue('');
});
test('quick-capture create expiry recovers through one surface with the same writing and operation', async () => {
  window.history.replaceState({}, '', '/think?context=work&capture=1'); render(<WorkNotes />);
  await screen.findByRole('dialog', { name: 'Work inbox · private' });
  fireEvent.change(screen.getByLabelText('Work note writing'), { target: { value: 'Quick exact words' } });
  api.post.mockRejectedValueOnce(expired);
  fireEvent.click(await screen.findByRole('button', { name: 'Log in to sync' }, { timeout: 2000 }));
  expect(screen.queryByRole('dialog')).toBeNull(); await login();
  const dialog = await screen.findByRole('dialog', { name: 'Work inbox · private' });
  expect(screen.getAllByRole('dialog')).toHaveLength(1); expect(screen.getByLabelText('Work note writing')).toHaveValue('Quick exact words');
  saveNow();
  await waitFor(() => expect(api.post.mock.calls.filter(([path]) => path === '/api/work-notes')).toHaveLength(2));
  const requests = api.post.mock.calls.filter(([path]) => path === '/api/work-notes');
  expect(requests[1][1].operationId).toBe(requests[0][1].operationId);
  expect(requests[1][2].headers.Authorization).toBe(`Bearer ${renewedToken}`);
});
test('leaving under storage failure offers a copy before anything is discarded', async () => {
  await open(); const set = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: jest.fn().mockResolvedValue() } });
  try {
    fireEvent.change(screen.getByLabelText('Work note writing'), { target: { value: 'Only memory words' } });
    fireEvent.click(within(screen.getByRole('complementary', { name: 'Work notes' })).getByRole('button', { name: /^Today/ }));
    const dialog = screen.getByRole('dialog', { name: 'Keep your writing' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Copy writing' })); await screen.findByText('Writing copied.');
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(expect.stringContaining('Only memory words'));
    fireEvent.click(screen.getByRole('button', { name: 'Stay' })); expect(screen.getByLabelText('Work note writing')).toHaveValue('Only memory words');
  } finally { set.mockRestore(); }
});

test.each(['task', 'question'])('inline Open %s keeps the note visible and uses its folder in Today scope', async kind => {
  window.history.replaceState({}, '', '/think?context=work&view=today&date=2026-10-26&note=a');
  render(<WorkNotes />); const writing = await screen.findByRole('textbox', { name: 'Work note writing' });
  fireEvent.click(screen.getByRole('button', { name: 'Add a to-do' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.change(screen.getByRole('textbox', { name: 'Open item title' }), { target: { value: 'Review tomorrow 2pm' } });
  fireEvent.change(screen.getByLabelText('Open item kind'), { target: { value: kind } });
  const add = screen.getByRole('button', { name: 'Add' }); fireEvent.click(add); fireEvent.click(add);
  await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
  expect(api.post.mock.calls[0][1]).toMatchObject({ title: 'Review tomorrow 2pm', folder: 'f', workItem: { kind, noteId: 'a', plannedOn: null, dueOn: null, priority: 0 } });
  expect(screen.getByRole('textbox', { name: 'Work note writing' })).toBe(writing);
  expect(writing).toHaveValue(source.content); expect(api.put.mock.calls.every(([path]) => path !== '/api/work-notes/a')).toBe(true);
});
test('a linked task can be deleted from the inspector without writing to the note', async () => {
  const task = { _id: 'task', revision: 1, title: 'Check dates', workItem: { kind: 'task', noteId: 'a' } };
  window.history.replaceState({}, '', '/work?note=a');
  api.get.mockResolvedValue({ data: { entries: [source], items: [task], folders: [] } });
  api.put.mockImplementation(async (_, body) => ({ data: { ...task, ...body, revision: 2 } }));
  render(<WorkNotes />);
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Check dates' }));
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Edit to-do' })).getByRole('button', { name: 'Delete task' }));
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Delete task?' })).getByRole('button', { name: 'Delete task' }));
  await screen.findByText('“Check dates” moved to Deleted.');
  expect(screen.queryByRole('button', { name: 'Edit Check dates' })).toBeNull();
  expect(screen.getByLabelText('Work note writing')).toHaveValue(source.content);
  expect(api.put).toHaveBeenCalledTimes(1);
  expect(api.put).toHaveBeenCalledWith('/api/work-notes/task', { expectedRevision: 1, trashedAt: expect.any(String) }, expect.anything());
});

test('inline draft survives Escape, note switching and remount; explicit Cancel discards it without saving', async () => {
  const mounted = render(<WorkNotes />); fireEvent.click(await screen.findByRole('button', { name: /Charging windows/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Add a to-do' }));
  const input = screen.getByLabelText('Open item title'); fireEvent.change(input, { target: { value: 'Keep me' } });
  fireEvent.keyDown(input, { key: 'Escape' }); expect(screen.queryByLabelText('Open item title')).toBeNull();
  const rail = screen.getByRole('complementary', { name: 'Work notes' }); fireEvent.click(within(rail).getByRole('button', { name: /Smaller depot/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Add a to-do' })); expect(screen.getByLabelText('Open item title')).toHaveValue('');
  fireEvent.click(within(rail).getByRole('button', { name: /Charging windows/ }));
  expect(screen.getByLabelText('Open item title')).toHaveValue('Keep me');
  mounted.unmount(); forgetWorkSession('owner');
  window.history.replaceState({}, '', '/think?context=work&note=a'); render(<WorkNotes />);
  expect(await screen.findByLabelText('Open item title')).toHaveValue('Keep me');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add a to-do' })); expect(screen.getByLabelText('Open item title')).toHaveValue('');
  expect(api.post).not.toHaveBeenCalled();
});
test('inline composer ignores empty title, blur and IME Enter but submits deliberate Enter', async () => {
  await open(); fireEvent.click(screen.getByRole('button', { name: 'Add a to-do' }));
  const title = screen.getByLabelText('Open item title'); expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled();
  fireEvent.change(title, { target: { value: '日本語' } }); fireEvent.blur(title);
  fireEvent.keyDown(title, { key: 'Enter', keyCode: 229, isComposing: true });
  expect(api.post).not.toHaveBeenCalled();
  fireEvent.keyDown(title, { key: 'Enter' }); await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
});
test('offline inline Add closes only after durable handoff and the row exposes truthful retry status', async () => {
  api.post.mockRejectedValue(new Error('offline')); await open(); fireEvent.click(screen.getByRole('button', { name: 'Add a to-do' }));
  fireEvent.change(screen.getByLabelText('Open item title'), { target: { value: 'Offline follow-up' } }); fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  expect(await screen.findByText('Offline follow-up')).toBeInTheDocument(); expect(screen.queryByLabelText('Open item title')).toBeNull();
  expect(await within(screen.getByRole('region', { name: 'Open' })).findByText(/Sync paused.*On this device/)).toBeInTheDocument();
  saveNow(); await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
  expect(api.post.mock.calls[1][1]).toEqual(api.post.mock.calls[0][1]);
});
test('unsafe inline draft is retained through departure protection and original account recovery', async () => {
  await open(); fireEvent.click(screen.getByRole('button', { name: 'Add a to-do' }));
  const set = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
  fireEvent.change(screen.getByLabelText('Open item title'), { target: { value: 'Keep in this page' } });
  expect(screen.getByRole('alert')).toHaveTextContent(/not saved on this device/);
  fireEvent.click(screen.getByRole('button', { name: 'Add' })); expect(api.post).not.toHaveBeenCalled();
  fireEvent.click(within(screen.getByRole('complementary', { name: 'Work notes' })).getByRole('button', { name: /Smaller depot/ }));
  expect(screen.getByRole('dialog', { name: 'Keep your writing' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Stay' })); set.mockRestore();
  expect(screen.getByLabelText('Open item title')).toHaveValue('Keep in this page');
});

test('recovery Copy includes unsafe Open writing and Discard and leave actually leaves', async () => {
  await open(); fireEvent.click(screen.getByRole('button', { name: 'Add a to-do' }));
  const set = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
  fireEvent.change(screen.getByLabelText('Open item title'), { target: { value: 'Recover this question' } });
  fireEvent.click(within(screen.getByRole('complementary', { name: 'Work notes' })).getByRole('button', { name: /Smaller depot/ }));
  const writeText = jest.fn().mockResolvedValue(); Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  fireEvent.click(screen.getByRole('button', { name: 'Copy writing' }));
  await screen.findByText('Writing copied.'); expect(writeText).toHaveBeenCalledWith(expect.stringContaining('Recover this question'));
  set.mockRestore(); await openFrom(screen.getByRole('button', { name: 'Discard and leave' }));
  expect(screen.queryByRole('dialog')).toBeNull(); expect(screen.getByLabelText('Note title')).toHaveValue('Smaller depot');
});

test('competing Open drafts remain selectable and submitting one preserves the other', async () => {
  await open(); fireEvent.click(screen.getByRole('button', { name: 'Add a to-do' }));
  fireEvent.change(screen.getByLabelText('Open item title'), { target: { value: 'First tab title' } });
  const second = createWorkSession({ token: localStorage.getItem('token'), api }); await second.load();
  second.open.draft('a'); second.open.change('a', { title: 'Second tab title' });
  fireEvent.change(screen.getByLabelText('Open item title'), { target: { value: 'Third title' } });
  const choices = screen.getByLabelText('Open drafts');
  expect(within(choices).getByRole('option', { name: 'Second tab title' })).toBeInTheDocument();
  fireEvent.change(choices, { target: { value: within(choices).getByRole('option', { name: 'Second tab title' }).value } });
  expect(screen.getByLabelText('Open item title')).toHaveValue('Second tab title');
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  await waitFor(() => expect(api.post).toHaveBeenCalled()); expect(api.post.mock.calls[0][1].title).toBe('Second tab title');
  fireEvent.click(screen.getByRole('button', { name: 'Continue Open draft' }));
  expect(screen.getByLabelText('Open item title')).toHaveValue('Third title'); second.dispose();
});

test('a new page shows one original written date through save, edits and reload without changing prose', async () => {
  localStorage.setItem('noeis:work-view:owner', JSON.stringify({ timeZone: 'America/Los_Angeles' }));
  api.put.mockImplementation(async (_, body) => ({ data: { ...api.post.mock.calls[0][1], ...body, _id: 'new', revision: body.expectedRevision + 1 } }));
  const mounted = render(<WorkNotes />);
  await screen.findByRole('button', { name: 'Pilot' });
  fireEvent.click(screen.getByRole('button', { name: 'New note' }));
  const day = screen.getByLabelText(/^Written on/).getAttribute('datetime');
  fireEvent.change(screen.getByLabelText('Work note writing'), { target: { value: 'Only my words' } });
  saveNow();
  await waitFor(() => expect(api.post).toHaveBeenCalled());
  expect(api.post.mock.calls[0][1].content).toBe('Only my words');
  expect(screen.getAllByLabelText(/^Written on/)).toHaveLength(1);
  fireEvent.change(screen.getByLabelText('Occurred on'), { target: { value: '2020-01-01' } });
  expect(screen.getByLabelText(/^Written on/)).toHaveAttribute('datetime', day);
  const saved = { _id: 'new', revision: 0, ...api.post.mock.calls[0][1] };
  mounted.unmount(); forgetWorkSession('owner');
  api.get.mockResolvedValue({ data: { entries: [saved], items: [], folders: [{ _id: 'f', name: 'Pilot' }] } });
  window.history.replaceState({}, '', '/work?note=new');
  render(<WorkNotes />);
  expect(await screen.findByLabelText(/^Written on/)).toHaveAttribute('datetime', day);
  expect(screen.getAllByLabelText(/^Written on/)).toHaveLength(1);
  expect(screen.getByLabelText('Work note writing')).toHaveValue('Only my words');
});

test('Work opens on Panes; Actions opens on Everything, Today keeps the schedule and notes, and each list opens alone', async () => {
  window.history.replaceState({}, '', '/work');
  render(<WorkNotes />);
  await screen.findByRole('region', { name: 'Projects, notes and actions' });
  expect(screen.getByRole('button', { name: 'Panes' })).toHaveAttribute('aria-current', 'page');
  fireEvent.click(screen.getByRole('button', { name: /^Actions$/ }));
  await screen.findByRole('heading', { name: 'Actions', level: 1 });
  expect(screen.getByRole('region', { name: 'Everything' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /^Today$/ }));
  await screen.findByRole('heading', { name: 'Today' });
  expect(screen.getByText('To-dos').closest('details')).toHaveAttribute('open');
  expect(screen.getByRole('heading', { name: 'Schedule' })).toBeInTheDocument();
  expect(screen.getByRole('complementary', { name: 'Notes' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /^Actions$/ }));
  await screen.findByRole('heading', { name: 'Actions' });
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(screen.getByRole('region', { name: 'Next' })).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Waiting on' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Waiting on' }));
  expect(screen.queryByRole('region', { name: 'Next' })).toBeNull();
  expect(screen.getByRole('region', { name: 'Waiting on' })).toBeInTheDocument();
});

test('note deletion is recoverable from editor and sidebar without deleting linked tasks', async () => {
  await open();
  fireEvent.click(within(screen.getByRole('main')).getByRole('button', { name: 'Delete note', exact: true }));
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Delete note?' })).getByRole('button', { name: 'Delete note' }));
  await screen.findByText(/moved to Deleted/);
  expect(api.put).toHaveBeenLastCalledWith('/api/work-notes/a', expect.objectContaining({ content: 'Original account', trashedAt: expect.any(String) }), expect.anything());
  fireEvent.click(screen.getByRole('button', { name: 'Deleted (1)' }));
  expect(screen.getByRole('region', { name: 'Deleted' })).toHaveTextContent('Original account');
  fireEvent.click(screen.getByRole('button', { name: 'Restore Charging windows' }));
  await screen.findByText('Note restored.');
  expect(api.put).toHaveBeenLastCalledWith('/api/work-notes/a', expect.objectContaining({ content: 'Original account', trashedAt: null }), expect.anything());
  const menu = screen.getByLabelText('Actions for Charging windows');
  fireEvent.click(menu);
  fireEvent.click(within(menu.closest('details')).getByRole('button', { name: 'Delete note' }));
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Delete note?' })).getByRole('button', { name: 'Delete note' }));
  await screen.findByText(/moved to Deleted/);
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  await screen.findByText('Note restored.');
});

test('opening a note from Trash returns to writing', async () => {
  await open();
  fireEvent.click(within(screen.getByRole('main')).getByRole('button', { name: 'Delete note', exact: true }));
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Delete note?' })).getByRole('button', { name: 'Delete note' }));
  await screen.findByText(/moved to Deleted/);
  fireEvent.click(screen.getByRole('button', { name: 'Deleted (1)' }));
  await openFrom(within(screen.getByRole('complementary', { name: 'Work notes' })).getByRole('button', { name: /Smaller depot/ }));
  expect(screen.getByRole('textbox', { name: 'Work note writing' })).toHaveValue('Original account');
  expect(screen.queryByRole('region', { name: 'Deleted' })).not.toBeInTheDocument();
});

test('a slow deletion never dismisses a newer opened note', async () => {
  await open(); let finish;
  api.put.mockImplementationOnce((_, body) => new Promise(resolve => { finish = () => resolve({ data: { ...source, ...body, revision: 3 } }); }));
  fireEvent.click(within(screen.getByRole('main')).getByRole('button', { name: 'Delete note', exact: true }));
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Delete note?' })).getByRole('button', { name: 'Delete note' }));
  fireEvent.click(within(screen.getByRole('complementary', { name: 'Work notes' })).getByRole('button', { name: /Smaller depot/ }));
  await waitFor(() => expect(finish).toEqual(expect.any(Function)));
  await act(async () => finish());
  expect(screen.getByRole('textbox', { name: 'Note title' })).toHaveValue('Smaller depot');
});

test('note menus rename through the revisioned save path and preserve writing', async () => {
  await open();
  fireEvent.click(screen.getByLabelText('Actions for Charging windows'));
  fireEvent.click(within(screen.getByLabelText('Actions for Charging windows').closest('details')).getByRole('button', { name: 'Rename', exact: true }));
  const dialog = screen.getByRole('dialog', { name: 'Rename note' });
  fireEvent.change(within(dialog).getByLabelText('Note name'), { target: { value: 'Charging plan' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
  await screen.findByText('Note renamed.');
  expect(api.put).toHaveBeenLastCalledWith('/api/work-notes/a', expect.objectContaining({ title: 'Charging plan', content: 'Original account', expectedRevision: 2 }), expect.anything());
  expect(screen.getByLabelText('Note title')).toHaveValue('Charging plan');
});

test('project ellipses in sidebar and page share the same safe edit action', async () => {
  const project = { _id: 'p', kind: 'project', name: 'Launch', brief: 'Original purpose', revision: 4 };
  api.get.mockResolvedValue({ data: { entries: [source], items: [], folders: [project, { _id: 'f', name: 'Pilot' }] } });
  api.put.mockImplementation(async (_, body) => ({ data: { ...project, ...body, revision: body.expectedRevision + 1 } }));
  render(<WorkNotes />);
  fireEvent.click(await screen.findByLabelText('Actions for project Launch'));
  fireEvent.click(screen.getByRole('button', { name: 'Edit description' }));
  const dialog = screen.getByRole('dialog', { name: 'Edit project' });
  fireEvent.change(within(dialog).getByLabelText('Project name'), { target: { value: 'Launch plan' } });
  fireEvent.change(within(dialog).getByLabelText('Project description'), { target: { value: 'Clarified purpose' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
  await screen.findByText('Project updated.');
  expect(api.put).toHaveBeenLastCalledWith('/api/work-notes/folders/p', expect.objectContaining({ name: 'Launch plan', brief: 'Clarified purpose', expectedRevision: 4 }), expect.anything());
  fireEvent.click(screen.getByRole('button', { name: 'Launch plan', exact: true }));
  const page = screen.getByRole('main');
  fireEvent.click(within(page).getByLabelText('Actions for project Launch plan'));
  fireEvent.click(within(page).getByRole('button', { name: 'Edit description' }));
  expect(screen.getByLabelText('Project description')).toHaveValue('Clarified purpose');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(api.put).toHaveBeenCalledTimes(1);
});

test('rename-only project edit cannot overwrite an inline description save in flight', async () => {
  const project = { _id: 'p', kind: 'project', name: 'Launch', brief: 'Original purpose', revision: 4 };
  api.get.mockResolvedValue({ data: { entries: [], items: [], folders: [project] } });
  let finish;
  api.put.mockImplementationOnce((_, body) => new Promise(resolve => { finish = () => resolve({ data: { ...project, ...body, revision: 5 } }); }));
  api.put.mockImplementation(async (_, body) => ({ data: { ...project, brief: 'New purpose', ...body, revision: 6 } }));
  render(<WorkNotes />);
  fireEvent.click(await screen.findByRole('button', { name: 'Launch', exact: true }));
  fireEvent.change(screen.getByLabelText('What Launch is'), { target: { value: 'New purpose' } });
  fireEvent.blur(screen.getByLabelText('What Launch is'));
  await waitFor(() => expect(finish).toEqual(expect.any(Function)));
  const page = screen.getByRole('main');
  fireEvent.click(within(page).getByLabelText('Actions for project Launch'));
  fireEvent.click(within(page).getByRole('button', { name: 'Rename', exact: true }));
  fireEvent.change(screen.getByLabelText('Project name'), { target: { value: 'Renamed launch' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save name' }));
  await act(async () => finish());
  await screen.findByRole('heading', { name: 'Renamed launch', exact: true });
  expect(api.put.mock.calls[1][1]).toMatchObject({ name: 'Renamed launch', expectedRevision: 5 });
  expect(api.put.mock.calls[1][1]).not.toHaveProperty('brief');
  expect(screen.getByLabelText('What Renamed launch is')).toHaveValue('New purpose');
});

test('a note opened from its project keeps the expanded week planner reachable', async () => {
  const project = { _id: 'p', kind: 'project', name: 'Launch', revision: 0 };
  api.get.mockResolvedValue({ data: { entries: [{ ...source, project: 'p' }], items: [], folders: [project, { _id: 'f', name: 'Pilot' }] } });
  render(<WorkNotes />);
  fireEvent.click(await within(screen.getByRole('complementary', { name: 'Work notes' })).findByRole('button', { name: 'Launch', exact: true }));
  await openFrom(within(screen.getByRole('region', { name: 'Log' })).getByRole('button', { name: /Charging windows/ }));
  expect(screen.getByLabelText('Work note writing')).toHaveValue(source.content);
  fireEvent.click(screen.getByLabelText('Note information'));
  fireEvent.click(screen.getByText('Choose a day').closest('summary'));
  fireEvent.click(screen.getByRole('button', { name: 'Week', exact: true }));
  const planner = screen.getByRole('region', { name: 'Work planner' });
  expect(planner).toHaveClass('mode-week');
  expect(within(planner).getAllByRole('button', { name: /Plan work for/ })).toHaveLength(7);
  expect(screen.getByLabelText('Work note writing')).toHaveValue(source.content);
});

test('project deletion requires reviewed confirmation and restores the whole batch from Deleted', async () => {
  const project = { _id: 'p', kind: 'project', name: 'Launch', revision: 4 };
  const entry = { ...source, project: 'p' };
  const task = { _id: 't', title: 'Ship', revision: 1, project: 'p', workItem: { kind: 'task', list: 'next' } };
  const preview = { projectId: 'p', revision: 4, reviewToken: 'review-1', entryIds: ['a', 't'], counts: { notes: 1, tasks: 1, excludedTasks: 2, alreadyDeleted: 1 }, retentionDays: 14 };
  api.get.mockImplementation(async path => ({ data: path.endsWith('/delete-preview') ? preview : { entries: [entry], items: [task], folders: [project] } }));
  const deleted = { ...project, revision: 5, deleted: { batchId: 'batch', deletedAt: '2026-11-16T12:00:00Z', expiresAt: '2026-11-30T12:00:00Z', autoErase: true, consentVersion: 1, restoredAt: null } };
  api.post.mockImplementation(async path => ({ data: path.endsWith('/restore') ? { project: { ...deleted, revision: 6, deleted: { ...deleted.deleted, restoredAt: '2026-11-17T12:00:00Z' } }, entries: [entry, task].map(record => ({ ...record, revision: 7, trashedAt: null, deletionBatchId: null })) } : { project: deleted, entries: [entry, task].map(record => ({ ...record, revision: 6, trashedAt: deleted.deleted.deletedAt, deletionBatchId: 'batch' })) } }));
  render(<WorkNotes />);
  const openDelete = async () => {
    fireEvent.click(await screen.findByLabelText('Actions for project Launch'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete project', exact: true }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete Launch?' });
    await within(dialog).findByText(/1 notes and 1 tasks/); return dialog;
  };
  let dialog = await openDelete();
  expect(dialog).toHaveTextContent('2 linked tasks belong to other projects');
  expect(dialog).toHaveTextContent('1 already-deleted items');
  expect(dialog).toHaveTextContent('permanently erased on or after 14 days after deletion');
  expect(dialog).toHaveTextContent('This cannot be undone');
  expect(within(dialog).getAllByRole('button')[0]).toHaveTextContent('Cancel');
  expect(api.post).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(api.post).not.toHaveBeenCalled();
  dialog = await openDelete();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete project', exact: true }));
  const deletedPage = await screen.findByRole('region', { name: 'Deleted' });
  expect(deletedPage).toHaveTextContent('Permanently erased on or after');
  expect(deletedPage.querySelector('time')).toHaveAttribute('dateTime', '2026-11-30T12:00:00Z');
  expect(api.post).toHaveBeenCalledWith('/api/work-notes/projects/p/delete', expect.objectContaining({ expectedRevision: 4, reviewToken: 'review-1', operationId: expect.any(String), autoErase: true }), expect.anything());
  expect(screen.queryByLabelText('Actions for project Launch')).not.toBeInTheDocument();
  fireEvent.click(within(deletedPage).getByRole('button', { name: 'Restore Launch' }));
  await screen.findByText('“Launch” and its deleted notes and tasks restored.');
  expect(screen.getByLabelText('Actions for project Launch')).toBeInTheDocument();
});

test('canceling note deletion leaves original writing untouched', async () => {
  await open();
  fireEvent.click(within(screen.getByRole('main')).getByRole('button', { name: 'Delete note', exact: true }));
  const dialog = await screen.findByRole('dialog', { name: 'Delete note?' });
  expect(api.put).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(screen.getByLabelText('Work note writing')).toHaveValue('Original account');
  expect(api.put).not.toHaveBeenCalled();
});
