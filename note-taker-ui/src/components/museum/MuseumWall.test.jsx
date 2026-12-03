import React, { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import MuseumWall from './MuseumWall';

const museum = {
  name: 'Athan Tsokolas',
  handle: 'athan',
  intro: 'What changed how I think.',
  retired: ['2015.1'],
  pieces: [
    { accession: '2016.1', own: false, passage: 'Work on the important problems.', why: 'It made me ask what matters.', title: 'You and Your Research', author: 'Richard Hamming', medium: 'Talk', year: '1986', room: 'Craft', ledTo: ['2021.1'], url: 'https://example.com/hamming', reviewedAt: null },
    { accession: '2021.1', own: true, passage: '', why: 'Where I wrote it down.', title: 'On taste', author: '', medium: 'Wiki page in Noeis', year: '2021', room: 'Craft', ledTo: [], url: '', reviewedAt: null },
    { accession: '2021.2', own: false, passage: 'Less, but better.', why: 'The shortest design brief.', title: 'Ten principles', author: 'Dieter Rams', medium: 'Essay', year: '1976', room: 'Time', ledTo: [], url: '', reviewedAt: null }
  ]
};

function Visit({ start = '' }) {
  const [open, setOpen] = useState(start);
  return <MuseumWall museum={museum} open={open} onOpen={setOpen} />;
}

const plate = name => screen.getByRole('button', { name: new RegExp(name) });

describe('MuseumWall', () => {
  it('lists every piece as a numbered plate under the year it arrived, what you made in your own ink', () => {
    render(<Visit />);
    expect(screen.getByRole('heading', { name: 'Athan Tsokolas’s wall' })).toBeInTheDocument();
    const wall = within(screen.getByRole('list', { name: 'Athan Tsokolas’s wall' }));
    expect(wall.getAllByRole('listitem')).toHaveLength(3);
    const years = { selector: '.museum-plate__year' };
    expect(wall.getByText('2016', years)).toBeInTheDocument();
    expect(wall.getAllByText('2021', years)).toHaveLength(1);
    expect(plate('Work on the important problems').closest('li')).not.toHaveClass('is-own');
    expect(plate('On taste').closest('li')).toHaveClass('is-own');
    expect(within(plate('Less, but better')).getByText('Plate 3')).toBeInTheDocument();
  });

  it('shows its owner a piece an agent hung as pencil, with whose hand it is in', () => {
    const pencilled = { ...museum, pieces: [museum.pieces[0], { ...museum.pieces[2], pencil: { agent: 'Codex', at: '2026-12-02T00:00:00Z' } }] };
    render(<MuseumWall museum={pencilled} open="2021.2" onOpen={() => {}} />);
    const li = document.querySelector('[data-accession="2021.2"]');
    expect(li).toHaveClass('is-pencil');
    expect(screen.getByText('In pencil. Codex hung this; visitors see it once you ink it.')).toBeInTheDocument();
    expect(document.querySelector('[data-accession="2016.1"]')).not.toHaveClass('is-pencil');
  });

  it('touching a plate traces what it stands on and lets the rest fade', () => {
    render(<Visit />);
    fireEvent.pointerEnter(plate('On taste').closest('li'));
    expect(plate('On taste').closest('li')).toHaveClass('is-traced');
    expect(plate('Work on the important problems').closest('li')).toHaveClass('is-traced');
    expect(plate('Less, but better').closest('li')).not.toHaveClass('is-traced');
  });

  it('opens a plate into its spread in place, follows its plate links, and closes on Escape', () => {
    render(<Visit />);
    fireEvent.click(plate('Work on the important problems'));
    const spread = within(screen.getByRole('article', { name: 'You and Your Research' }));
    expect(spread.getByText('It made me ask what matters.')).toBeInTheDocument();
    expect(spread.getByText('AT.2016.1')).toBeInTheDocument();
    expect(spread.getByRole('link', { name: 'Read it' })).toHaveAttribute('href', 'https://example.com/hamming#:~:text=Work%20on%20the%20important%20problems.');
    expect(screen.getByRole('button', { name: 'Close plate 1' })).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(spread.getByRole('button', { name: 'plate 2' }));
    expect(screen.getByRole('article', { name: 'On taste' })).toBeVisible();
    fireEvent.keyDown(screen.getByRole('article', { name: 'On taste' }), { key: 'Escape' });
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
  });

  it('walks the plates in hanging order', () => {
    render(<Visit start="2021.2" />);
    fireEvent.keyDown(screen.getByRole('article', { name: 'Ten principles' }), { key: 'ArrowRight' });
    expect(screen.getByRole('article', { name: 'You and Your Research' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Previous plate' }));
    expect(screen.getByRole('article', { name: 'Ten principles' })).toBeInTheDocument();
  });

  it('shows the piece in a private wall without a public address', () => {
    render(<MuseumWall museum={{ ...museum, open: false }} open="2016.1" onOpen={jest.fn()} />);
    const spread = within(screen.getByRole('article', { name: 'You and Your Research' }));
    expect(spread.getByRole('link', { name: 'Read it' })).toBeInTheDocument();
    expect(spread.queryByRole('button', { name: 'Copy link to this piece' })).not.toBeInTheDocument();
  });

  it('prints as its catalogue', () => {
    window.print = jest.fn();
    render(<Visit />);
    fireEvent.click(screen.getByRole('button', { name: 'Print the catalogue' }));
    expect(window.print).toHaveBeenCalled();
  });

  it('says so when a shared piece was taken down', () => {
    render(<Visit start="2015.1" />);
    expect(screen.getByRole('status')).toHaveTextContent('This piece was taken down from the wall.');
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
  });
});
