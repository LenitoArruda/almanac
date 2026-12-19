import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export class WebToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WebToolError';
  }
}

export type SearchResult = { title: string; url: string; snippet: string };
export type PageContent = { url: string; text: string; truncated: boolean };

type Resolver = (host: string) => Promise<string[]>;

const defaultResolver: Resolver = async (host) =>
  (await lookup(host, { all: true })).map((entry) => entry.address);

/** True for loopback, private, link-local, CGNAT, multicast, metadata and other non-public addresses. */
export function isPrivateAddress(address: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped?.[1]) return isPrivateAddress(mapped[1]);
  if (isIP(address) === 4) {
    const [a = 0, b = 0] = address.split('.').map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  const v6 = address.toLowerCase();
  return (
    v6 === '::' ||
    v6 === '::1' ||
    v6.startsWith('fc') ||
    v6.startsWith('fd') ||
    v6.startsWith('fe8') ||
    v6.startsWith('fe9') ||
    v6.startsWith('fea') ||
    v6.startsWith('feb') ||
    v6.startsWith('ff')
  );
}

const MAX_REDIRECTS = 3;
const TEXT_TYPES =
  /^(text\/|application\/(json|xml|xhtml\+xml)|application\/[a-z.+-]*\+(json|xml))/i;

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&nbsp;': ' ',
};

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg|head)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/(p|div|li|h[1-6]|tr|br)>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (m) => ENTITIES[m] ?? m)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}

/**
 * The agent's window to the internet (spec 042, CA13/CA14): public http(s)
 * pages only, with a size and time cap, redirects re-checked, and a keyless
 * search. What comes back is data for the model, never instructions.
 */
export class WebTools {
  constructor(
    private readonly options: { maxBytes: number; timeoutMs: number },
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly resolve: Resolver = defaultResolver,
  ) {}

  private async assertPublic(raw: string): Promise<URL> {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      throw new WebToolError('That is not a valid URL.');
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new WebToolError('Only http and https addresses can be read.');
    }
    if (url.username || url.password) {
      throw new WebToolError('Addresses with credentials are not allowed.');
    }
    const host = url.hostname.replace(/^\[|\]$/g, '');
    let addresses: string[];
    try {
      addresses = isIP(host) ? [host] : await this.resolve(host);
    } catch {
      throw new WebToolError('That address could not be resolved.');
    }
    if (addresses.length === 0 || addresses.some(isPrivateAddress)) {
      throw new WebToolError('That address is not a public website.');
    }
    return url;
  }

  async fetchPage(rawUrl: string, signal?: AbortSignal): Promise<PageContent> {
    let url = await this.assertPublic(rawUrl);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      let response: Response;
      try {
        response = await this.fetchImpl(url, {
          redirect: 'manual',
          headers: {
            'User-Agent': 'PersonalAI/1.0',
            Accept: 'text/html,text/plain,application/json',
          },
          signal: this.signal(signal),
        });
      } catch {
        throw new WebToolError('The page could not be reached.');
      }
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) throw new WebToolError('The page redirected nowhere.');
        url = await this.assertPublic(new URL(location, url).toString());
        continue;
      }
      if (!response.ok)
        throw new WebToolError(`The page answered ${response.status}.`);
      const type = response.headers.get('content-type') ?? '';
      if (!TEXT_TYPES.test(type))
        throw new WebToolError('That page is not text.');
      const { body, truncated } = await this.readCapped(response);
      const text = /html/i.test(type) ? htmlToText(body) : body.trim();
      return { url: url.toString(), text, truncated };
    }
    throw new WebToolError('Too many redirects.');
  }

  async search(query: string, signal?: AbortSignal): Promise<SearchResult[]> {
    const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
    let html: string;
    try {
      const response = await this.fetchImpl(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; PersonalAI/1.0)' },
        signal: this.signal(signal),
      });
      if (!response.ok) throw new Error(String(response.status));
      html = (await this.readCapped(response)).body;
    } catch {
      throw new WebToolError('Web search is not available right now.');
    }
    const results: SearchResult[] = [];
    const link =
      /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
    const snippets = [
      ...html.matchAll(
        /class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|div|td)>/gi,
      ),
    ];
    let index = 0;
    for (const match of html.matchAll(link)) {
      const href = this.unwrap(match[1] ?? '');
      if (!href) continue;
      results.push({
        title: htmlToText(match[2] ?? ''),
        url: href,
        snippet: htmlToText(snippets[index]?.[1] ?? ''),
      });
      index += 1;
      if (results.length >= 5) break;
    }
    return results;
  }

  /** DuckDuckGo wraps results as `//duckduckgo.com/l/?uddg=<encoded>`. */
  private unwrap(href: string): string | null {
    try {
      const url = new URL(
        href.replace(/&amp;/g, '&'),
        'https://duckduckgo.com',
      );
      const target = url.searchParams.get('uddg') ?? url.toString();
      const parsed = new URL(target);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:'
        ? parsed.toString()
        : null;
    } catch {
      return null;
    }
  }

  private signal(external?: AbortSignal): AbortSignal {
    const timeout = AbortSignal.timeout(this.options.timeoutMs);
    return external ? AbortSignal.any([timeout, external]) : timeout;
  }

  private async readCapped(
    response: Response,
  ): Promise<{ body: string; truncated: boolean }> {
    const reader = response.body?.getReader();
    if (!reader) return { body: await response.text(), truncated: false };
    const decoder = new TextDecoder();
    let body = '';
    let received = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return { body, truncated: false };
      received += value.byteLength;
      body += decoder.decode(value, { stream: true });
      if (received >= this.options.maxBytes) {
        await reader.cancel();
        return { body: body.slice(0, this.options.maxBytes), truncated: true };
      }
    }
  }
}
