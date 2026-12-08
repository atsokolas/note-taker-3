import React from 'react';
import { render, screen } from '@testing-library/react';
import WorkWall, { pageOf } from './WorkWall';

beforeEach(() => localStorage.clear());

test("a project's page starts from its board: headings stay headings, lines become a list", () => {
  expect(pageOf('thermal doc: nobody owns it\n## Friday\nCAN logs <to> Club Car')).toBe('<ul><li><p>thermal doc: nobody owns it</p></li></ul><h2>Friday</h2><ul><li><p>CAN logs &lt;to&gt; Club Car</p></li></ul>');
  expect(pageOf('')).toBe('<p></p>');
});

test('the board is one page written with the notes editor, and it stays up on this computer', async () => {
  const { unmount } = render(<WorkWall account="a" place="yours" name="Your" onMakeOpen={jest.fn()} />);
  const page = await screen.findByRole('textbox', { name: 'Your board' });
  expect(screen.getByText('Write anything. Leave it up for the morning.')).toBeInTheDocument();
  localStorage.setItem('noeis:work-board:a:yours', JSON.stringify({ page: '<ul><li><p><strong>call Sam</strong> <mark>first</mark></p></li></ul>', left: '2026-12-01T23:00:00Z' }));
  unmount();
  render(<WorkWall account="a" place="yours" name="Your" onMakeOpen={jest.fn()} />);
  const again = await screen.findByRole('textbox', { name: 'Your board' });
  expect(again.querySelector('li strong')).toHaveTextContent('call Sam');
  expect(again.querySelector('mark')).toHaveTextContent('first');
  expect(screen.getByText(/^Left for you Tuesday at/)).toBeInTheDocument();
  expect(page).toBeTruthy();
});
