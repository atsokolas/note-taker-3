import { runInNovember2026 } from './testClock';
import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import WorkPanes, { isFolded, linesIn, sortedBy } from './WorkPanes';
import { createWorkSession } from './workSession';

const notes = [
  { clientId: 'n1', _id: 'N1', title: 'Firmware sync', project: 'bms', occurredOn: '2026-12-03' },
  { clientId: 'n2', _id: 'N2', title: 'Hallway with Dana', occurredOn: '2026-12-07' }
];
const line = (id, title, extra) => ({ id, clientId: id, title, kind: 'task', ...extra });
const needs = {
  new: [line('t1', 'Decide who owns the thermal doc', { noteId: 'N1' })],
  next: [line('t2', 'Send the timeline to Ruth', { noteId: 'N1' }), line('t3', 'Pricing for the pilot', { noteId: 'N2' })],
  waiting: [], someday: []
};
const props = { paper: <article>The page</article>, open: '', onClose: jest.fn(), onWrite: jest.fn(), session: createWorkSession({ token: `x.${btoa(JSON.stringify({ id: 'a' }))}.x`, api: {} }), records: [{ _id: 'bms', kind: 'project', name: 'BMS 5.0' }], notes, needs, today: '2026-12-07', folders: [], onOpen: jest.fn(), onAction: jest.fn(), onEdit: jest.fn(), onSort: jest.fn(), onCapture: jest.fn(), onNew: jest.fn() };
const SHAPE = { order: ['projects', 'notes', 'actions'], sizes: {}, folded: {} };

runInNovember2026();
beforeEach(() => localStorage.clear());

test('an action just added sits on top of its list', () => {
  const added = { ...needs, next: [line('old', 'Older', { capturedAt: '2026-12-01T09:00:00Z' }), line('fresh', 'Just typed', { capturedAt: '2026-12-07T18:00:00Z' })] };
  expect(linesIn({ project: '', note: '' }, added, notes).find(group => group.list === 'next').lines.map(item => item.id)).toEqual(['fresh', 'old']);
});

test('a pane two behind the one you are in folds, unless you sized it', () => {
  expect(isFolded('projects', { ...SHAPE, project: 'bms' }, '')).toBe(false);
  expect(isFolded('projects', { ...SHAPE, project: 'bms' }, 'n1')).toBe(true);
  expect(isFolded('projects', { ...SHAPE, project: 'bms', sizes: { projects: 300 } }, 'n1')).toBe(false);
  expect(isFolded('actions', { ...SHAPE, project: '', folded: { actions: true } }, '')).toBe(true);
});

test('lines nobody has placed come first, and only those of the chosen project or note', () => {
  expect(linesIn({ project: '', note: '' }, needs, notes).map(group => group.list)).toEqual(['new', 'next']);
  expect(linesIn({ project: 'none', note: '' }, needs, notes).flatMap(group => group.lines.map(item => item.id))).toEqual(['t3']);
  expect(linesIn({ project: 'bms', note: 'n1' }, needs, notes).flatMap(group => group.lines.map(item => item.id))).toEqual(['t1', 't2']);
});

test('a note opens in the Notes pane as a page, Projects folds to a spine that names it, and the shape is remembered', () => {
  const { rerender, unmount } = render(<WorkPanes {...props} />);
  fireEvent.click(screen.getByRole('button', { name: /BMS 5.0/ }));
  expect(screen.getByRole('region', { name: 'BMS 5.0 board page' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Notes' }));
  fireEvent.click(within(screen.getByRole('region', { name: 'Notes' })).getByRole('button', { name: /Firmware sync/ }));
  expect(props.onOpen).toHaveBeenCalledWith('n1');
  rerender(<WorkPanes {...props} open="n1" />);
  expect(within(screen.getByRole('region', { name: 'Notes' })).getByText('The page')).toBeInTheDocument();
  expect(within(screen.getByRole('region', { name: 'Projects' })).getByRole('button')).toHaveTextContent('BMS 5.0');
  fireEvent.click(screen.getByRole('button', { name: 'Stacked' }));
  fireEvent.click(screen.getByRole('button', { name: 'Move Actions up' }));
  unmount();
  render(<WorkPanes {...props} open="n1" />);
  expect(screen.getByRole('button', { name: 'Stacked' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getAllByRole('heading', { level: 2 }).map(heading => heading.textContent)).toEqual(['Actions', 'Notes']);
});

test('a fresh page is written into the project you are in, or with no project', () => {
  render(<WorkPanes {...props} />);
  fireEvent.click(screen.getByRole('button', { name: 'Write' }));
  expect(props.onWrite).toHaveBeenLastCalledWith('');
  fireEvent.click(screen.getByRole('button', { name: /BMS 5.0/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Write in BMS 5.0' }));
  expect(props.onWrite).toHaveBeenLastCalledWith('bms');
});

test('a line nobody has placed is placed from where it rose', () => {
  render(<WorkPanes {...props} />);
  const toSort = screen.getByRole('region', { name: 'To sort' });
  fireEvent.click(within(toSort).getByRole('button', { name: 'Next' }));
  expect(props.onSort).toHaveBeenCalledWith('t1', expect.objectContaining({ list: 'next' }));
});

test('where you were survives the moment before Work has loaded', () => {
  localStorage.setItem('noeis:work-panes:a', JSON.stringify({ project: 'bms' }));
  const { rerender } = render(<WorkPanes {...props} loading records={[]} notes={[]} />);
  rerender(<WorkPanes {...props} />);
  expect(screen.getByRole('button', { name: 'Write in BMS 5.0' })).toBeInTheDocument();
});

test('a phone stacks the panes, and a note keeps its own lines without a composer that would hide new ones', () => {
  const { container } = render(<WorkPanes {...props} narrow open="n1" />);
  expect(container.querySelector('.work-panes')).toHaveClass('is-stacked');
  expect(screen.getByRole('button', { name: 'Side by side' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByRole('textbox', { name: 'Add an action' })).toBeNull();
});

test('with no project chosen the Notes pane is your own open board; Notes lists every note', async () => {
  render(<WorkPanes {...props} />);
  expect(await screen.findByRole('textbox', { name: 'Your board' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /BMS 5.0/ })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Notes' }));
  const list = within(screen.getByRole('region', { name: 'Notes' }));
  expect(list.getAllByRole('button', { name: /Firmware sync|Hallway with Dana/ })).toHaveLength(2);
});

test("a to-do's menu plans it, files it under a project and moves it between lists", () => {
  const { WorkTaskRow, WorkTaskCards } = require('./WorkPlanItem');
  const patch = jest.fn(), onAction = jest.fn();
  const item = line('t9', 'Send the timeline', { list: 'next', project: 'bms' });
  render(<WorkTaskCards.Provider value={{ patch, projects: [{ _id: 'bms', name: 'BMS 5.0' }, { _id: 'cpo', name: 'CPO' }], toggle: jest.fn() }}>
    <WorkTaskRow item={item} today="2026-12-07" onAction={onAction} />
  </WorkTaskCards.Provider>);
  const menu = within(screen.getByLabelText('Actions for Send the timeline').closest('details'));
  fireEvent.click(menu.getByRole('button', { name: 'Next week' }));
  expect(onAction).toHaveBeenCalledWith('t9', { type: 'plan', plannedOn: '2026-12-14' });
  expect(menu.getByRole('menuitemradio', { name: 'BMS 5.0' })).toHaveAttribute('aria-checked', 'true');
  fireEvent.click(menu.getByRole('menuitemradio', { name: 'CPO' }));
  expect(patch).toHaveBeenCalledWith('t9', { project: 'cpo' });
  fireEvent.click(menu.getByRole('menuitemradio', { name: 'Someday' }));
  expect(patch).toHaveBeenLastCalledWith('t9', { workItem: expect.objectContaining({ list: 'someday' }) });
});

test('every action row names its day and project, and changes either in place', () => {
  const patch = jest.fn();
  const { WorkTaskCards } = require('./WorkPlanItem');
  const planned = { ...needs, next: [line('t2', 'Send the timeline to Ruth', { noteId: 'N1', plannedOn: '2026-12-08' }), line('t3', 'Pricing for the pilot', { noteId: 'N2' })] };
  render(<WorkTaskCards.Provider value={{ patch, toggle: jest.fn(), projects: [] }}><WorkPanes {...props} needs={planned} /></WorkTaskCards.Provider>);
  const row = screen.getByRole('checkbox', { name: 'Send the timeline to Ruth' }).closest('.work-task-place');
  expect(row).toHaveTextContent('Tomorrow');
  expect(row).toHaveTextContent('BMS 5.0');
  expect(screen.getByRole('checkbox', { name: 'Pricing for the pilot' }).closest('.work-task-place')).toHaveTextContent('No dateNo project');
  fireEvent.click(screen.getByRole('button', { name: 'Day for Pricing for the pilot' }));
  const month = within(document.querySelector('.work-day-picker-panel'));
  expect(month.getByRole('button', { name: 'Monday 7 December' })).toHaveClass('is-today');
  fireEvent.click(month.getByRole('button', { name: 'Next month' }));
  expect(month.getByText('January 2027')).toBeInTheDocument();
  fireEvent.click(month.getByRole('button', { name: 'Previous month' }));
  fireEvent.click(month.getByRole('button', { name: 'Wednesday 9 December' }));
  expect(props.onAction).toHaveBeenLastCalledWith('t3', { type: 'plan', plannedOn: '2026-12-09' });
  fireEvent.change(screen.getByLabelText('Project for Pricing for the pilot'), { target: { value: 'bms' } });
  expect(patch).toHaveBeenCalledWith('t3', { project: 'bms' });
});

test('dragging a row onto a group puts it there', () => {
  const patch = jest.fn();
  const { WorkTaskCards } = require('./WorkPlanItem');
  const saved = { ...needs, next: [line('t3', 'Pricing for the pilot', { _id: 'T3', noteId: 'N2' })] };
  render(<WorkTaskCards.Provider value={{ patch, toggle: jest.fn(), projects: [] }}><WorkPanes {...props} needs={saved} /></WorkTaskCards.Provider>);
  const dataTransfer = { types: ['application/x-noeis-week-task'], getData: () => 'T3' };
  const next = screen.getByRole('region', { name: 'Next' });
  fireEvent.dragOver(next, { dataTransfer });
  fireEvent.drop(next, { dataTransfer });
  expect(patch).toHaveBeenCalledWith('t3', { workItem: expect.objectContaining({ list: 'next' }) });
});

test('actions read by day or by project, with To sort still on top', () => {
  const groups = [{ list: 'new', lines: [line('a', 'Unplaced')] }, { list: 'next', lines: [line('b', 'Later one', { plannedOn: '2026-12-30' }), line('c', 'Today one', { plannedOn: '2026-12-07' }), line('d', 'Loose')] }, { list: 'waiting', lines: [line('e', 'Late', { plannedOn: '2026-12-01' })] }];
  const named = item => ({ b: { _id: 'cpo', name: 'CPO' }, c: { _id: 'bms', name: 'BMS 5.0' }, e: { _id: 'bms', name: 'BMS 5.0' } }[item.id]);
  expect(sortedBy(groups, 'day', '2026-12-07', named).map(group => [group.label, group.lines.map(item => item.id).join('')])).toEqual([['To sort', 'a'], ['Earlier', 'e'], ['Today', 'c'], ['Later', 'b'], ['No day', 'd']]);
  expect(sortedBy(groups, 'project', '2026-12-07', named).map(group => [group.label, group.lines.map(item => item.id).join('')])).toEqual([['To sort', 'a'], ['BMS 5.0', 'ce'], ['CPO', 'b'], ['No project', 'd']]);
});

test('an action ticked here stays, crossed out, until you leave; unticking it puts it back', () => {
  const { rerender } = render(<WorkPanes {...props} />);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Send the timeline to Ruth' }));
  expect(props.onAction).toHaveBeenCalledWith('t2', { type: 'complete' });
  const after = { ...needs, next: needs.next.filter(item => item.id !== 't2') };
  rerender(<WorkPanes {...props} needs={after} />);
  const box = screen.getByRole('checkbox', { name: 'Send the timeline to Ruth' });
  expect(box).toBeChecked();
  expect(screen.getAllByRole('checkbox').map(input => input.getAttribute('aria-label'))).toEqual(['Decide who owns the thermal doc', 'Send the timeline to Ruth', 'Pricing for the pilot']);
  fireEvent.click(box);
  expect(props.onAction).toHaveBeenLastCalledWith('t2', { type: 'reopen' });
  rerender(<WorkPanes {...props} needs={after} />);
  expect(screen.queryByRole('checkbox', { name: 'Send the timeline to Ruth' })).toBeNull();
});

test('the head of Actions is a blank line: Enter adds it to the chosen project and leaves the cursor for the next', async () => {
  localStorage.setItem('noeis:work-panes:a', JSON.stringify({ project: 'bms' }));
  render(<WorkPanes {...props} />);
  const blank = screen.getByRole('textbox', { name: 'Add an action' });
  expect(blank).toHaveAttribute('placeholder', 'Add an action to BMS 5.0');
  blank.focus();
  fireEvent.change(blank, { target: { value: 'Book the thermal chamber' } });
  fireEvent.submit(blank.form);
  expect(props.onCapture).toHaveBeenCalledWith('Book the thermal chamber', 'bms', false);
  expect(blank).toHaveValue('');
  expect(blank).toHaveFocus();
});
