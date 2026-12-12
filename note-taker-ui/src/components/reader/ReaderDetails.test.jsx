import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import ReaderDetails from './ReaderDetails';

describe('ReaderDetails', () => {
  it('waits for a native toggle and preserves a search across closing and reopening', async () => {
    render(
      <ReaderDetails summary="Supporting context">
        <input aria-label="Search highlights" />
      </ReaderDetails>
    );
    const details = screen.getByRole('group');
    expect(details).not.toHaveAttribute('open');
    expect(screen.queryByLabelText('Search highlights')).not.toBeInTheDocument();

    details.open = true;
    const search = await screen.findByLabelText('Search highlights');
    fireEvent.change(search, { target: { value: 'pricing' } });
    fireEvent.click(screen.getByText('Supporting context'));
    expect(search).not.toBeVisible();
    fireEvent.click(screen.getByText('Supporting context'));
    expect(screen.getByLabelText('Search highlights')).toHaveValue('pricing');
  });

  it('renders a requested section immediately', () => {
    render(<ReaderDetails summary="Provenance" defaultOpen>Visible provenance</ReaderDetails>);
    expect(screen.getByText('Visible provenance')).toBeVisible();
  });
});
