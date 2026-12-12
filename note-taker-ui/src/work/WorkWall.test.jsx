import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import WorkWall, { pageOf } from './WorkWall';
import { createWorkSession } from './workSession';

const token = id => `x.${btoa(JSON.stringify({ id }))}.x`;
const saved = (extra = {}) => ({ _id: 'B1', operationId: 'work-board:yours', workItem: { kind: 'board' }, title: 'Your board', content: '<p>from the laptop</p>', revision: 3, updatedAt: '2026-12-01T23:00:00Z', ...extra });
let api, session;
const start = async (items = []) => {
  api = { get: jest.fn().mockResolvedValue({ data: { entries: [], items, folders: [] } }), post: jest.fn(async (path, data) => ({ data: saved({ ...data, revision: 0 }) })), put: jest.fn(async (path, data) => ({ data: saved({ ...data, revision: data.expectedRevision + 1 }) })) };
  session = createWorkSession({ token: token('a'), api });
  await act(() => session.load());
};
const wall = () => render(<WorkWall session={session} place="yours" name="Your" onMakeOpen={jest.fn()} />);

beforeEach(() => { jest.useRealTimers(); localStorage.clear(); localStorage.setItem('token', token('a')); });
afterEach(() => session?.dispose());

test("a project's page starts from its board: headings stay headings, lines become a list", () => {
  expect(pageOf('thermal doc: nobody owns it\n## Friday\nCAN logs <to> Club Car')).toBe('<ul><li><p>thermal doc: nobody owns it</p></li></ul><h2>Friday</h2><ul><li><p>CAN logs &lt;to&gt; Club Car</p></li></ul>');
  expect(pageOf('')).toBe('<p></p>');
});

test('the board opens as it was saved on another device, and is not one of your lines', async () => {
  await start([saved()]);
  wall();
  const page = await screen.findByRole('textbox', { name: 'Your board' });
  expect(page).toHaveTextContent('from the laptop');
  expect(screen.getByText(/^Left for you Tuesday at/)).toBeInTheDocument();
  expect(session.items()).toEqual([]);
});

test('a page this browser kept on its own goes up to the saved board, and nothing is lost', async () => {
  localStorage.setItem('noeis:work-board:a:yours', JSON.stringify({ page: '<ul><li><p><strong>call Sam</strong></p></li></ul>' }));
  await start([saved()]);
  wall();
  await waitFor(() => expect(api.put).toHaveBeenCalled(), { timeout: 3000 });
  const [path, body] = api.put.mock.calls.at(-1);
  expect(path).toBe('/api/work-notes/B1');
  expect(body).toMatchObject({ expectedRevision: 3, workItem: { kind: 'board' } });
  expect(body.content).toContain('from the laptop');
  expect(body.content).toContain('<strong>call Sam</strong>');
  await waitFor(() => expect(localStorage.getItem('noeis:work-board:a:yours')).toBeNull());
});

test('the first board anywhere is created once, under a name every device shares', async () => {
  localStorage.setItem('noeis:work-board:a:yours', JSON.stringify({ page: '<p>only here</p>' }));
  await start();
  wall();
  await waitFor(() => expect(api.post).toHaveBeenCalled(), { timeout: 3000 });
  expect(api.post.mock.calls[0][1]).toMatchObject({ operationId: 'work-board:yours', workItem: { kind: 'board' }, content: '<p>only here</p>', project: null });
});
