import fs from 'fs';
import path from 'path';

const publicPath = (...parts) => path.join(process.cwd(), 'public', ...parts);

describe('public NOEIS agent discovery', () => {
  it('advertises the remote address and the local CLI, and the metadata proof', () => {
    const contract = JSON.parse(fs.readFileSync(
      publicPath('.well-known', 'noeis-agent.json'),
      'utf8'
    ));

    expect(contract.schema).toBe('noeis.agent-discovery.v1');
    expect(contract.transports).toEqual([
      expect.objectContaining({ type: 'streamable-http', url: 'https://www.noeis.io/mcp' }),
      expect.objectContaining({ type: 'stdio', command: 'noeis', args: ['mcp'] })
    ]);
    expect(contract.authorization.supportedScopes).toEqual(['read', 'agent-write', 'work']);
    expect(contract.authorization.scopeRules['agent-write']).toMatch(/pencil/);
    expect(contract.authorization.defaultScope).toBe('read');
    expect(contract.verification.tool).toBe('connection_info');
    expect(contract.verification.contentRead).toBe(false);
    expect(contract.verification.contentWritten).toBe(false);
    expect(contract.capabilities.editions.tools).toContain('file_edition_items');
  });

  it('documents human approval, exact scope, and the runtime verification boundary', () => {
    const guide = fs.readFileSync(publicPath('skill.md'), 'utf8');

    expect(guide).toContain('noeis connect openclaw --scope read');
    expect(guide).toContain('https://www.noeis.io/mcp');
    expect(guide).toMatch(/Only the human approves/i);
    expect(guide).toMatch(/connection_info/);
    expect(guide).toMatch(/does not prove.*runtime.*loaded/i);
    expect(guide).not.toMatch(/open.*approval.*on behalf/i);
    expect(guide).toMatch(/configure_edition[\s\S]*file_edition_items/);
    expect(guide).toMatch(/refuses an item without a boundary/);
  });

  it('sends /mcp and its sign-in to the API, and answers 404 for any other /.well-known path', () => {
    const { rewrites } = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'vercel.json'), 'utf8'));
    const at = source => rewrites.findIndex(rule => rule.source === source);
    for (const source of ['/mcp', '/oauth/:path*', '/.well-known/oauth-protected-resource', '/.well-known/oauth-authorization-server']) {
      expect(rewrites[at(source)].destination).toMatch(/^https:\/\/note-taker-3-unrg\.onrender\.com\//);
    }
    const app = rewrites[rewrites.length - 1];
    expect(app.destination).toBe('/');
    expect(new RegExp(`^${app.source}$`).test('/.well-known/mcp.json')).toBe(false);
    expect(new RegExp(`^${app.source}$`).test('/library')).toBe(true);
  });

  it('links the agent setup guide from the public guides index', () => {
    const index = fs.readFileSync(publicPath('guides', 'index.html'), 'utf8');
    expect(index).toMatch(/href="\/skill\.md"/);
    expect(index).toMatch(/Connect an agent to NOEIS/i);
  });
});
