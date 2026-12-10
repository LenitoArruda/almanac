import { z } from 'zod';

export const webSearchInputSchema = z.object({
  query: z.string().trim().min(1).max(500).describe('Search query text'),
  limit: z
    .number()
    .int()
    .min(1)
    .max(10)
    .default(5)
    .describe('Maximum number of results (1-10, default 5)'),
});

export type WebSearchInput = z.infer<typeof webSearchInputSchema>;

export type WebSearchResult = {
  title: string;
  url: string;
  snippet: string;
};

const SEARCH_URL = 'https://www.google.com/search';
const DEFAULT_TIMEOUT_MS = 8000;
// Honest client identification: no browser impersonation (spec 007, decision 3).
const USER_AGENT = 'almanac-agent-search/1.0';
const MAX_SNIPPET_LENGTH = 300;

const BLOCK_MARKERS = [
  '/sorry/',
  'unusual traffic',
  'consent.google.com',
  'recaptcha',
  // Google serves a JavaScript-required interstitial to clients without a browser.
  '/httpservice/retry/enablejs',
  'captcha',
];

const NO_RESULTS_MARKERS = [
  'did not match any documents',
  'não encontrou nenhum documento',
];

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&nbsp;': ' ',
};

function decodeEntities(text: string): string {
  return text.replace(
    /&(?:amp|lt|gt|quot|#39|nbsp);/g,
    (m) => ENTITIES[m] ?? m,
  );
}

function stripTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

/** Resolves a Google result link ("/url?q=...") to its target, or null if not a result. */
function resolveResultUrl(href: string): string | null {
  const decoded = decodeEntities(href);
  let target: string | null = null;
  if (decoded.startsWith('/url?')) {
    target = new URLSearchParams(decoded.slice(5)).get('q');
  } else if (/^https?:\/\//i.test(decoded)) {
    target = decoded;
  }
  if (!target) return null;
  try {
    const url = new URL(target);
    if (!/^https?:$/.test(url.protocol)) return null;
    if (/(^|\.)google\.[a-z.]+$/i.test(url.hostname)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** Extracts organic results from the Google results HTML (basic and modern layouts). */
export function parseGoogleResults(html: string): WebSearchResult[] {
  const anchors = [
    ...html.matchAll(/<a\b[^>]*?\bhref="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi),
  ];
  const results: WebSearchResult[] = [];
  const seen = new Set<string>();

  anchors.forEach((match, index) => {
    const [full, href, inner] = match;
    // A result link wraps its title (an <h3> or Google's basic-layout heading).
    if (!/<h3\b|BNeawe vvjwJb/i.test(inner)) return;
    const url = resolveResultUrl(href);
    const title = stripTags(inner);
    if (!url || !title || seen.has(url)) return;
    seen.add(url);

    const start = (match.index ?? 0) + full.length;
    const next = anchors.slice(index + 1).find((candidate) => {
      return /<h3\b|BNeawe vvjwJb/i.test(candidate[2]);
    });
    const end = next?.index ?? Math.min(html.length, start + 2000);
    const rest = stripTags(html.slice(start, end));
    const snippet = rest.replace(url, '').trim().slice(0, MAX_SNIPPET_LENGTH);
    results.push({ title, url, snippet });
  });

  return results;
}

export function isBlockedResponse(status: number, body: string): boolean {
  if (status === 429 || status === 403) return true;
  const lower = body.toLowerCase();
  return BLOCK_MARKERS.some((marker) => lower.includes(marker));
}

/** Searches Google by fetching the results page; never tries to bypass blocking. */
export async function webSearch(
  input: WebSearchInput,
  fetchImpl: typeof fetch = fetch,
  timeoutMs: number = Number(process.env.WEB_SEARCH_TIMEOUT_MS) ||
    DEFAULT_TIMEOUT_MS,
): Promise<{ query: string; results: WebSearchResult[] }> {
  const url = new URL(SEARCH_URL);
  url.searchParams.set('q', input.query);
  url.searchParams.set('num', String(input.limit));

  let response: Response;
  try {
    response = await fetchImpl(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new Error('Search request failed (network error or timeout)');
  }

  const body = await response.text();
  if (isBlockedResponse(response.status, body)) {
    throw new Error('Search blocked by Google');
  }
  if (!response.ok) {
    throw new Error(`Search service responded with ${response.status}`);
  }

  const results = parseGoogleResults(body).slice(0, input.limit);
  if (results.length > 0) return { query: input.query, results };

  const lower = body.toLowerCase();
  if (NO_RESULTS_MARKERS.some((marker) => lower.includes(marker))) {
    return { query: input.query, results: [] };
  }
  throw new Error('Search returned an unexpected page format');
}
