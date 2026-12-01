import { checkServer, normalizeServerUrl } from '../lib/serverUrl';

describe('normalizeServerUrl', () => {
  it.each([
    ['192.168.1.20', 'http://192.168.1.20:4000'],
    [' 192.168.1.20:4000 ', 'http://192.168.1.20:4000'],
    ['http://192.168.1.20:4000/', 'http://192.168.1.20:4000'],
    ['HTTP://my-pc.local', 'http://my-pc.local:4000'],
    ['https://10.0.0.5:8443', 'https://10.0.0.5:8443'],
    ['localhost:4001', 'http://localhost:4001'],
  ])('%s → %s', (input, out) => expect(normalizeServerUrl(input)).toBe(out));

  it.each(['', '   ', 'ftp://1.2.3.4', '192.168.1.20:99999', 'http://', 'my pc', '.local', '192.168.1.20/v1', 'javascript:alert(1)'])('rejects %j', (input) => {
    expect(normalizeServerUrl(input)).toBeNull();
  });
});

describe('checkServer', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => { globalThis.fetch = realFetch; });

  it('accepts a KH GoPay server and reports its environment', async () => {
    globalThis.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ environment: 'demo', simulated: true }) })) as any;
    await expect(checkServer('192.168.1.20')).resolves.toEqual({ ok: true, environment: 'demo', simulated: true });
    expect((globalThis.fetch as jest.Mock).mock.calls[0][0]).toBe('http://192.168.1.20:4000/v1/config');
  });
  it('rejects something that is not a KH GoPay server', async () => {
    globalThis.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ hello: 'world' }) })) as any;
    await expect(checkServer('192.168.1.20')).resolves.toEqual({ ok: false, reason: 'not_khgopay' });
  });
  it('reports unreachable addresses and invalid input without fetching', async () => {
    globalThis.fetch = jest.fn(async () => { throw new TypeError('Network request failed'); }) as any;
    await expect(checkServer('192.168.1.20')).resolves.toEqual({ ok: false, reason: 'unreachable' });
    globalThis.fetch = jest.fn() as any;
    await expect(checkServer('not an address')).resolves.toEqual({ ok: false, reason: 'invalid' });
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });
});
