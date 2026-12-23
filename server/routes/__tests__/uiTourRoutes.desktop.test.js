const assert = require('assert');
const http = require('http');
const express = require('express');
const { buildUiTourRouter } = require('../uiTourRoutes');
const { buildAuthenticateAgentToken, hashAgentTokenSecret, requireHumanOrDesktop } = require('../../services/agentTokenService');

/* Your own desktop hangs the wall you chose, and may only look at it; an
   agent's token may not. */
const run = async () => {
  const tokens = { desktop: ['capture'], editor: ['agent-write'], reader: ['read'] };
  const capture = buildAuthenticateAgentToken({
    AgentToken: { findOne: async ({ hashedSecret }) => {
      const label = Object.keys(tokens).find(name => hashAgentTokenSecret(`ntk_at_${name}`) === hashedSecret);
      return label && { _id: label, label, userId: 'u1', scopes: tokens[label] };
    } },
    isAccountActive: () => true, requiredScope: 'capture', consume: false
  });
  const scope = { workspaceType: 'global', workspaceId: '' };
  const app = express();
  app.use(buildUiTourRouter({
    authenticateToken: (_req, res) => res.sendStatus(401),
    ownDesktop: [capture, requireHumanOrDesktop],
    UiSettings: { findOne: ({ userId }) => ({ lean: async () => (userId === 'u1' ? { backdrop: 'monet' } : null) }) },
    normalizeUiSettingsScope: () => scope,
    buildUiSettingsResponse: settings => settings
  }));
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const ask = (label, method = 'GET') => fetch(`http://127.0.0.1:${server.address().port}/api/ui-settings`, {
    method, headers: { authorization: `Bearer ntk_at_${label}` }
  });
  try {
    assert.deepStrictEqual(await (await ask('desktop')).json(), { backdrop: 'monet' });
    assert.strictEqual((await ask('desktop', 'PUT')).status, 401);
    assert.strictEqual((await ask('editor')).status, 403);
    assert.strictEqual((await ask('reader')).status, 403);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
};

run().catch((error) => { console.error(error); process.exitCode = 1; });
