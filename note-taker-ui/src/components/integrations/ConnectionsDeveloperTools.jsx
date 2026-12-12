import React from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import AgentLaunchLinkCard from './AgentLaunchLinkCard';
import ExternalBridgeCard from './ExternalBridgeCard';
import HandoffQueueCard from './HandoffQueueCard';
import OrchestrationPolicyCard from './OrchestrationPolicyCard';
import PersonalAgentsCard from './PersonalAgentsCard';
import WikiMcpConnectCard from './WikiMcpConnectCard';
import useHandoffs from '../../hooks/useHandoffs';
import useAgentBridge from '../../hooks/integrations/useAgentBridge';
import useAgentEntitlements from '../../hooks/integrations/useAgentEntitlements';
import useAgentProtocolPolicy from '../../hooks/integrations/useAgentProtocolPolicy';
import usePersonalAgents from '../../hooks/integrations/usePersonalAgents';

export default function ConnectionsDeveloperTools({ visible }) {
  const personalAgentsModel = usePersonalAgents();
  const entitlementsModel = useAgentEntitlements();
  const policyModel = useAgentProtocolPolicy();
  const bridgeModel = useAgentBridge();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const handoffsModel = useHandoffs({
    enabled: true,
    handoffId: searchParams.get('handoffId') || '',
    onOpenThread: threadId => navigate(`/think?threadId=${encodeURIComponent(threadId)}`),
    onProtocolApprovalQueued: bridgeModel.loadProtocolApprovals,
    personalAgentsOverride: personalAgentsModel.sortedAgents,
    initialStatusFilter: 'all'
  });

  // Retain drafts and one-time keys in memory, never in hidden markup.
  if (!visible) return null;

  return (
    <>
      <AgentLaunchLinkCard compact />
      <WikiMcpConnectCard />
      <ExternalBridgeCard
        bridgeModel={bridgeModel}
        sortedAgents={personalAgentsModel.sortedAgents}
      />
      <HandoffQueueCard
        handoffsModel={handoffsModel}
        sortedAgents={personalAgentsModel.sortedAgents}
        formatDate={handoffsModel.formatDateTime}
        onShowAll={() => navigate('/connections#queue')}
      />
      <PersonalAgentsCard
        agentModel={personalAgentsModel}
        entitlementsModel={entitlementsModel}
        formatDate={handoffsModel.formatDateTime}
      />
      <OrchestrationPolicyCard
        policyModel={policyModel}
        sortedAgents={personalAgentsModel.sortedAgents}
      />
      <a className="connections-contract-link" href="/.well-known/noeis-agent.json">The connection file agents read (JSON)</a>
    </>
  );
}
