import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import WorkPanes, { isFolded, linesIn } from './WorkPanes';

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
const props = { paper: <article>The page</article>, open: '', onClose: jest.fn(), onWrite: jest.fn(), onSaveProject: jest.fn(), account: 'a', records: [{ _id: 'bms', kind: 'project', name: 'BMS 5.0' }], notes, needs, today: '2026-12-07', folders: [], onOpen: jest.fn(), onAction: jest.fn(), onEdit: jest.fn(), onSort: jest.fn(), onCapture: jest.fn(), onNew: jest.fn() };
const SHAPE = { order: ['projects', 'notes', 'actions'], sizes: {}, folded: {} };

beforeEach(() => localStorage.clear());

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
  expect(screen.getByRole('region', { name: 'BMS 5.0 board' })).toBeInTheDocument();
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
  expect(screen.queryByRole('button', { name: 'Add action' })).toBeNull();
});

test('with no project chosen the Notes pane is your own open board, kept on this computer; Notes lists every note', () => {
  const { unmount } = render(<WorkPanes {...props} />);
  fireEvent.click(document.querySelector('.work-wall-surface'), { clientX: 100, clientY: 100 });
  const input = screen.getByRole('textbox', { name: 'Write on the board' });
  fireEvent.change(input, { target: { value: 'tomorrow: start with the harness\nthen Ruth' } });
  fireEvent.blur(input);
  expect(props.onSaveProject).not.toHaveBeenCalled();
  unmount();
  render(<WorkPanes {...props} />);
  expect(screen.getByRole('region', { name: 'Your board' })).toHaveTextContent('tomorrow: start with the harness then Ruth');
  expect(screen.getByRole('button', { name: /BMS 5.0/ })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Notes' }));
  const list = within(screen.getByRole('region', { name: 'Notes' }));
  expect(list.getAllByRole('button', { name: /Firmware sync|Hallway with Dana/ })).toHaveLength(2);
});
