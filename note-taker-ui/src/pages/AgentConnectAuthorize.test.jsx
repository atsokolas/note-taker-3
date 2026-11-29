import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import AgentConnectAuthorize from './AgentConnectAuthorize';
import { approveAgentConnectSession, getAgentConnectApprovalSession } from '../api/agent';

jest.mock('../api/agent', () => ({
  getAgentConnectApprovalSession: jest.fn(),
  approveAgentConnectSession: jest.fn()
}));

describe('AgentConnectAuthorize', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getAgentConnectApprovalSession.mockResolvedValue({
      session: {
        sessionId: 'nac_123',
        runtimeLabel: 'Hermes',
        label: 'Hermes local',
        scopes: ['read'],
        requestedApiUrl: 'https://api.noeis.example',
        expiresAt: '2099-09-17T13:00:00.000Z',
        status: 'pending'
      }
    });
    approveAgentConnectSession.mockResolvedValue({
      session: {
        sessionId: 'nac_123',
        runtimeLabel: 'Hermes',
        label: 'Hermes local',
        status: 'approved',
        scopes: ['read']
      }
    });
  });

  it('approves a local agent connection request', async () => {
    render(
      <BrowserRouter>
        <AgentConnectAuthorize searchOverride="?session=nac_123" />
      </BrowserRouter>
    );

    expect(await screen.findByText('Hermes, as it describes itself')).toBeInTheDocument();
    expect(screen.queryByText('ABCD-1234')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('The code your agent shows'), { target: { value: 'ABCD-1234' } });
    expect(screen.getByText('Read and search everything you have saved and written')).toBeInTheDocument();
    expect(screen.getByText('https://api.noeis.example')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));

    await waitFor(() => {
      expect(approveAgentConnectSession).toHaveBeenCalledWith('nac_123', { deviceCode: 'ABCD-1234' });
    });
    expect(await screen.findByText('Approved.')).toBeInTheDocument();
  });

  it('offers the agent and Connections as ways forward when no request is supplied', async () => {
    render(<BrowserRouter><AgentConnectAuthorize /></BrowserRouter>);
    expect(await screen.findByRole('alert')).toHaveTextContent('Return to your agent and start a new connection request.');
    expect(screen.getByRole('link', { name: 'Open Connections' })).toHaveAttribute('href', '/connections#agents');
    expect(getAgentConnectApprovalSession).not.toHaveBeenCalled();
  });

  it('replaces an expired request with a fresh start', async () => {
    getAgentConnectApprovalSession.mockResolvedValueOnce({ session: { status: 'expired' } });
    render(<BrowserRouter><AgentConnectAuthorize searchOverride="?session=nac_123" /></BrowserRouter>);
    expect(await screen.findByRole('alert')).toHaveTextContent('This connection request has expired.');
    expect(screen.getByRole('link', { name: 'Open Connections' })).toBeInTheDocument();
    expect(screen.queryByText(/Type the code it shows you/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText('The code your agent shows')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
  });

  it('shows recovery when the request expires while approval is being submitted', async () => {
    approveAgentConnectSession.mockRejectedValueOnce({ response: { status: 409, data: { session: { status: 'expired' } } } });
    render(<BrowserRouter><AgentConnectAuthorize searchOverride="?session=nac_123" /></BrowserRouter>);
    fireEvent.change(await screen.findByLabelText('The code your agent shows'), { target: { value: 'ABCD-1234' } });
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This connection request has expired.');
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    expect(approveAgentConnectSession).toHaveBeenCalledTimes(1);
  });

  it('retries a failed lookup without attempting approval', async () => {
    getAgentConnectApprovalSession.mockRejectedValueOnce(new Error('offline'));
    render(<BrowserRouter><AgentConnectAuthorize searchOverride="?session=nac_123" /></BrowserRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'Try loading again' }));
    expect(await screen.findByLabelText('The code your agent shows')).toBeInTheDocument();
    expect(approveAgentConnectSession).not.toHaveBeenCalled();
  });

  it('shows the existing approval when the server says the request is already approved', async () => {
    approveAgentConnectSession.mockRejectedValueOnce({ response: { status: 409, data: { session: { status: 'approved' } } } });
    render(<BrowserRouter><AgentConnectAuthorize searchOverride="?session=nac_123" /></BrowserRouter>);
    fireEvent.change(await screen.findByLabelText('The code your agent shows'), { target: { value: 'ABCD-1234' } });
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(await screen.findByText('Approved.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
  });

  it('asks the user to check the agent when approval could not be confirmed', async () => {
    approveAgentConnectSession.mockRejectedValueOnce(new Error('offline'));
    render(<BrowserRouter><AgentConnectAuthorize searchOverride="?session=nac_123" /></BrowserRouter>);
    fireEvent.change(await screen.findByLabelText('The code your agent shows'), { target: { value: 'ABCD-1234' } });
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Return to your agent and check the connection.');
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    expect(approveAgentConnectSession).toHaveBeenCalledTimes(1);
  });
});
