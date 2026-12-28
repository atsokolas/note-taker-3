import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { PostBody } from './ForumPost';

const url = 'https://example.org/an-essay';
const why = 'Which tool would you miss?\n\n' + url;
const writing = { kind: 'writing', title: 'Tools', why };

it('uses the same source link in preview and discussion without changing the words', () => {
  const view = render(<PostBody post={writing} />);
  const source = screen.getByRole('link', { name: url });
  expect(source).toHaveAttribute('href', url);
  expect(source).toHaveAttribute('rel', 'noreferrer ugc');
  view.rerender(<PostBody post={{ ...writing, id: 'tools' }} />);
  expect(screen.getByRole('link', { name: url })).toHaveAttribute('href', url);
  expect(screen.getByText(/Which tool/).textContent).toBe(why);
});

it('keeps the source and untitled discussion as separate links in the feed', () => {
  render(<MemoryRouter><PostBody feed post={{ ...writing, id: 'tools', title: '' }} /></MemoryRouter>);
  expect(screen.getByRole('link', { name: /Which tool/ })).toHaveAttribute('href', '/forum/tools');
  expect(screen.getByRole('link', { name: url })).toHaveAttribute('href', url);
});

it.each(['Read ' + url, 'https://', 'https://user@example.org/', 'data:text/plain,hello', url + ' and more'])(
  'leaves an inline or unsuitable reference as plain text (%s)', line => {
    render(<PostBody post={{ ...writing, why: 'Text\n' + line }} />);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  }
);
