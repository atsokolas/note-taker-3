import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import WorkWall, { marksOf } from './WorkWall';

const board = 'thermal doc: nobody owns it\n## Friday\nCAN logs to Club Car';
const props = { account: 'a', project: { _id: 'bms', name: 'BMS 5.0', board }, actions: [], onSave: jest.fn(), onCircle: jest.fn() };
beforeEach(() => { localStorage.clear(); jest.clearAllMocks(); });

test('a line with no place is written down the wall in order; one nobody touches fades a step a day; a wiped one is a ghost', () => {
  const marks = marksOf(board, { at: { 'CAN logs to Club Car': { x: 400, y: 90, touched: '2026-12-01' } } }, '2026-12-07');
  expect(marks.map(mark => [mark.text, mark.x, mark.y, Boolean(mark.heading)])).toEqual([
    ['thermal doc: nobody owns it', 24, 24, false], ['Friday', 24, 76, true], ['CAN logs to Club Car', 400, 90, false]
  ]);
  expect(marks[0].ink).toBe(1);
  expect(marks[2].ink).toBeCloseTo(0.28);
  expect(marksOf(board, { at: { Friday: { wiped: true } } }, '2026-12-07')[1].ink).toBe(0.12);
});

test('writing on the wall adds a line to the board, and circling one makes it an action', () => {
  render(<WorkWall {...props} />);
  const surface = document.querySelector('.work-wall-surface');
  fireEvent.click(surface, { clientX: 200, clientY: 300 });
  const input = screen.getByRole('textbox', { name: 'Write on the board' });
  fireEvent.change(input, { target: { value: 'call Sam first thing' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  fireEvent.blur(input);
  expect(props.onSave).toHaveBeenCalledWith('thermal doc: nobody owns it\ncall Sam first thing\n## Friday\nCAN logs to Club Car');
  fireEvent.click(screen.getByRole('button', { name: 'Circle thermal doc: nobody owns it' }));
  expect(props.onCircle).toHaveBeenCalledWith('thermal doc: nobody owns it');
});

test('a line already an action shows circled', () => {
  render(<WorkWall {...props} actions={[{ title: 'CAN logs to Club Car' }]} />);
  expect(screen.getByRole('button', { name: 'CAN logs to Club Car is an action' })).toBeDisabled();
});
