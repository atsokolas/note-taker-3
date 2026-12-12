import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { listWikiPages } from '../../api/wiki';
import LibraryHighlights from './LibraryHighlights';
import { deleteHighlight, getHighlights } from '../../api/highlights';

jest.mock('../../api/wiki', () => ({ listWikiPages: jest.fn() }));
beforeEach(() => {
  jest.clearAllMocks();
  listWikiPages.mockResolvedValue([]);
});
jest.mock('./LibraryConceptModal', () => () => null);
jest.mock('./LibraryQuestionModal', () => () => null);
jest.mock('./LibraryNotebookModal', () => () => null);
jest.mock('./LibraryClaimModal', () => () => null);
jest.mock('../../api/highlights', () => ({ deleteHighlight: jest.fn(), getHighlights: jest.fn() }));
jest.mock('../../hooks/useTags', () => () => ({ tags: [] }));

test('a failed Passages read can retry without reporting an empty shelf or losing the group', async () => {
  getHighlights.mockRejectedValueOnce(new Error('interrupted')).mockResolvedValueOnce([
    { _id: 'h1', text: 'A passage to return to.', tags: ['constructor'], articleTitle: 'Notebook', articleId: 'a' }
  ]);
  render(<LibraryHighlights folderOptions={[]} articleOptions={[]} />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Passages');
  expect(screen.queryByText(/No highlights/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('A passage to return to.')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(getHighlights).toHaveBeenCalledTimes(2);
});

test('a selection survives filtering and a failed delete stays selected', async () => {
  const first = { _id: 'one', articleId: 'a', text: 'First selection', tags: ['Books', 'Places'] };
  const second = { _id: 'two', articleId: 'b', text: 'Second selection' };
  getHighlights.mockResolvedValueOnce([first]).mockResolvedValueOnce([second]);
  deleteHighlight.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('interrupted'));
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(true);
  try {
    render(<LibraryHighlights folderOptions={[]} articleOptions={[{ value: 'b', label: 'Second' }]} />);
    fireEvent.click((await screen.findAllByRole('checkbox'))[0]);
    expect(listWikiPages).toHaveBeenCalledTimes(1);
    fireEvent.change(screen.getByDisplayValue('All articles'), { target: { value: 'b' } });
    await screen.findByText(second.text);
    fireEvent.click(screen.getByRole('button', { name: 'Select all in view' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Deleted 1, failed 1.')).toBeInTheDocument();
    expect(deleteHighlight.mock.calls).toEqual([
      [{ articleId: 'a', highlightId: 'one' }],
      [{ articleId: 'b', highlightId: 'two' }]
    ]);
    expect(screen.getByRole('checkbox')).toBeChecked();
  } finally {
    confirm.mockRestore();
  }
});
