import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { createNotebookEntry } from '../../api/notebook';
import { resolveNotebookSource } from '../think/notebook/notebookSourceModel';
import { ClosingQuestion, closingQuestion } from './ClosingQuestion';
import { Revisit } from './Revisit';
import { readEdition } from './editionReadingState';

jest.mock('react-router-dom', () => ({
  Link: ({ to, children }) => <a href={to}>{children}</a>
}));
jest.mock('../../api/notebook', () => ({ createNotebookEntry: jest.fn() }));
jest.mock('../../api/readerState', () => ({
  readReaderState: async () => ({}), saveReaderState: async () => {}
}));

const question = 'Did a second lab reproduce the result?';
const issue = {
  _id: 'current', number: 4, profileLabel: 'Friday', watchNext: ['Trial dates', question],
  items: [{ title: 'The original trial' }, { title: 'An independent test' }]
};
const asReader = id => localStorage.setItem('token', `a.${btoa(JSON.stringify({ id }))}.b`);
beforeEach(() => {
  localStorage.clear();
  asReader('owner');
  jest.clearAllMocks();
});

it('uses a filed question first and grounds the fallback in the readings', () => {
  expect(closingQuestion(issue)).toBe(question);
  expect(closingQuestion({ throughLine: question })).toBe(question);
  expect(closingQuestion({ items: [{ why: 'Start with the figure. What did the authors miss?' }] }))
    .toBe('What did the authors miss?');
  const comparison = closingQuestion({ items: issue.items });
  issue.items.forEach(item => expect(comparison).toContain(item.title));
  expect(closingQuestion({ items: issue.items.slice(0, 1) })).toContain(issue.items[0].title);
  expect(closingQuestion({})).toBe('');
});

it('keeps the draft and its original question across a failed save, a new filing and an issue change', async () => {
  const response = 'Only the smaller experiment.';
  createNotebookEntry.mockRejectedValueOnce(new Error()).mockResolvedValueOnce({ _id: 'saved' });
  const { rerender } = render(<ClosingQuestion issue={issue} />);
  const save = screen.getByRole('button', { name: 'Save answer to Think' });
  expect(save).toBeDisabled();
  fireEvent.change(screen.getByRole('textbox', { name: question }), { target: { value: response } });
  fireEvent.click(save);
  expect(await screen.findByRole('alert')).toHaveTextContent('Your draft is still here');
  rerender(<ClosingQuestion issue={{ ...issue, _id: 'other' }} />);
  expect(screen.getByRole('textbox')).toHaveValue('');
  rerender(<ClosingQuestion issue={{ ...issue, watchNext: ['A new direction?'] }} />);
  expect(screen.getByRole('textbox', { name: question })).toHaveValue(response);
  fireEvent.click(screen.getByRole('button', { name: 'Save answer to Think' }));
  expect(await screen.findByRole('link', { name: /Open answer in Think/ }))
    .toHaveAttribute('href', '/think?tab=notebook&entryId=saved');
  const [payload] = createNotebookEntry.mock.calls[1];
  expect(payload).toEqual({
    title: 'After Friday · Edition 4', source: 'edition-answer',
    blocks: [
      { type: 'quote', text: question, articleTitle: 'Friday · Edition 4', sourcePath: '/editions/current' },
      { type: 'paragraph', text: response }
    ]
  });
  expect(resolveNotebookSource(payload)).toMatchObject({ href: '/editions/current', label: 'Friday · Edition 4' });
  expect(readEdition('current', 'answer')).toEqual({ question, entryId: 'saved' });
  asReader('another');
  expect(readEdition('current', 'answer')).toBeNull();
  asReader('owner');
  fireEvent.click(screen.getByRole('button', { name: 'Answer the new question' }));
  expect(screen.getByRole('textbox', { name: 'A new direction?' })).toHaveValue('');
});

it('links only actual earlier appearances and never manufactures a follow-up', () => {
  const prior = { _id: 'prior', number: 1, watchNext: [question] };
  const paper = { issues: [prior, { _id: 'middle', number: 3 }, issue, { _id: 'later', watchNext: [question] }] };
  const { rerender } = render(<Revisit issue={issue} paper={paper} />);
  expect(screen.getByRole('link', { name: 'Since Edition 1' })).toHaveAttribute('href', '/editions/prior');
  expect(screen.getByText(question)).toBeVisible();
  expect(screen.queryByText('Happened')).toBeNull();
  const answered = { ...issue, followUps: [{ watch: question.toUpperCase(), status: 'happened', note: 'Two labs.' }] };
  rerender(<Revisit issue={answered} paper={paper} />);
  expect(screen.getByText('Two labs.')).toBeVisible();
  expect(screen.getAllByRole('listitem')).toHaveLength(1);
  rerender(<Revisit issue={answered} paper={{ issues: [issue] }} />);
  expect(screen.getByText('Two labs.')).toBeVisible();
  expect(screen.queryByRole('link')).toBeNull();
  rerender(<Revisit issue={issue} paper={{ issues: [issue] }} />);
  expect(screen.queryByRole('complementary')).toBeNull();
});
