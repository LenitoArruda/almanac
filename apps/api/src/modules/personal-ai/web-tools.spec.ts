import { describe, expect, it, vi } from 'vitest';
import {
  htmlToText,
  isPrivateAddress,
  WebTools,
  WebToolError,
} from './web-tools.js';

const html = (body: string, type = 'text/html') =>
  new Response(body, { status: 200, headers: { 'content-type': type } });

const make = (
  fetchImpl: typeof fetch,
  resolve = (host: string) =>
    Promise.resolve([host === 'internal.test' ? '10.0.0.5' : '93.184.216.34']),
) => new WebTools({ maxBytes: 200, timeoutMs: 1000 }, fetchImpl, resolve);

describe('isPrivateAddress', () => {
  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '172.16.0.1',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '::1',
    'fe80::1',
    'fd00::1',
    '::ffff:127.0.0.1',
  ])('%s is not public', (address) =>
    expect(isPrivateAddress(address)).toBe(true),
  );
  it.each(['93.184.216.34', '8.8.8.8', '2606:4700:4700::1111'])(
    '%s is public',
    (address) => expect(isPrivateAddress(address)).toBe(false),
  );
});

describe('htmlToText', () => {
  it('drops scripts and tags and decodes entities', () => {
    expect(
      htmlToText(
        '<html><script>evil()</script><p>Fish &amp; chips</p><p>Two</p></html>',
      ),
    ).toBe('Fish & chips\n Two');
  });
});

describe('WebTools.fetchPage', () => {
  it('reads a public page as text', async () => {
    const tools = make(vi.fn().mockResolvedValue(html('<p>Hello</p>')));
    expect(await tools.fetchPage('https://example.com/a')).toMatchObject({
      url: 'https://example.com/a',
      text: 'Hello',
    });
  });

  it.each([
    'http://127.0.0.1/admin',
    'http://[::1]/',
    'http://169.254.169.254/latest/meta-data',
    'http://internal.test/',
    'ftp://example.com/file',
    'file:///etc/passwd',
    'https://user:pass@example.com/',
    'not a url',
  ])('refuses %s without calling the network', async (url) => {
    const fetchImpl = vi.fn();
    await expect(make(fetchImpl).fetchPage(url)).rejects.toBeInstanceOf(
      WebToolError,
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('re-checks every redirect (a public page cannot bounce to a private one)', async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: { location: 'http://169.254.169.254/' },
      }),
    );
    await expect(
      make(fetchImpl).fetchPage('https://example.com/'),
    ).rejects.toThrow('not a public website');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('follows a bounded number of redirects', async () => {
    const fetchImpl = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(null, {
          status: 302,
          headers: { location: 'https://example.com/next' },
        }),
      ),
    );
    await expect(
      make(fetchImpl).fetchPage('https://example.com/'),
    ).rejects.toThrow('Too many redirects');
  });

  it('refuses non-text content and caps the size', async () => {
    await expect(
      make(
        vi.fn().mockResolvedValue(html('x', 'application/octet-stream')),
      ).fetchPage('https://example.com/'),
    ).rejects.toThrow('not text');
    const page = await make(
      vi.fn().mockResolvedValue(html('a'.repeat(5000), 'text/plain')),
    ).fetchPage('https://example.com/');
    expect(page.truncated).toBe(true);
    expect(page.text.length).toBeLessThan(5000);
  });

  it('turns a network failure into a generic error', async () => {
    await expect(
      make(
        vi.fn().mockRejectedValue(new Error('ECONNREFUSED 10.0.0.1')),
      ).fetchPage('https://example.com/'),
    ).rejects.toThrow('The page could not be reached.');
  });
});

describe('WebTools.search', () => {
  const results = `
    <a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fone&amp;rut=x">First &amp; best</a>
    <a class="result__snippet" href="x">About the first</a>
    <a class="result__a" href="//duckduckgo.com/l/?uddg=javascript%3Aalert(1)">Bad</a>
    <a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.org%2Ftwo">Second</a>`;

  it('parses results and keeps only http(s) addresses', async () => {
    const tools = new WebTools(
      { maxBytes: 10_000, timeoutMs: 1000 },
      vi.fn().mockResolvedValue(html(results)),
    );
    const found = await tools.search('anything');
    expect(found.map((r) => r.url)).toEqual([
      'https://example.com/one',
      'https://example.org/two',
    ]);
    expect(found[0]).toMatchObject({
      title: 'First & best',
      snippet: 'About the first',
    });
  });

  it('says it is unavailable when the search fails (CA13)', async () => {
    await expect(
      make(vi.fn().mockRejectedValue(new Error('x'))).search('q'),
    ).rejects.toThrow('not available');
  });
});
