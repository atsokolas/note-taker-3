import api from '../api';
import { exportNotebookMarkdown, getNotebookShelf, getNotebookTrash, setNotebookTrashed, peekNotebookShelf } from './notebook';

jest.mock('../api', () => ({
  __esModule: true,
  default: { get: jest.fn(), patch: jest.fn(), post: jest.fn(), put: jest.fn() }
}));

jest.mock('../hooks/useAuthHeaders', () => ({
  getAuthHeaders: () => ({ headers: { Authorization: 'Bearer qa' } })
}));

it('invalidates a cached shelf on confirmed trash moves and rejects a mistaken receipt', async () => {
  const note = { _id: 'a', title: 'The original' };
  const deleted = { ...note, trashedAt: '2026-12-12T12:00:00Z' };
  api.get.mockResolvedValueOnce({ data: [note] }).mockResolvedValueOnce({ data: [deleted] });
  api.patch.mockResolvedValueOnce({ data: deleted }).mockResolvedValueOnce({ data: { ...note, _id: 'b' } });
  await getNotebookShelf();
  expect(api.get).toHaveBeenCalledWith('/api/notebook?summary=1&compact=1&desk=1', expect.anything());
  expect(peekNotebookShelf()).toEqual([note]);
  expect(await setNotebookTrashed('a', true)).toEqual(deleted);
  expect(api.patch).toHaveBeenCalledWith('/api/notebook/a/trash', { trashed: true }, expect.anything());
  expect(peekNotebookShelf()).toBeUndefined();
  expect(await getNotebookTrash()).toEqual([deleted]);
  await expect(setNotebookTrashed('a', false)).rejects.toThrow('Could not confirm');
});

describe('exportNotebookMarkdown', () => {
  beforeEach(() => {
    api.get.mockReset();
  });

  it('downloads through the configured API client, not a relative fetch', async () => {
    const blob = new Blob(['# Letter\n'], { type: 'text/markdown' });
    api.get.mockResolvedValue({ data: blob });

    const result = await exportNotebookMarkdown('essay-1');

    expect(result).toBe(blob);
    expect(api.get).toHaveBeenCalledWith('/api/export/notebook/essay-1', {
      headers: { Authorization: 'Bearer qa' },
      responseType: 'blob'
    });
  });
});
