jest.mock('react-router-dom', () => { global.TextEncoder = require('util').TextEncoder; global.TextDecoder = require('util').TextDecoder; return jest.requireActual('react-router'); });
import { runInNovember2026 } from './testClock';
import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import WorkNotes from './WorkNotes';
import { WorkDayClose } from './WorkActions';
import { dayInZone, weekDays } from './workPlannerModel';
import { dueIn } from './workOutstanding';
import api from '../api';
import { forgetWorkSession } from './workSessions';
jest.mock('../api', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn(), put: jest.fn() }, clearStoredTokens: jest.fn() }));
let records, folders;
const original = '<p>Two sites can support the pilot.</p><p>Keep these authored words.</p>';
runInNovember2026();
beforeEach(() => {
  forgetWorkSession('owner'); localStorage.clear(); localStorage.setItem('token', `x.${btoa(JSON.stringify({ id: 'owner' }))}.x`); jest.clearAllMocks();
  folders = [{ _id: 'f', name: 'Customer discovery', revision: 0 }, { _id: 'g', name: 'Launch planning', revision: 0 }];
  const today = dayInZone();
  records = [{ _id: 'note', revision: 0, title: 'Fieldwell · pilot follow-up', content: original, folder: 'f', takenOn: today, timeZone: 'UTC', occurredOn: today, withText: 'Mira Chen' },
    { _id: 'task', revision: 0, title: 'Confirm service-training dates', folder: 'f', takenOn: today, workItem: { kind: 'task', noteId: 'note', priority: 0, history: [] } },
    { _id: 'owed', revision: 0, title: 'The pilot numbers', folder: 'f', takenOn: today, workItem: { kind: 'task', list: 'waiting', waitingOn: 'Mira', sortedOn: today, priority: 0, history: [] } }];
  api.get.mockImplementation(async () => ({ data: { entries: records.filter(x => !x.workItem), items: records.filter(x => x.workItem), folders } }));
  api.post.mockImplementation(async (path, body) => {
    if (path.endsWith('/folders')) { const folder = { _id: 'empty', revision: 0, name: body.name }; folders.push(folder); return { data: folder }; }
    const record = { ...body, _id: 'new-' + records.length, revision: 0 }; records.push(record); return { data: record };
  });
  api.put.mockImplementation(async (path, body) => {
    if (path.includes('/weeks/')) {
      const day = path.split('/').at(-1), current = records.find(record => record.workItem?.kind === 'week' && record.workItem.plannedOn === day);
      const saved = { _id: current?._id || day, revision: (current?.revision ?? -1) + 1, workItem: { kind: 'week', plannedOn: day, priorities: body.priorities } };
      if (current) records.splice(records.indexOf(current), 1, saved); else records.push(saved);
      return { data: saved };
    }
    const list = path.includes('/folders/') ? folders : records, index = list.findIndex(x => x._id === path.split('/').pop()), current = list[index];
    if (body.expectedRevision !== current.revision) throw { response: { status: 409, data: { current } } };
    const next = { ...current, ...body, revision: current.revision + 1 };
    if (current.workItem) next.workItem = { ...current.workItem, ...body.workItem, history: [...(current.workItem.history || []), ...(body.workActions || []).map(event => ({ ...event, recordedAt: new Date().toISOString() }))] };
    if (body.archived !== undefined) next.archivedAt = body.archived ? new Date().toISOString() : null;
    delete next.workActions; list[index] = next; return { data: next };
  });
});
const work = view => render(<MemoryRouter initialEntries={[`/work?view=${view}`]}><WorkNotes /></MemoryRouter>);
const rail = () => within(screen.getByRole('complementary', { name: 'Work notes' }));
// A to-do opens where it lives; every change saves on its own, a moment later.
const openTask = async (region, title) => {
  fireEvent.click(await region.findByRole('button', { name: title }));
  const card = await screen.findByRole('group', { name: `${title}, open` });
  return within(card.closest('[data-work-row]'));
};
const saved = (id, values) => waitFor(() => expect(records.find(x => x._id === id)).toMatchObject(values), { timeout: 3000 });

test('legacy action links open the appropriate list and only show that list', async () => {
  for (const [view, name] of [['needs', 'To sort'], ['outstanding', 'Next'], ['waiting', 'Waiting on'], ['someday', 'Someday'], ['upcoming', 'Upcoming']]) {
    const { unmount } = work(view);
    expect(await screen.findByRole('heading', { name: 'Actions' })).toBeInTheDocument();
    expect(await screen.findByRole('region', { name })).toBeInTheDocument();
    expect(within(screen.getByRole('navigation', { name: 'Action lists' })).getAllByRole('button', { pressed: true })).toHaveLength(1);
    unmount();
  }
});


test('sorting a note follow-up saves the person on the same record', async () => {
  work('needs');
  const list = within(await screen.findByRole('region', { name: 'To sort' }));
  const task = await openTask(list, 'Confirm service-training dates');
  fireEvent.change(task.getByRole('combobox', { name: 'List' }), { target: { value: 'waiting' } });
  fireEvent.change(task.getByRole('textbox', { name: 'Waiting on' }), { target: { value: 'Ana' } });
  await saved('task', { workItem: { list: 'waiting', waitingOn: 'Ana', noteId: 'note' } });
  expect(records[0].content).toBe(original);
});

test('reopens a completed line from the ledger and puts focus back on its own to-do', async () => {
  const task = records.find(record => record._id === 'task');
  task.workItem.history = [{ operationId: 'closed-once', type: 'complete', actionAt: new Date().toISOString() }];
  work('review');
  fireEvent.click(await screen.findByText('Done this week'));
  const reopen = await screen.findByRole('button', { name: `Reopen ${task.title}` });
  expect(screen.queryByRole('checkbox', { name: new RegExp(task.title) })).toBeNull();
  reopen.focus();
  fireEvent.click(reopen);
  const checkbox = await screen.findByRole('checkbox', { name: new RegExp(task.title) });
  expect(checkbox).not.toBeChecked();
  expect(checkbox).toHaveFocus();
  expect(reopen).not.toBeInTheDocument();
  await waitFor(() => expect(records.find(record => record._id === 'task').workItem.history.map(event => event.type)).toEqual(['complete', 'reopen']));
});

test('the finished ledger keeps the original passage link beside a completed task', async () => {
  const task = records.find(record => record._id === 'task');
  const day = task.takenOn;
  task.workItem.origin = { noteId: 'note', blockId: 'pilot-words', day, noteTitle: records[0].title, notebookName: folders[0].name };
  task.workItem.history = [{ operationId: 'closed-once', type: 'complete', actionAt: new Date().toISOString() }];
  work('review');
  fireEvent.click(await screen.findByText('Done this week'));
  const ledger = (await screen.findByRole('button', { name: `Reopen ${task.title}` })).closest('dl');
  expect(within(ledger).getByRole('link', { name: /From Customer discovery/ })).toHaveAttribute('href', `/work?note=note&block=pilot-words&entry=${day}`);
});

test('Today on a new line plans it for today and leaves it sorted', async () => {
  work('needs');
  const list = within(await screen.findByRole('region', { name: 'To sort' }));
  fireEvent.click(await list.findByLabelText('Actions for Confirm service-training dates'));
  fireEvent.click(list.getByRole('button', { name: 'Move to today' }));
  const today = dayInZone();
  await waitFor(() => expect(records.find(x => x._id === 'task').workItem).toMatchObject({ list: 'next', sortedOn: today, history: [expect.objectContaining({ type: 'plan', plannedOn: today })] }));
});

test('one typed line with @name lands in Owed to you, and Nudge drafts a message from it', async () => {
  work('today');
  fireEvent.click(await screen.findByRole('button', { name: 'Add to-do' }));
  const line = await screen.findByRole('textbox', { name: 'Add a line' });
  fireEvent.change(line, { target: { value: '@Priya data room access' } }); fireEvent.submit(line.closest('form'));
  await waitFor(() => expect(records.at(-1)).toMatchObject({ title: 'data room access', workItem: { kind: 'task', list: 'waiting', waitingOn: 'Priya' } }));
  fireEvent.click(rail().getByRole('button', { name: /Actions/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Waiting on' }));
  const owed = within(screen.getByRole('region', { name: 'Waiting on' }));
  expect(await owed.findByText('Waiting on Priya')).toBeVisible();
  const nudgeMenu = owed.getByLabelText('Actions for The pilot numbers');
  fireEvent.click(nudgeMenu);
  fireEvent.click(within(nudgeMenu.closest('details')).getByRole('button', { name: 'Draft a nudge' }));
  expect(screen.getByText('Hi Mira, any news on the pilot numbers? No rush if it’s in hand.')).toBeInTheDocument();
});

test('one quick capture shows pending then confirms its destination and ignores a repeated submit', async () => {
  work('actions');
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const create = api.post.getMockImplementation();
  api.post.mockImplementationOnce(async (...args) => { await pending; return create(...args); });
  fireEvent.click(await screen.findByRole('button', { name: 'Add action' }));
  const input = screen.getByLabelText('Add a line');
  fireEvent.change(input, { target: { value: 'Visit Lisbon someday' } });
  fireEvent.submit(input.form); fireEvent.submit(input.form);
  expect(input).toBeDisabled();
  expect(await screen.findByText('“Visit Lisbon” · Saving…')).toBeVisible();
  expect(screen.queryByText(/Added “Visit Lisbon”/)).toBeNull();
  release();
  expect(await screen.findByText('Added “Visit Lisbon” to Someday.')).toBeVisible();
  expect(api.post).toHaveBeenCalledTimes(1);
  expect(records.filter(item => item.title === 'Visit Lisbon')).toHaveLength(1);
});

test('an offline quick capture offers the same draft for retry instead of a second creation', async () => {
  work('today');
  api.post.mockRejectedValueOnce(new Error('offline'));
  fireEvent.click(await screen.findByRole('button', { name: 'Add to-do' }));
  const input = screen.getByLabelText('Add a line');
  fireEvent.change(input, { target: { value: '@Jo send notes' } }); fireEvent.submit(input.form);
  expect(await screen.findByText(/“send notes” · Sync paused/)).toBeVisible();
  expect(screen.queryByText(/Added “send notes”/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Retry save' }));
  expect(await screen.findByText('Added “send notes” to Waiting on.')).toBeVisible();
  expect(api.post.mock.calls[0][1].operationId).toBe(api.post.mock.calls[1][1].operationId);
  expect(records.filter(item => item.title === 'send notes')).toHaveLength(1);
});

test('the full form acknowledges one creation even when its day is outside the current view', async () => {
  work('actions');
  fireEvent.click(await screen.findByRole('button', { name: 'Add action' }));
  fireEvent.click(screen.getByRole('button', { name: 'More details' }));
  const input = await screen.findByLabelText('Item');
  fireEvent.change(input, { target: { value: 'Visit Jo' } });
  fireEvent.change(screen.getByLabelText('Planned day'), { target: { value: '2032-01-01' } });
  fireEvent.submit(input.form); fireEvent.submit(input.form);
  expect(await screen.findByText(/Added “Visit Jo” to Next · Thu 1 Jan/)).toBeVisible();
  expect(api.post).toHaveBeenCalledTimes(1);
});

test('row deletion confirms, preserves the source and can be undone without completing the task', async () => {
  work('actions');
  const menu = await screen.findByLabelText('Actions for Confirm service-training dates');
  const chooseDelete = () => {
    fireEvent.click(menu);
    fireEvent.click(within(menu.closest('details')).getByRole('button', { name: 'Delete task' }));
    return within(screen.getByRole('dialog', { name: 'Delete task?' }));
  };
  const first = chooseDelete();
  expect(first.getByRole('button', { name: 'Cancel' })).toHaveFocus();
  fireEvent.click(first.getByRole('button', { name: 'Cancel' }));
  expect(api.put).not.toHaveBeenCalled();
  const button = chooseDelete().getByRole('button', { name: 'Delete task' });
  fireEvent.click(button); fireEvent.click(button);
  expect(await screen.findByText('“Confirm service-training dates” moved to Deleted.')).toBeVisible();
  expect(screen.queryByLabelText('Actions for Confirm service-training dates')).toBeNull();
  expect(api.put).toHaveBeenCalledTimes(1);
  expect(api.put).toHaveBeenCalledWith('/api/work-notes/task', { expectedRevision: 0, trashedAt: expect.any(String) }, expect.anything());
  expect(records[0]).toMatchObject({ content: original, revision: 0 });
  expect(records[1].workItem.history).toEqual([]);
  fireEvent.click(rail().getByRole('button', { name: 'Review' }));
  await screen.findByRole('heading', { name: 'Weekly review' });
  expect(screen.queryByRole('heading', { name: records[1].title })).toBeNull();
  expect(screen.queryByText('Done this week')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  expect(await screen.findByRole('heading', { name: records[1].title })).toBeVisible();
  fireEvent.click(rail().getByRole('button', { name: /Actions/ }));
  expect(await screen.findByLabelText('Actions for Confirm service-training dates')).toBeVisible();
  expect(records[1]).toMatchObject({ revision: 2, trashedAt: null, workItem: { noteId: 'note', history: [] } });
});

test('an old Undo cannot reverse a later deletion after another device restores and deletes again', async () => {
  work('actions');
  const title = records[1].title;
  const menu = await screen.findByLabelText('Actions for ' + title);
  fireEvent.click(menu);
  fireEvent.click(within(menu.closest('details')).getByRole('button', { name: 'Delete task' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete task' }));
  const undo = await screen.findByRole('button', { name: 'Undo' });
  expect(records[1].revision).toBe(1);
  records[1] = { ...records[1], revision: 2, trashedAt: null };
  await act(async () => { window.dispatchEvent(new Event('focus')); });
  expect(screen.getByLabelText('Actions for ' + title)).toBeVisible();
  records[1] = { ...records[1], revision: 3, trashedAt: '2026-12-13T12:00:00Z' };
  await act(async () => { window.dispatchEvent(new Event('focus')); });
  expect(screen.queryByLabelText('Actions for ' + title)).toBeNull();
  fireEvent.click(undo);
  expect(await screen.findByText(/This task changed since deletion/)).toBeVisible();
  expect(api.put).toHaveBeenCalledTimes(1);
  fireEvent.click(rail().getByRole('button', { name: 'Deleted (1)' }));
  fireEvent.click(screen.getByRole('button', { name: 'Restore ' + title }));
  await saved('task', { revision: 4, trashedAt: null });
  expect(api.put).toHaveBeenLastCalledWith('/api/work-notes/task', { expectedRevision: 3, trashedAt: null }, expect.anything());
});

test('the open card saves pending edits before deletion, then Deleted restores it after a reload', async () => {
  const first = work('actions');
  const title = 'Confirm service-training dates';
  await openTask(screen, title);
  const card = within(screen.getByRole('group', { name: title + ', open' }));
  fireEvent.change(card.getByLabelText('Notes'), { target: { value: 'Latest words' } });
  fireEvent.click(card.getByRole('button', { name: 'Delete task' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete task' }));
  expect(await rail().findByRole('button', { name: 'Deleted (1)' })).toBeVisible();
  expect(records[1]).toMatchObject({ revision: 2, content: 'Latest words', trashedAt: expect.any(String) });
  first.unmount(); forgetWorkSession('owner'); work('actions');
  fireEvent.click(await rail().findByRole('button', { name: 'Deleted (1)' }));
  const deleted = within(await screen.findByRole('region', { name: 'Deleted tasks' }));
  fireEvent.click(deleted.getByRole('button', { name: 'Restore ' + title }));
  expect(await screen.findByText('Nothing deleted.')).toBeVisible();
  expect(records[1]).toMatchObject({ revision: 3, content: 'Latest words', trashedAt: null });
});

test('completing an action offers undo and restores the same item', async () => {
  work('needs');
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Confirm service-training dates' }));
  expect(await screen.findByText('Confirm service-training dates completed.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  expect(await screen.findByRole('checkbox', { name: 'Confirm service-training dates' })).not.toBeChecked();
});

test('a project untouched for three weeks is Gone quiet, and Pause sets it aside', async () => {
  const old = new Date(Date.now() - 30 * 86400000).toISOString();
  folders.push({ _id: 'p', name: 'Pricing', kind: 'project', revision: 0, updatedAt: old });
  records.push({ _id: 'price', revision: 0, title: 'Annual discount', project: 'p', takenOn: old.slice(0, 10), updatedAt: old, workItem: { kind: 'task', list: 'next', sortedOn: old.slice(0, 10), priority: 0, history: [] } });
  work('review');
  fireEvent.click(await screen.findByText('Inactive projects and tasks'));
  expect(within(screen.getByRole('main')).getByRole('button', { name: 'Pricing' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Pause project' }));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/work-notes/folders/p', expect.objectContaining({ paused: true }), expect.anything()));
});

test('a note with Mira shows what Mira owes you in its margin', async () => {
  render(<MemoryRouter initialEntries={['/work?note=note']}><WorkNotes /></MemoryRouter>);
  fireEvent.click(await within(await screen.findByRole('complementary', { name: 'Work notes' })).findByRole('button', { name: 'Customer discovery' }));
  fireEvent.click(await within(screen.getByRole('complementary', { name: 'Work notes' })).findByRole('button', { name: /Fieldwell/ }));
  const owed = within(await screen.findByRole('region', { name: 'Owed to you' }));
  expect(owed.getByRole('heading', { name: 'Mira owes you' })).toBeInTheDocument(); expect(owed.getByText('The pilot numbers')).toBeInTheDocument();
});

test('the check-in reads the week back as a new Work note, and offers the one it already holds', async () => {
  const today = dayInZone();
  const draft = { _id: 'week', revision: 0, title: 'Week of 5–11 Nov 2026', tags: ['work-edition'], occurredOn: today, takenOn: today, timeZone: 'UTC', folder: null, content: '<p>Drafted by Claude from 2 entries in 1 note.</p><h2>What got done</h2><ul><li><p>Agreed the pilot sites. · Fieldwell, 9 Nov</p></li></ul>' };
  const post = api.post.getMockImplementation();
  api.post.mockImplementation(async (path, body) => {
    if (!path.endsWith('/week-edition')) return post(path, body);
    expect(body).toMatchObject({ through: today, timeZone: expect.any(String), operationId: expect.any(String) });
    records.push(draft); return { data: { note: draft } };
  });
  work('review');
  fireEvent.click((await screen.findByRole('button', { name: 'Draft a weekly recap' })));
  expect(await screen.findByText('Agreed the pilot sites. · Fieldwell, 9 Nov')).toBeInTheDocument();
  expect(api.post).toHaveBeenCalledWith('/api/work-notes/week-edition', expect.anything(), expect.anything());
  fireEvent.click(rail().getByRole('button', { name: 'Review' }));
  expect(await screen.findByRole('button', { name: 'Open weekly recap' })).toBeInTheDocument();
});

test('a quiet week says so, and a failed draft keeps the page in place', async () => {
  const post = api.post.getMockImplementation();
  let answer = async () => ({ data: { silence: 'No Work entries between 5 Nov and 11 Nov. Nothing to draft.' } });
  api.post.mockImplementation(async (path, body) => path.endsWith('/week-edition') ? answer() : post(path, body));
  work('review');
  fireEvent.click((await screen.findByRole('button', { name: 'Draft a weekly recap' })));
  expect(await screen.findByText('No Work entries between 5 Nov and 11 Nov. Nothing to draft.')).toHaveAttribute('role', 'status');
  answer = async () => { throw { response: { status: 502, data: { error: 'Claude could not draft the week just now. Your notes are unchanged. Try again.' } } }; };
  fireEvent.click((await screen.findByRole('button', { name: 'Draft a weekly recap' })));
  expect(await screen.findByText('Claude could not draft the week just now. Your notes are unchanged. Try again.')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Weekly review', level: 1 })).toBeInTheDocument();
});

test('closing the day moves what is left to tomorrow, Monday or Someday, and says how tomorrow starts', () => {
  const onAction = jest.fn(), onSort = jest.fn();
  render(<WorkDayClose today="2026-10-29" onAction={onAction} onSort={onSort} items={[
    { id: 'a', clientId: 'a', kind: 'task', title: 'Reply to the auditor', plannedOn: '2026-10-29' },
    { id: 'b', clientId: 'b', kind: 'appointment', title: 'Lunch with Ana', plannedOn: '2026-10-30', startTime: '12:30' },
    { id: 'c', clientId: 'c', kind: 'task', title: 'Draft the job post', plannedOn: '2026-10-30' }]} />);
  expect(screen.getByText('One thing from today is still open.')).toBeInTheDocument();
  expect(screen.getByText('Tomorrow starts with Lunch with Ana at 12:30 and draft the job post.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Monday' })); expect(onAction).toHaveBeenLastCalledWith('a', { type: 'plan', plannedOn: '2026-11-02' });
  fireEvent.click(screen.getByRole('button', { name: 'Someday' })); expect(onSort).toHaveBeenLastCalledWith('a', { list: 'someday', sortedOn: '2026-10-29', returnOn: null });
});

test('moving the last line leaves the closing sentence on the page', () => {
  const lines = [{ id: 'a', clientId: 'a', kind: 'task', title: 'Reply to the auditor', plannedOn: '2026-10-29' }];
  const { rerender } = render(<WorkDayClose today="2026-10-29" onAction={() => {}} onSort={() => {}} items={lines} />);
  fireEvent.click(screen.getByRole('button', { name: 'Tomorrow' }));
  rerender(<WorkDayClose today="2026-10-29" onAction={() => {}} onSort={() => {}} items={[{ ...lines[0], plannedOn: '2026-10-30' }]} />);
  expect(screen.getByText('Today is closed.')).toBeInTheDocument();
  expect(screen.getByText('Tomorrow starts with reply to the auditor.')).toBeInTheDocument();
});

test('Someday returns an item to To sort on its review date', async () => {
  const date = records[1].takenOn;
  records[1].workItem = { ...records[1].workItem, list: 'someday', returnOn: date };
  work('someday');
  const list = await screen.findByRole('region', { name: 'Someday' });
  expect(within(list).queryByText('Confirm service-training dates')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /To sort/ }));
  const unsorted = await screen.findByRole('region', { name: 'To sort' });
  expect(await within(unsorted).findByRole('checkbox', { name: 'Confirm service-training dates' })).toBeInTheDocument();
});

test('Next keeps scheduled actions reachable behind one disclosure', async () => {
  const day = records[1].takenOn;
  records[1].workItem = { ...records[1].workItem, list: 'next', plannedOn: day };
  work('actions&list=next');
  await screen.findByRole('region', { name: 'Next' });
  const scheduled = await screen.findByText('Scheduled');
  expect(screen.getByLabelText('Confirm service-training dates')).not.toBeVisible();
  fireEvent.click(scheduled);
  expect(screen.getByRole('checkbox', { name: 'Confirm service-training dates' })).toBeVisible();
});

test('Next shows the linked priority once on the canonical task row', async () => {
  const day = records[1].takenOn;
  records[1].workItem.list = 'next';
  records.push({ _id: 'week', revision: 0, title: 'Week', workItem: { kind: 'week', plannedOn: weekDays(day)[0], priorities: [{ id: 'p', title: 'Ship the pilot', taskIds: ['task'], status: 'active', reviewed: true }] } });
  work('actions&list=next');
  const list = within(await screen.findByRole('region', { name: 'Next' }));
  expect(await list.findAllByRole('checkbox', { name: 'Confirm service-training dates' })).toHaveLength(1);
  expect(within(list.getByRole('region', { name: 'Ship the pilot' })).getByRole('checkbox', { name: 'Confirm service-training dates' })).toBeInTheDocument();
  fireEvent.click(list.getByRole('button', { name: 'Ship the pilot' }));
  expect(await screen.findByRole('region', { name: 'Ship the pilot' })).toHaveTextContent('Confirm service-training dates');
});

test('a Next row offers one way to plan it for today', async () => {
  const today = dayInZone();
  records.push({ _id: 'next-once', revision: 0, title: 'Plan me once', takenOn: today, workItem: { kind: 'task', list: 'next', sortedOn: today, history: [] } });
  work('actions');
  const menu = (await screen.findByLabelText('Actions for Plan me once')).closest('details');
  expect(within(menu).getAllByRole('button').map(button => button.textContent).filter(label => /today/i.test(label))).toEqual(['Today', 'Make today’s focus']);
});

test('a Friday waiting follow-up opens on Monday with its source, due date and priority', async () => {
  jest.useFakeTimers('modern');
  jest.setSystemTime(new Date('2026-11-20T18:00:00Z'));
  const task = records.find(record => record._id === 'owed');
  const origin = { noteId: 'note', blockId: 'pilot-words', day: '2026-11-18', noteTitle: records[0].title, notebookName: folders[0].name };
  task.takenOn = '2026-11-18';
  task.workItem = { ...task.workItem, noteId: 'note', dueOn: '2026-11-24', sortedOn: '2026-11-18', origin };
  records.push({ _id: 'week', revision: 0, workItem: { kind: 'week', plannedOn: '2026-11-16', priorities: [{ id: 'p', title: 'Ship the pilot', taskIds: ['owed'], status: 'active', reviewed: true }] } });
  try {
    const { unmount } = work('review');
    fireEvent.click(await screen.findByText('Waiting on', { selector: 'summary' }));
    fireEvent.click(screen.getByRole('button', { name: 'I have it' }));
    const title = screen.getByRole('textbox', { name: 'Next action' });
    fireEvent.change(title, { target: { value: 'Check the pilot numbers' } });
    fireEvent.submit(title.form);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Monday' }));
    const checkbox = await screen.findByRole('checkbox', { name: 'Check the pilot numbers' });
    expect(checkbox).toHaveFocus();
    expect(screen.getByText('Planned Friday')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ship the pilot' })).toBeInTheDocument();
    expect(screen.getByText(dueIn({ dueOn: '2026-11-24' }, dayInZone()).text)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /From Customer discovery/ })).toHaveAttribute('href', '/work?note=note&block=pilot-words&entry=2026-11-18');
    expect(records.find(record => record._id === 'owed')).toMatchObject({ title: 'Check the pilot numbers', workItem: { list: 'next', waitingOn: '', dueOn: '2026-11-24', origin, history: [expect.objectContaining({ type: 'plan', plannedOn: '2026-11-23' })] } });
    unmount();
    forgetWorkSession('owner');
    jest.setSystemTime(new Date('2026-11-23T18:00:00Z'));
    work('today');
    expect(await screen.findByRole('checkbox', { name: 'Check the pilot numbers' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ship the pilot' })).toBeInTheDocument();
    await waitFor(() => expect(records.find(record => record.workItem?.kind === 'week' && record.workItem.plannedOn === '2026-11-23').workItem.priorities[0].taskIds).toEqual(['owed']));
  } finally {
    jest.useRealTimers();
  }
});

test('Everything keeps status and deadlines visible and edits the same records in the inspector', async () => {
  const day = records[1].takenOn;
  records[1].workItem.list = 'next';
  records.push({ _id: 'week', revision: 0, title: 'Week', workItem: { kind: 'week', plannedOn: weekDays(day)[0], priorities: [{ id: 'p', title: 'Ship the pilot', taskIds: ['task', 'owed'], status: 'active', reviewed: true }, { id: 'q', title: 'Hire a lead', taskIds: [], status: 'active', reviewed: true }] } },
    { _id: 'loose', revision: 0, title: 'Book the offsite', takenOn: day, workItem: { kind: 'task', list: 'someday', sortedOn: day, history: [] } });
  work('actions');
  const everything = within(await screen.findByRole('region', { name: 'Everything' }));
  const pilot = within(await everything.findByRole('region', { name: 'Ship the pilot' }));
  expect(pilot.getAllByRole('checkbox').map(box => box.getAttribute('aria-label'))).toEqual(['Confirm service-training dates', 'The pilot numbers']);
  expect(pilot.getByText('Waiting on Mira')).toBeVisible();
  expect(pilot.queryByRole('combobox', { name: /List for/ })).not.toBeInTheDocument();
  expect(pilot.queryByLabelText(/Due date for/)).not.toBeInTheDocument();
  expect(within(everything.getByRole('region', { name: 'Hire a lead' })).getByText('Drag a to-do here.')).toBeInTheDocument();
  expect(within(everything.getByRole('region', { name: 'Someday' })).getByRole('checkbox', { name: 'Book the offsite' })).toBeInTheDocument();
  expect(everything.queryByRole('region', { name: 'Next' })).toBeNull();

  const owed = await openTask(pilot, 'The pilot numbers');
  expect(owed.getByRole('combobox', { name: 'List' })).toHaveValue('waiting');
  expect(owed.getByRole('textbox', { name: 'Waiting on' })).toHaveValue('Mira');
  fireEvent.change(owed.getByRole('textbox', { name: 'Waiting on' }), { target: { value: 'Ana' } });
  await saved('owed', { workItem: { list: 'waiting', waitingOn: 'Ana' } });
  await within(pilot.getByText('Waiting on Ana').closest('.work-rail-task')).findByRole('checkbox', { name: 'The pilot numbers' });

  const training = await openTask(pilot, 'Confirm service-training dates');
  expect(screen.queryByRole('group', { name: 'The pilot numbers, open' })).toBeNull();
  fireEvent.change(training.getByLabelText('Deadline'), { target: { value: '2026-12-01' } });
  const title = training.getByRole('textbox', { name: 'Rename Confirm service-training dates' });
  fireEvent.change(title, { target: { value: 'Confirm the training dates' } });
  fireEvent.blur(title);
  await saved('task', { title: 'Confirm the training dates', workItem: { dueOn: '2026-12-01', noteId: 'note' } });
  expect(records.find(x => x._id === 'task').workItem.sortedOn).toBeUndefined();
  expect(await pilot.findByText(dueIn({ dueOn: '2026-12-01' }, dayInZone()).text)).toBeVisible();

  const offsite = await openTask(everything, 'Book the offsite');
  fireEvent.change(offsite.getByRole('combobox', { name: 'List' }), { target: { value: 'next' } });
  await saved('loose', { workItem: { list: 'next', returnOn: null } });
  const next = await within(screen.getByRole('region', { name: 'Everything' })).findByRole('region', { name: 'Next' });
  expect(within(next).getByRole('checkbox', { name: 'Book the offsite' })).toBeInTheDocument();
});

test('an in-place title keeps its words while an IME is composing, and saves on a deliberate Enter', async () => {
  work('needs');
  const task = await openTask(within(await screen.findByRole('region', { name: 'To sort' })), 'Confirm service-training dates');
  const title = task.getByRole('textbox', { name: 'Rename Confirm service-training dates' });
  title.focus();
  fireEvent.change(title, { target: { value: '研修の日程を確認' } });
  fireEvent.keyDown(title, { key: 'Enter', isComposing: true });
  expect(title).toHaveFocus();
  fireEvent.keyDown(title, { key: 'Enter' });
  await saved('task', { title: '研修の日程を確認' });
});

test('an open to-do takes steps, pasted as a list, and keys move between rows and close it', async () => {
  work('needs');
  const list = within(await screen.findByRole('region', { name: 'To sort' }));
  const task = await openTask(list, 'Confirm service-training dates');
  const add = task.getByRole('textbox', { name: 'Add a step' });
  fireEvent.paste(add, { clipboardData: { getData: () => '- Ask Ana for dates\n2. Book the room' } });
  fireEvent.change(add, { target: { value: 'Send the invite' } });
  fireEvent.keyDown(add, { key: 'Enter' });
  fireEvent.click(task.getByRole('checkbox', { name: 'Step 1 done' }));
  fireEvent.change(task.getByRole('textbox', { name: 'Notes' }), { target: { value: 'Before Friday.' } });
  await saved('task', { content: 'Before Friday.\n- [x] Ask Ana for dates\n- [ ] Book the room\n- [ ] Send the invite' });
  task.getByRole('checkbox', { name: 'Step 1 done' }).focus();
  fireEvent.keyDown(task.getByRole('checkbox', { name: 'Step 1 done' }), { key: 'Escape' });
  expect(screen.queryByRole('group', { name: 'Confirm service-training dates, open' })).toBeNull();
  const opener = list.getByRole('button', { name: 'Confirm service-training dates' });
  await waitFor(() => expect(opener).toHaveFocus());
  fireEvent.keyDown(opener, { key: '.', metaKey: true });
  await waitFor(() => expect(records.find(x => x._id === 'task').workItem.history.at(-1)).toMatchObject({ type: 'complete' }));
});

test('a rename commits when you click away, and a line added from Waiting on opens where you added it', async () => {
  work('needs');
  const task = await openTask(within(await screen.findByRole('region', { name: 'To sort' })), 'Confirm service-training dates');
  const title = task.getByRole('textbox', { name: 'Rename Confirm service-training dates' });
  title.focus();
  fireEvent.change(title, { target: { value: 'Confirm training dates' } });
  fireEvent.mouseDown(document.body);
  expect(screen.queryByRole('group', { name: /, open$/ })).toBeNull();
  await saved('task', { title: 'Confirm training dates' });

  fireEvent.click(within(screen.getByRole('navigation', { name: 'Action lists' })).getByRole('button', { name: /Waiting on/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Add action' }));
  const line = screen.getByRole('textbox', { name: 'Add a line' });
  fireEvent.change(line, { target: { value: 'Draft the pilot memo' } });
  fireEvent.submit(line.form);
  // The row takes its saved id once the server answers; the card stays open through it.
  await saved('new-3', { title: 'Draft the pilot memo' });
  expect(await screen.findByRole('group', { name: 'Draft the pilot memo, open' })).toBeInTheDocument();
});
