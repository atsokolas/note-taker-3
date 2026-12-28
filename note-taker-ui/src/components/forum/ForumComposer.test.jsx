import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import api from '../../api';
import ForumComposer from './ForumComposer';

jest.mock('../../api', () => ({ get: jest.fn(), post: jest.fn() }));

const finding = {
  sourceId: 'issue', itemId: 'private-id', selection: 2,
  title: 'A longer route', passage: 'Marked benches changed the choice of route.',
  boundary: 'One campus.', url: 'https://example.org/routes'
};
const article = { sourceId: 'reading', selection: 0, title: 'Paths', author: 'Sam', url: 'https://example.org/paths' };
const byline = 'Athan T.';
const why = 'Would this hold on a commute?';
const fill = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = name => fireEvent.click(screen.getByRole('button', { name }));
const confirm = () => screen.findByRole('button', { name: 'Post to Forum' });
const open = start => {
  const onClose = jest.fn();
  const onPublished = jest.fn();
  render(<ForumComposer start={{ displayName: byline, ...start }} onClose={onClose} onPublished={onPublished} />);
  return { onClose, onPublished };
};
const preview = (post, previewHash = 'approved') => ({ data: { preview: post, previewHash } });

beforeEach(() => jest.resetAllMocks());

it('previews writing again after editing and publishes only on confirmation with the latest hash', async () => {
  const { onPublished } = open({ kind: 'writing', displayName: 'private@example.org' });
  expect(screen.getByLabelText('Public name')).toHaveValue('');
  expect(screen.getByLabelText('Your post')).toHaveAttribute('maxlength', '650');
  expect(screen.getByRole('button', { name: 'Preview post' })).toBeDisabled();
  fill('Public name', byline);
  fill('Topic', 'Design');
  fill('Your post', why);
  const post = { kind: 'writing', byline, topic: 'Design', title: '', why };
  api.post.mockResolvedValueOnce(preview(post, 'first'));
  click('Preview post');
  await confirm();
  expect(screen.getByRole('dialog', { name: 'Public preview' })).toBeVisible();
  expect(screen.getByText(why)).toBeVisible();
  expect(api.post).toHaveBeenCalledTimes(1);
  expect(api.post).toHaveBeenCalledWith('/api/forum/preview', post, expect.anything());
  expect(onPublished).not.toHaveBeenCalled();
  click('Edit');
  expect(screen.getByLabelText('Your post')).toHaveValue(why);
  fill('Title (optional)', 'A better question');
  const edited = { ...post, title: 'A better question' };
  api.post.mockResolvedValueOnce(preview(edited)).mockResolvedValueOnce({ data: { id: 'new' } });
  click('Preview post');
  fireEvent.click(await confirm());
  await waitFor(() => expect(onPublished).toHaveBeenCalledWith('new'));
  expect(api.post).toHaveBeenLastCalledWith('/api/forum/publish', { ...edited, previewHash: 'approved' }, expect.anything());
  expect(api.get).not.toHaveBeenCalled();
});

it('matches a reordered finding by its private identity and sends only the current index and public words', async () => {
  const other = { ...finding, itemId: 'another', selection: 0, title: 'Other', passage: 'Not requested.' };
  api.get.mockResolvedValue({ data: { sources: [other, { ...finding, why: 'Private recommendation.' }] } });
  open({ kind: 'finding', sourceId: 'issue', selection: 0, itemId: finding.itemId });
  expect(await screen.findByText(finding.passage)).toBeVisible();
  expect(screen.getByLabelText('One finding from your Editions')).toHaveDisplayValue(finding.title);
  expect(screen.getByLabelText('Public name')).toHaveValue(byline);
  expect(screen.getByLabelText('Why is this worth sharing?')).toHaveValue('');
  expect(screen.queryByText('Private recommendation.')).not.toBeInTheDocument();
  expect(api.get).toHaveBeenCalledWith('/api/forum/sources?kind=finding&sourceId=issue', expect.anything());
  fill('Topic', 'Maps');
  fill('Why is this worth sharing?', why);
  const body = { kind: 'finding', sourceId: 'issue', selection: 2, byline, topic: 'Maps', why };
  const { title, passage, boundary, url } = finding;
  api.post.mockResolvedValueOnce(preview({ ...body, title, passage, boundary, url }));
  click('Preview post');
  await confirm();
  expect(api.post).toHaveBeenCalledWith('/api/forum/preview', body, expect.anything());
  expect(screen.getByText(finding.passage)).toBeVisible();
  expect(screen.getByText(/One campus/)).toBeVisible();
  expect(screen.getByRole('link')).toHaveAttribute('href', url);
  api.post.mockRejectedValueOnce({ response: { status: 409, data: { error: 'Preview it again.' } } });
  click('Post to Forum');
  expect(await screen.findByRole('alert')).toHaveTextContent('Preview it again.');
  expect(screen.queryByRole('button', { name: 'Post to Forum' })).not.toBeInTheDocument();
  expect(screen.getByLabelText('Why is this worth sharing?')).toHaveValue(why);
  expect(await screen.findByText(finding.passage)).toBeVisible();
  expect(api.post).toHaveBeenCalledTimes(2);
});

it('never falls back to a different finding when the one opened is unavailable', async () => {
  api.get.mockResolvedValue({ data: { sources: [finding] } });
  open({ kind: 'finding', sourceId: 'issue', selection: 2, itemId: 'removed' });
  expect(await screen.findByText(/selection is unavailable/)).toBeVisible();
  expect(screen.queryByText(finding.passage)).not.toBeInTheDocument();
  fill('Topic', 'Maps');
  fill('Why is this worth sharing?', why);
  expect(screen.getByRole('button', { name: 'Preview post' })).toBeDisabled();
});

it('searches Library, retains separate drafts and shares only the public link by default', async () => {
  const { onClose } = open({ kind: 'writing' });
  fill('Your post', 'Private working draft');
  api.get.mockResolvedValueOnce({ data: { sources: [] } }).mockResolvedValue({ data: { sources: [article] } });
  click('Library');
  expect(await screen.findByText(/No article/)).toBeVisible();
  click('Search');
  fill('Search Library', 'Walk & cycle');
  await screen.findByRole('option', { name: article.title });
  expect(api.get).toHaveBeenLastCalledWith('/api/forum/sources?kind=article&q=Walk+%26+cycle', expect.anything());
  fill('Article from your Library', '0');
  expect(screen.getByRole('link', { name: /Museum/ })).toHaveAttribute('href', '/forum/share/article/reading?mode=selection');
  expect(screen.getByLabelText('Why is this worth sharing?')).toHaveValue('');
  fill('Why is this worth sharing?', why);
  fill('Topic', 'Design');
  click('Write');
  expect(screen.getByLabelText('Your post')).toHaveValue('Private working draft');
  click('Library');
  await screen.findByDisplayValue('Paths');
  expect(screen.getByLabelText('Why is this worth sharing?')).toHaveValue(why);
  const body = { kind: 'article', sourceId: 'reading', selection: 0, byline, topic: 'Design', why };
  api.post.mockResolvedValueOnce(preview({ ...body, ...article }));
  click('Preview post');
  await confirm();
  expect(api.post).toHaveBeenCalledWith('/api/forum/preview', body, expect.anything());
  click('Close');
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('quotes by reference, shows the server preview and preserves the draft on failure', async () => {
  const quote = { id: 'original', byline: 'Lou', topic: 'Cities', why: 'Earlier wording' };
  open({ kind: 'quote', quote, sourceId: quote.id });
  expect(screen.getByLabelText('Your post')).toHaveValue('');
  expect(screen.getByLabelText('Topic')).toHaveValue('Cities');
  fill('Your post', why);
  const body = { kind: 'quote', sourceId: quote.id, selection: 0, byline, topic: 'Cities', why };
  api.post.mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(preview({ ...body, quote: { ...quote, why: 'Current public wording' } }));
  click('Preview post');
  expect(await screen.findByRole('alert')).toHaveTextContent(/try again/);
  expect(screen.getByLabelText('Your post')).toHaveValue(why);
  click('Preview post');
  await confirm();
  expect(api.post).toHaveBeenLastCalledWith('/api/forum/preview', body, expect.anything());
  expect(screen.getByText('Current public wording')).toBeVisible();
  expect(screen.getByRole('link')).toHaveAttribute('href', '/forum/original');
});

it('requires a fresh review if a source changes between picking and preview', async () => {
  const revised = { ...article, title: 'Paths, revised' };
  api.get.mockResolvedValueOnce({ data: { sources: [article] } }).mockResolvedValue({ data: { sources: [revised] } });
  open({ kind: 'article', sourceId: 'reading', displayName: undefined });
  await screen.findByDisplayValue('Paths');
  expect(screen.getByLabelText('Public name')).toHaveValue('');
  fill('Public name', byline);
  fill('Topic', 'Design');
  fill('Why is this worth sharing?', why);
  api.post.mockResolvedValue(preview({ ...revised, byline, topic: 'Design', why }));
  click('Preview post');
  expect(await screen.findByRole('alert')).toHaveTextContent('The source changed.');
  expect(screen.queryByRole('button', { name: 'Post to Forum' })).not.toBeInTheDocument();
  expect(await screen.findByDisplayValue('Paths, revised')).toBeVisible();
  expect(screen.getByLabelText('Why is this worth sharing?')).toHaveValue(why);
  click('Preview post');
  await confirm();
  expect(api.post).toHaveBeenCalledTimes(2);
});

it('keeps confirmation visible after a lost publish response and never posts a second time automatically', async () => {
  const { onPublished } = open({ kind: 'writing' });
  fill('Topic', 'Design');
  fill('Your post', why);
  api.post.mockResolvedValueOnce(preview({ kind: 'writing', byline, topic: 'Design', why }))
    .mockRejectedValueOnce(new Error('timeout'));
  click('Preview post');
  fireEvent.click(await confirm());
  expect(await screen.findByRole('alert')).toHaveTextContent(/Check My posts/);
  expect(screen.getByText(why)).toBeVisible();
  expect(api.post).toHaveBeenCalledTimes(2);
  expect(onPublished).not.toHaveBeenCalled();
});
