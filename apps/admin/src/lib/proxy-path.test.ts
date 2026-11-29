import { describe, expect, it } from 'vitest';
import { buildUpstreamUrl, isAllowedProxyRequest, isSameOrigin } from './proxy-path';

const ID = 'c3b3d5d9-06e4-444a-83d1-c9fb69153ded';
const BASE = 'http://localhost:4000';

describe('proxy allow-list', () => {
  it('allows the read endpoints the dashboard uses', () => {
    for (const p of ['me', 'overview', 'payments', 'users', 'kyc', 'alerts', 'tickets', 'system', 'reconciliation', 'rates', 'settings', 'audit-logs']) {
      expect(isAllowedProxyRequest('GET', [p]), p).toBe(true);
    }
    expect(isAllowedProxyRequest('GET', ['payments', ID])).toBe(true);
  });

  it('allows only the documented write actions, with the right method', () => {
    expect(isAllowedProxyRequest('POST', ['payments', ID, 'refund'])).toBe(true);
    expect(isAllowedProxyRequest('POST', ['payments', ID, 'status-inquiry'])).toBe(true);
    expect(isAllowedProxyRequest('POST', ['users', ID, 'status'])).toBe(true);
    expect(isAllowedProxyRequest('POST', ['kyc', ID, 'review'])).toBe(true);
    expect(isAllowedProxyRequest('PATCH', ['alerts', ID])).toBe(true);
    expect(isAllowedProxyRequest('POST', ['tickets', ID, 'reply'])).toBe(true);
    expect(isAllowedProxyRequest('POST', ['reconciliation', 'run'])).toBe(true);
    expect(isAllowedProxyRequest('PUT', ['rates', 'KHR'])).toBe(true);
    expect(isAllowedProxyRequest('PUT', ['settings', 'fees'])).toBe(true);
  });

  it('has no route that could edit a payment, its status or the ledger', () => {
    for (const m of ['PUT', 'PATCH', 'DELETE', 'POST']) {
      expect(isAllowedProxyRequest(m, ['payments', ID]), m).toBe(false);
      expect(isAllowedProxyRequest(m, ['payments', ID, 'status']), m).toBe(false);
      expect(isAllowedProxyRequest(m, ['ledger', ID]), m).toBe(false);
      expect(isAllowedProxyRequest(m, ['ledger']), m).toBe(false);
    }
    expect(isAllowedProxyRequest('GET', ['payments', ID, 'refund'])).toBe(false);
    expect(isAllowedProxyRequest('DELETE', ['users', ID])).toBe(false);
  });

  it('refuses auth endpoints, unknown resources and malformed segments', () => {
    expect(isAllowedProxyRequest('POST', ['auth', 'login'])).toBe(false);
    expect(isAllowedProxyRequest('POST', ['auth', 'logout'])).toBe(false);
    expect(isAllowedProxyRequest('GET', [])).toBe(false);
    expect(isAllowedProxyRequest('GET', ['unknown'])).toBe(false);
    expect(isAllowedProxyRequest('GET', ['..', 'v1', 'config'])).toBe(false);
    expect(isAllowedProxyRequest('GET', ['payments', '..'])).toBe(false);
    expect(isAllowedProxyRequest('GET', ['payments', '%2e%2e'])).toBe(false);
    expect(isAllowedProxyRequest('GET', ['payments', 'a/b'])).toBe(false);
    expect(isAllowedProxyRequest('GET', ['payments', 'a?x=1'])).toBe(false);
    expect(isAllowedProxyRequest('GET', ['payments', ''])).toBe(false);
    expect(isAllowedProxyRequest('GET', ['payments', ID, 'refund', 'extra', 'more'])).toBe(false);
  });

  it('builds URLs only under /admin/v1 of the configured API', () => {
    expect(buildUpstreamUrl(BASE, 'GET', ['payments'], '?limit=25&status=succeeded')).toBe('http://localhost:4000/admin/v1/payments?limit=25&status=succeeded');
    expect(buildUpstreamUrl(`${BASE}/`, 'get', ['overview'])).toBe('http://localhost:4000/admin/v1/overview');
    expect(buildUpstreamUrl('https://api.example.test/base', 'GET', ['me'])).toBe('https://api.example.test/base/admin/v1/me');
    expect(buildUpstreamUrl(BASE, 'GET', ['..', '..', 'v1', 'config'])).toBeNull();
    expect(buildUpstreamUrl(BASE, 'POST', ['auth', 'login'])).toBeNull();
    expect(buildUpstreamUrl(BASE, 'DELETE', ['payments', ID])).toBeNull();
  });
});

describe('isSameOrigin', () => {
  it('accepts matching origins and rejects foreign ones', () => {
    expect(isSameOrigin('http://localhost:3000', 'localhost:3000')).toBe(true);
    expect(isSameOrigin('https://evil.example', 'localhost:3000')).toBe(false);
    expect(isSameOrigin('http://localhost:3001', 'localhost:3000')).toBe(false);
    expect(isSameOrigin('not a url', 'localhost:3000')).toBe(false);
    expect(isSameOrigin('http://localhost:3000', null)).toBe(false);
    expect(isSameOrigin(null, 'localhost:3000')).toBe(true);
  });
});
