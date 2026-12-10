import { describe, expect, it, vi } from 'vitest';
import {
  parseGoogleResults,
  webSearch,
  webSearchInputSchema,
} from './web-search.tool.js';

const basicHtml = `
<html><body><div id="main">
<div><a href="/url?q=https://example.com/a&amp;sa=U&amp;ved=1"><h3 class="BNeawe vvjwJb AP7Wnd">Example A &amp; co</h3></a>
<div class="BNeawe s3v9rd">example.com › a</div><div class="BNeawe s3v9rd">First snippet text here.</div></div>
<div><a href="/url?q=https://example.org/b&amp;sa=U"><h3 class="BNeawe vvjwJb AP7Wnd">Example B</h3></a>
<div>Second snippet.</div></div>
<a href="/url?q=https://accounts.google.com/x"><h3 class="BNeawe vvjwJb">Google own</h3></a>
</div></body></html>`;

const ok = (body: string, status = 200) =>
  vi.fn().mockResolvedValue(new Response(body, { status }));

describe('parseGoogleResults', () => {
  it('extracts title, resolved url and snippet, skipping Google links', () => {
    const results = parseGoogleResults(basicHtml);
    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({
      title: 'Example A & co',
      url: 'https://example.com/a',
    });
    expect(results[0]?.snippet).toContain('First snippet text here.');
    expect(results[1]?.url).toBe('https://example.org/b');
  });

  it('supports direct links wrapping an h3', () => {
    const html =
      '<a href="https://site.dev/p"><h3>Direct</h3></a><div>About it</div>';
    expect(parseGoogleResults(html)).toEqual([
      { title: 'Direct', url: 'https://site.dev/p', snippet: 'About it' },
    ]);
  });
});

describe('webSearch', () => {
  it('encodes the query as a query param and respects the limit', async () => {
    const fetchImpl = ok(basicHtml);
    const out = await webSearch(
      webSearchInputSchema.parse({ query: 'a b&c=d', limit: 1 }),
      fetchImpl as never,
    );
    const url = fetchImpl.mock.calls[0]?.[0] as URL;
    expect(url.origin + url.pathname).toBe('https://www.google.com/search');
    expect(url.searchParams.get('q')).toBe('a b&c=d');
    expect(url.searchParams.get('num')).toBe('1');
    expect(out.results).toHaveLength(1);
    const init = fetchImpl.mock.calls[0]?.[1] as RequestInit;
    expect(JSON.stringify(init.headers)).not.toMatch(/cookie/i);
  });

  it('validates input before calling Google', () => {
    expect(webSearchInputSchema.safeParse({ query: ' ' }).success).toBe(false);
    expect(
      webSearchInputSchema.safeParse({ query: 'x', limit: 11 }).success,
    ).toBe(false);
    expect(webSearchInputSchema.parse({ query: 'x' }).limit).toBe(5);
  });

  it('reports blocking for 429, 403, CAPTCHA and consent pages', async () => {
    for (const fetchImpl of [
      ok('', 429),
      ok('', 403),
      ok('<html>Our systems have detected unusual traffic</html>'),
      ok('<a href="https://www.google.com/sorry/index">x</a>'),
      ok(
        '<noscript><meta content="0;url=/httpservice/retry/enablejs?sei=x"></noscript>',
      ),
    ]) {
      await expect(
        webSearch({ query: 'x', limit: 5 }, fetchImpl as never),
      ).rejects.toThrow('Search blocked by Google');
    }
  });

  it('fails clearly on network errors, 5xx and unexpected formats', async () => {
    await expect(
      webSearch(
        { query: 'x', limit: 5 },
        vi.fn().mockRejectedValue(new Error('x')) as never,
      ),
    ).rejects.toThrow('network error or timeout');
    await expect(
      webSearch({ query: 'x', limit: 5 }, ok('oops', 503) as never),
    ).rejects.toThrow('503');
    await expect(
      webSearch(
        { query: 'x', limit: 5 },
        ok('<html><body>hello</body></html>') as never,
      ),
    ).rejects.toThrow('unexpected page format');
  });

  it('returns an empty list for a recognised no-results page', async () => {
    const out = await webSearch(
      { query: 'zzzz', limit: 5 },
      ok(
        '<html>Your search - zzzz - did not match any documents.</html>',
      ) as never,
    );
    expect(out.results).toEqual([]);
  });
});
