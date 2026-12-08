import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import WorkWall, { marksOf } from './WorkWall';

const board = 'thermal doc: nobody owns it\n  Ruth thinks Priya\n## Friday\nCAN logs to Club Car';
const props = { account: 'a', project: { _id: 'bms', name: 'BMS 5.0', board }, actions: [], onSave: jest.fn(), onCircle: jest.fn() };
beforeEach(() => { localStorage.clear(); jest.clearAllMocks(); });

test('a note with no place goes down the wall in order, a row per line; one nobody touches fades a step a day; a wiped one is a ghost', () => {
  const marks = marksOf(board, { at: { 'CAN logs to Club Car': { x: 400, y: 90, touched: '2026-12-01' } } }, '2026-12-07');
  expect(marks.map(mark => [mark.text, mark.x, mark.y, Boolean(mark.heading)])).toEqual([
    ['thermal doc: nobody owns it\nRuth thinks Priya', 24, 24, false], ['Friday', 24, 128, true], ['CAN logs to Club Car', 400, 90, false]
  ]);
  expect(marks[0].ink).toBe(1);
  expect(marks[2].ink).toBeCloseTo(0.28);
  expect(marksOf(board, { at: { Friday: { wiped: true } } }, '2026-12-07')[1].ink).toBe(0.12);
});

test('a note written on the wall goes on the board, its later lines indented under the first; circling one makes it an action', () => {
  render(<WorkWall {...props} />);
  const surface = document.querySelector('.work-wall-surface');
  fireEvent.click(surface, { clientX: 200, clientY: 300 });
  const input = screen.getByRole('textbox', { name: 'Write on the board' });
  fireEvent.change(input, { target: { value: 'call Sam first thing\nask about the harness\n' } });
  fireEvent.keyDown(input, { key: 'Enter', metaKey: true });
  fireEvent.blur(input);
  expect(props.onSave).toHaveBeenCalledWith('thermal doc: nobody owns it\n  Ruth thinks Priya\ncall Sam first thing\n  ask about the harness\n## Friday\nCAN logs to Club Car');
  fireEvent.click(screen.getByRole('button', { name: 'Circle thermal doc: nobody owns it' }));
  expect(props.onCircle).toHaveBeenCalledWith('thermal doc: nobody owns it');
});

test('a line already an action shows circled', () => {
  render(<WorkWall {...props} actions={[{ title: 'CAN logs to Club Car' }]} />);
  expect(screen.getByRole('button', { name: 'CAN logs to Club Car is an action' })).toBeDisabled();
});

test('clicking a note opens it to keep writing; emptying it takes it off the board', () => {
  render(<WorkWall {...props} />);
  const surface = document.querySelector('.work-wall-surface');
  surface.setPointerCapture = jest.fn();
  const note = screen.getByText(/Ruth thinks Priya/);
  fireEvent.pointerDown(note);
  fireEvent.pointerUp(surface);
  const input = screen.getByRole('textbox', { name: 'Write on the board' });
  expect(input).toHaveValue('thermal doc: nobody owns it\nRuth thinks Priya');
  fireEvent.change(input, { target: { value: 'thermal doc: Priya owns it\nRuth agreed\nsend Friday' } });
  fireEvent.blur(input);
  expect(props.onSave).toHaveBeenLastCalledWith('thermal doc: Priya owns it\n  Ruth agreed\n  send Friday\n## Friday\nCAN logs to Club Car');
  fireEvent.pointerDown(screen.getByText('CAN logs to Club Car'));
  fireEvent.pointerUp(surface);
  fireEvent.change(screen.getByRole('textbox', { name: 'Write on the board' }), { target: { value: '' } });
  fireEvent.blur(screen.getByRole('textbox', { name: 'Write on the board' }));
  expect(props.onSave).toHaveBeenLastCalledWith('thermal doc: nobody owns it\n  Ruth thinks Priya\n## Friday');
});
