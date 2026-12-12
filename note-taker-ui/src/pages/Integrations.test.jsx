import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import * as router from 'react-router-dom';
import Integrations from './Integrations';
import { getMorningPaperSettings } from '../api/dailyLoop';
import {
  claimAgentHandoff,
  getAgentEntitlements,
  getAgentProtocolPolicy,
  listAgentHandoffs,
  listAgentProtocolApprovals,
  listAgentTokens,
  listPersonalAgents
} from '../api/agent';

jest.mock('./DataIntegrations', () => function MockDataIntegrations() {
  return <div data-testid="connections-sources">Sources panel</div>;
});

jest.mock('../components/integrations/ConnectionsActivity', () => function MockConnectionsActivity() {
  return <div data-testid="connections-activity">Activity panel</div>;
});

jest.mock('../api/dailyLoop', () => ({
  getMorningPaperSettings: jest.fn()
}));

jest.mock('../api/agent', () => ({
  claimAgentHandoff: jest.fn(),
  getAgentEntitlements: jest.fn(),
  getAgentProtocolPolicy: jest.fn(),
  listAgentHandoffs: jest.fn(),
  listAgentProtocolApprovals: jest.fn(),
  listAgentTokens: jest.fn(),
  listPersonalAgents: jest.fn()
}));

const expectDeveloperReads = count => {
  const reads = [listPersonalAgents, getAgentEntitlements, getAgentProtocolPolicy, listAgentProtocolApprovals, listAgentHandoffs];
  for (const request of reads) expect(request).toHaveBeenCalledTimes(count);
};

const openConnections = (path = '/connections') => {
  window.history.replaceState({}, '', path);
  jest.spyOn(router, 'useSearchParams').mockImplementation(() => [new URLSearchParams(window.location.search)]);
  return render(<Integrations />);
};

describe('Connections center', () => {
  beforeEach(() => {
    getMorningPaperSettings.mockResolvedValue({ inboundAddress: '' });
    listAgentTokens.mockResolvedValue({ tokens: [{ id: 't1', label: 'Reading helper' }] });
    listPersonalAgents.mockResolvedValue([]);
    getAgentEntitlements.mockResolvedValue({});
    getAgentProtocolPolicy.mockResolvedValue({});
    listAgentProtocolApprovals.mockResolvedValue({ approvals: [] });
    listAgentHandoffs.mockResolvedValue({ handoffs: [] });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    window.history.replaceState({}, '', '/');
  });

  it('gives the reader their own forwarding address, only once email-in is set up', async () => {
    getMorningPaperSettings.mockResolvedValueOnce({ inboundAddress: 'read+abc.def@noeis.io' });
    const { unmount } = openConnections();
    expect((await screen.findByText('read+abc.def@noeis.io')).closest('p'))
      .toHaveTextContent('Forward newsletters to read+abc.def@noeis.io.');
    unmount();

    openConnections();
    await screen.findByRole('tab', { name: 'Agents 1' });
    expect(getMorningPaperSettings).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/Forward newsletters/)).not.toBeInTheDocument();
  });

  it('keeps the agent count across tabs without reading developer settings or queues', async () => {
    openConnections();
    expect(screen.getByRole('heading', { name: 'Connections' })).toBeInTheDocument();
    expect(screen.getByText('Bring your reading in. Choose who can work with it.')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Sources/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('connections-sources')).toBeInTheDocument();

    const agents = await screen.findByRole('tab', { name: 'Agents 1' });
    expectDeveloperReads(0);
    fireEvent.click(agents);
    expect(screen.getByRole('heading', { name: 'Agents' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Connect an agent' })).toBeInTheDocument();
    expect(screen.getByText('For developers')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Activity/ }));
    expect(screen.getByTestId('connections-activity')).toBeInTheDocument();
    expect(listAgentTokens).toHaveBeenCalledTimes(1);
    expectDeveloperReads(0);
  });

  it('loads developer controls on demand and keeps drafts out of the DOM while hidden', async () => {
    openConnections('/connections#agents');
    await screen.findByText('Reading helper');
    const summary = screen.getByText('For developers').closest('summary');
    expectDeveloperReads(0);
    fireEvent.click(summary);
    const title = await screen.findByPlaceholderText(/Investigate contradictions/);
    expectDeveloperReads(1);
    fireEvent.change(title, { target: { value: 'Private draft' } });
    fireEvent.click(summary);
    await waitFor(() => expect(screen.queryByDisplayValue('Private draft')).not.toBeInTheDocument());
    fireEvent.click(summary);
    expect(await screen.findByDisplayValue('Private draft')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /Activity/ }));
    expect(screen.queryByDisplayValue('Private draft')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /Agents/ }));
    expect(screen.getByDisplayValue('Private draft')).toBeInTheDocument();
    expectDeveloperReads(1);
  });

  it('shows queue errors after following #queue from another tab', async () => {
    listAgentHandoffs.mockRejectedValueOnce({ response: { data: { error: 'Queue unavailable' } } });
    openConnections('/connections#activity');
    await screen.findByRole('tab', { name: 'Agents 1' });
    expectDeveloperReads(0);
    window.history.pushState({}, '', '/connections#queue');
    fireEvent(window, new Event('hashchange'));
    expect(await screen.findByText('Queue unavailable')).toBeInTheDocument();
    expectDeveloperReads(1);
    expect(screen.getByText('Reading helper')).toBeInTheDocument();
  });

  it('opens a linked handoff and refreshes pending approvals when a claim requires one', async () => {
    listAgentHandoffs.mockResolvedValueOnce({ handoffs: [{ handoffId: 'h1', title: 'Read the draft' }] });
    claimAgentHandoff.mockResolvedValueOnce({ status: 'approval_required' });
    openConnections('/connections?handoffId=h1#queue');
    expect(screen.getByRole('tab', { name: /Agents/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('For developers').closest('details')).toHaveAttribute('open');
    const claim = await screen.findByRole('button', { name: 'Claim' });
    expectDeveloperReads(1);
    expect(listAgentHandoffs).toHaveBeenCalledWith(expect.objectContaining({ handoffId: 'h1', status: 'all' }));
    expect(getMorningPaperSettings).not.toHaveBeenCalled();
    fireEvent.click(claim);
    expect(await screen.findByText('Claim queued for approval.')).toBeInTheDocument();
    expect(listAgentProtocolApprovals).toHaveBeenCalledTimes(2);
  });
});
