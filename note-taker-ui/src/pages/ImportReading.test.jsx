import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ImportReading from './ImportReading';
import { connectReadwiseToken, importExportFiles, syncReadwiseConnection } from '../api/imports';

jest.mock('../api/imports', () => ({
  connectReadwiseToken: jest.fn(), importExportFiles: jest.fn(), syncReadwiseConnection: jest.fn()
}));

const open = () => render(<MemoryRouter><ImportReading /></MemoryRouter>);
const click = name => fireEvent.click(screen.getByRole('button', { name }));

it('uses a multi-file upload and links only to confirmed destinations', async () => {
  open();
  const files = [new File(['a'], 'My Clippings.txt'), new File(['b'], 'June.md')];
  importExportFiles.mockRejectedValueOnce({ response: { data: { error: 'Too large' } } })
    .mockResolvedValueOnce({ summary: 'One book and one note.', warnings: ['One file skipped.'], importedArticleIds: ['a'], importedEntryIds: ['b'] });
  fireEvent.change(screen.getByLabelText('Kindle, CSV or notes'), { target: { files } });
  click('Import files');
  expect(await screen.findByRole('alert')).toHaveTextContent('Too large');
  expect(screen.queryByText(/Open source/)).toBeNull();
  click('Import files');
  expect(await screen.findByText('Open source →')).toHaveAttribute('href', '/library?articleId=a');
  expect(screen.getByText('Open note →')).toHaveAttribute('href', '/think?tab=notebook&entryId=b');
  expect(screen.getByText('One file skipped.')).toBeVisible();
  expect(importExportFiles).toHaveBeenLastCalledWith(files);
});

it('masks the token and retries a failed sync without reconnecting', async () => {
  open();
  const token = screen.getByLabelText('Readwise access token');
  expect(token).toHaveAttribute('type', 'password');
  connectReadwiseToken.mockResolvedValueOnce({ id: 'rw' });
  syncReadwiseConnection.mockRejectedValueOnce(new Error()).mockResolvedValueOnce({});
  fireEvent.change(token, { target: { value: ' fixture ' } });
  click('Connect and import');
  expect(await screen.findByRole('alert')).toBeVisible();
  expect(screen.queryByLabelText('Readwise access token')).toBeNull();
  click('Sync Readwise');
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Nothing new came in'));
  expect(connectReadwiseToken).toHaveBeenCalledTimes(1);
  expect(connectReadwiseToken).toHaveBeenCalledWith({ apiToken: 'fixture' });
  expect(syncReadwiseConnection).toHaveBeenLastCalledWith({ connectionId: 'rw' });
  expect(screen.queryByText(/Open source/)).toBeNull();
});
