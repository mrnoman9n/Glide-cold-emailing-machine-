import { validateExternalHttpUrl } from '../crypto.ts';
import {
  computeContentHash,
  normalizeMarkdown,
  normalizeUrlForDedup,
  scoreAndSelectRelevantUrls,
} from './normalize.ts';
import type { CrawlAttemptError, CrawledPage, CrawlOptions, CrawlerProvider } from './types.ts';

async function firecrawlMap(apiKey: string, url: string, timeoutMs: number): Promise<string[]> {
  const res = await fetch('https://api.firecrawl.dev/v1/map', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      url,
      limit: 12,
      includeSubdomains: false,
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Firecrawl map failed (${res.status}): ${text.slice(0, 200)}`);
  }
  const data = (await res.json()) as { success?: boolean; links?: string[] };
  return Array.isArray(data.links) ? data.links : [url];
}

async function firecrawlScrape(
  apiKey: string,
  url: string,
  timeoutMs: number
): Promise<{ url: string; markdown: string }> {
  const res = await fetch('https://api.firecrawl.dev/v1/scrape', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      url,
      formats: ['markdown'],
      onlyMainContent: true,
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Firecrawl scrape failed (${res.status}): ${text.slice(0, 200)}`);
  }
  const json = (await res.json()) as {
    success?: boolean;
    data?: { markdown?: string; metadata?: { sourceURL?: string } };
  };
  return {
    url: json.data?.metadata?.sourceURL || url,
    markdown: normalizeMarkdown(json.data?.markdown || ''),
  };
}

export class FirecrawlProvider implements CrawlerProvider {
  readonly id = 'firecrawl' as const;
  readonly label = 'Firecrawl (Legacy Compatibility)';

  isConfigured(opts?: Partial<CrawlOptions>): boolean {
    return Boolean((opts?.firecrawlKey || process.env.FIRECRAWL_API_KEY || '').trim());
  }

  async scrapePage(url: string, opts: CrawlOptions): Promise<CrawledPage> {
    const apiKey = (opts.firecrawlKey || process.env.FIRECRAWL_API_KEY || '').trim();
    if (!apiKey) {
      throw new Error('Firecrawl API key is missing.');
    }
    const cleanUrl = normalizeUrlForDedup(validateExternalHttpUrl(url).toString());
    const timeoutMs = opts.timeoutMs ?? Number(process.env.CRAWL_TIMEOUT_MS || 20000);
    const scraped = await firecrawlScrape(apiKey, cleanUrl, timeoutMs);
    if (!scraped.markdown) {
      throw new Error(`Firecrawl could not extract readable content from ${cleanUrl}.`);
    }
    return {
      url: scraped.url,
      canonicalUrl: normalizeUrlForDedup(scraped.url),
      title: '',
      markdown: scraped.markdown,
      links: [],
      provider: 'firecrawl',
      contentHash: computeContentHash(scraped.markdown),
      jsRendered: true,
    };
  }

  async crawlSite(
    startUrl: string,
    opts: CrawlOptions
  ): Promise<{ pages: CrawledPage[]; errors: CrawlAttemptError[] }> {
    const apiKey = (opts.firecrawlKey || process.env.FIRECRAWL_API_KEY || '').trim();
    if (!apiKey) {
      throw new Error('Firecrawl API key is missing.');
    }
    const maxPages = Math.max(1, Math.min(10, opts.maxPages ?? Number(process.env.CRAWL_MAX_PAGES || 5)));
    const timeoutMs = opts.timeoutMs ?? Number(process.env.CRAWL_TIMEOUT_MS || 20000);
    const errors: CrawlAttemptError[] = [];

    let discoveredLinks: string[] = [startUrl];
    try {
      discoveredLinks = await firecrawlMap(apiKey, startUrl, timeoutMs);
    } catch {
      discoveredLinks = [startUrl];
    }

    const targets = scoreAndSelectRelevantUrls(startUrl, discoveredLinks, maxPages);
    const pages: CrawledPage[] = [];

    for (const target of targets) {
      try {
        const page = await this.scrapePage(target, opts);
        if (page.markdown && !pages.some((p) => p.contentHash === page.contentHash)) {
          pages.push(page);
        }
      } catch (err) {
        errors.push({
          provider: 'firecrawl',
          url: target,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    if (pages.length === 0) {
      throw new Error(`Firecrawl could not extract readable content from ${startUrl}.`);
    }

    return { pages, errors };
  }

  async testConnection(
    opts?: Partial<CrawlOptions>
  ): Promise<{ ok: boolean; message: string; details?: Record<string, unknown> }> {
    const apiKey = (opts?.firecrawlKey || process.env.FIRECRAWL_API_KEY || '').trim();
    if (!apiKey) {
      return { ok: false, message: 'Firecrawl API key is missing.' };
    }
    const res = await fetch('https://api.firecrawl.dev/v1/scrape', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        url: 'https://example.com',
        formats: ['markdown'],
      }),
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) {
      const txt = await res.text();
      return { ok: false, message: `Firecrawl returned ${res.status}: ${txt.slice(0, 160)}` };
    }
    return { ok: true, message: 'Firecrawl API key verified and scraping is operational.' };
  }
}
