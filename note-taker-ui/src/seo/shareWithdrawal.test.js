/** @jest-environment node */
import fs from 'fs';
import { Request, Response } from 'node-fetch';
import path from 'path';
import middleware from '../../middleware';

const shell = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'index.html'), 'utf8');

test('a corrected share and a revoked share are read again on every request', async () => {
  const request = new Request('https://example.test/share/editions/paper');
  const issue = {
    title: 'A ledger at the dock',
    items: [{ title: 'Ledger', finding: '100 ordered' }],
    correction: { text: '100 units shipped → 100 ordered', at: '2026-11-02T00:00:00Z' }
  };
  global.Response = Response;
  global.fetch = jest.fn()
    .mockResolvedValueOnce(new Response(shell))
    .mockResolvedValueOnce(new Response(JSON.stringify(issue)))
    .mockResolvedValueOnce(new Response(shell))
    .mockResolvedValueOnce(new Response(null, { status: 404 }));
  try {
    const corrected = await middleware(request);
    expect(corrected.status).toBe(200);
    expect(corrected.headers.get('cache-control')).toContain('no-store');
    expect(await corrected.text()).toContain('2026-11-02 · 100 units shipped → 100 ordered');
    const gone = await middleware(request);
    expect(gone.status).toBe(404);
    expect(gone.headers.get('cache-control')).toContain('no-store');
    expect(await gone.text()).not.toMatch(/100 ordered|100 units shipped|A ledger at the dock/);
  } finally {
    delete global.fetch;
    delete global.Response;
  }
});
