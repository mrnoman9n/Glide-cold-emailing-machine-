import { validateExternalHttpUrl } from '../crypto.ts';
import {
  computeContentHash,
  extractLinksFromMarkdown,
  isCrawlableInternalUrl,
  normalizeMarkdown,
  normalizeUrlForDedup,
  scoreAndSelectRelevantUrls,
} from './normalize.ts';
import type { CrawlAttemptError, CrawledPage, CrawlOptions, CrawlerProvider } from './types.ts';

function getCrawl4AIConfig(): { apiUrl: string; token: string; mode: 'cloud' | 'self_hosted' | 'unconfigured' } {
  const apiUrl = (process.env.CRAWL4AI_API_URL || '').trim().replace(/\/+$/, '');
  const token = (process.env.CRAWL4AI_API_TOKEN || process.env.CRAWL4AI_API_KEY || '').trim();
  if (!apiUrl) {
    return { apiUrl: '', token, mode: 'unconfigured' };
  }
  const isCloud = /crawl4ai\.com/i.test(apiUrl);
  return { apiUrl, token, mode: isCloud ? 'cloud' : 'self_hosted' };
}

function buildAuthHeaders(token: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
    headers['X-API-Key'] = token;
  }
  return headers;
}

function extractMarkdownFromCrawl4AIResult(item: Record<string, unknown>): string {
  const md = item.markdown;
  if (typeof md === 'string' && md.trim()) return md;
  if (md && typeof md === 'object') {
    const obj = md as Record<string, unknown>;
    const candidate = obj.fit_markdown || obj.raw_markdown || obj.markdown_with_citations;
    if (typeof candidate === 'string' && candidate.trim()) return candidate;
  }
  const mdV2 = item.markdown_v2;
  if (mdV2 && typeof mdV2 === 'object') {
    const obj = mdV2 as Record<string, unknown>;
    const candidate = obj.fit_markdown || obj.raw_markdown;
    if (typeof candidate === 'string' && candidate.trim()) return candidate;
  }
  if (typeof item.fit_markdown === 'string' && item.fit_markdown.trim()) return item.fit_markdown;
  if (typeof item.extracted_content === 'string' && item.extracted_content.trim()) return item.extracted_content;
  return '';
}

function extractInternalLinksFromCrawl4AIResult(baseUrl: string, item: Record<string, unknown>): string[] {
  const out = new Set<string>();
  const baseHost = new URL(baseUrl).hostname;
  const linksObj = item.links as { internal?: Array<string | { href?: string }> } | undefined;
  const internal = Array.isArray(linksObj?.internal) ? linksObj!.internal : [];
  for (const entry of internal) {
    const raw = typeof entry === 'string' ? entry : entry?.href || '';
    if (!raw) continue;
    try {
      const abs = new URL(raw, baseUrl).toString();
      if (isCrawlableInternalUrl(abs, baseHost)) {
        out.add(normalizeUrlForDedup(abs));
      }
    } catch {
      // ignore invalid link
    }
  }
  return Array.from(out);
}

async function callCrawl4AIWithRetry(
  endpoint: string,
  body: Record<string, unknown>,
  token: string,
  timeoutMs: number,
  maxRetries: number
): Promise<Record<string, unknown>> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: buildAuthHeaders(token),
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        const text = await res.text();
        const err = new Error(`Crawl4AI HTTP ${res.status}: ${text.slice(0, 220)}`);
        if ((res.status === 429 || res.status >= 500) && attempt < maxRetries) {
          lastError = err;
          await new Promise((r) => setTimeout(r, 600 * Math.pow(2, attempt)));
          continue;
        }
        throw err;
      }
      return (await res.json()) as Record<string, unknown>;
    } catch (err) {
      lastError = err;
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 600 * Math.pow(2, attempt)));
        continue;
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError || 'Crawl4AI request failed.'));
}

export class Crawl4AIProvider implements CrawlerProvider {
  readonly id = 'crawl4ai' as const;
  readonly label = 'Crawl4AI (Cloud / Self-Hosted)';

  isConfigured(): boolean {
    return getCrawl4AIConfig().mode !== 'unconfigured';
  }

  async scrapePage(url: string, opts: CrawlOptions): Promise<CrawledPage> {
    const cfg = getCrawl4AIConfig();
    if (!cfg.apiUrl) {
      throw new Error('CRAWL4AI_API_URL is not configured.');
    }
    const cleanUrl = normalizeUrlForDedup(validateExternalHttpUrl(url).toString());
    const timeoutMs = opts.timeoutMs ?? Number(process.env.CRAWL_TIMEOUT_MS || 15000);
    const maxRetries = opts.maxRetries ?? 2;

    const payload = {
      urls: [cleanUrl],
      browser_config: {
        type: 'BrowserConfig',
        params: {
          headless: true,
        },
      },
      crawler_config: {
        type: 'CrawlerRunConfig',
        params: {
          cache_mode: 'bypass',
          word_count_threshold: 10,
          excluded_tags: ['nav', 'footer', 'aside'],
          remove_overlay_elements: true,
          wait_until: opts.jsRender ? 'networkidle' : 'domcontentloaded',
        },
      },
    };

    const json = await callCrawl4AIWithRetry(`${cfg.apiUrl}/crawl`, payload, cfg.token, timeoutMs, maxRetries);
    const results = Array.isArray(json.results)
      ? (json.results as Array<Record<string, unknown>>)
      : [json];

    const first = results[0] || {};
    if (first.success === false && first.error_message) {
      throw new Error(`Crawl4AI scrape failed: ${String(first.error_message)}`);
    }

    const rawMarkdown = extractMarkdownFromCrawl4AIResult(first);
    const markdown = normalizeMarkdown(rawMarkdown);
    if (!markdown) {
      throw new Error(`Crawl4AI extracted empty content from ${cleanUrl}.`);
    }

    const metadata = (first.metadata || {}) as Record<string, unknown>;
    const title = String(metadata.title || first.title || '').trim();
    const links = Array.from(
      new Set([
        ...extractInternalLinksFromCrawl4AIResult(cleanUrl, first),
        ...extractLinksFromMarkdown(cleanUrl, markdown),
      ])
    );

    return {
      url: String(first.url || cleanUrl),
      canonicalUrl: cleanUrl,
      title,
      markdown,
      links,
      provider: 'crawl4ai',
      contentHash: computeContentHash(markdown),
      jsRendered: true,
    };
  }

  async crawlSite(
    startUrl: string,
    opts: CrawlOptions
  ): Promise<{ pages: CrawledPage[]; errors: CrawlAttemptError[] }> {
    const maxPages = Math.max(1, Math.min(12, opts.maxPages ?? Number(process.env.CRAWL_MAX_PAGES || 5)));
    const errors: CrawlAttemptError[] = [];
    const pages: CrawledPage[] = [];

    const homePage = await this.scrapePage(startUrl, opts);
    pages.push(homePage);

    if (maxPages > 1 && homePage.links.length > 0) {
      const targets = scoreAndSelectRelevantUrls(startUrl, homePage.links, maxPages).filter(
        (u) => u !== homePage.canonicalUrl
      );

      for (const targetUrl of targets) {
        if (pages.length >= maxPages) break;
        try {
          const sub = await this.scrapePage(targetUrl, opts);
          if (sub.markdown && !pages.some((p) => p.contentHash === sub.contentHash)) {
            pages.push(sub);
          }
        } catch (err) {
          errors.push({
            provider: 'crawl4ai',
            url: targetUrl,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
    }

    return { pages, errors };
  }

  async testConnection(
    opts?: Partial<CrawlOptions>
  ): Promise<{ ok: boolean; message: string; details?: Record<string, unknown> }> {
    const cfg = getCrawl4AIConfig();
    if (!cfg.apiUrl) {
      return {
        ok: false,
        message: 'Crawl4AI is not configured (set CRAWL4AI_API_URL and optional CRAWL4AI_API_TOKEN).',
        details: { configured: false, mode: cfg.mode },
      };
    }

    try {
      const page = await this.scrapePage('https://example.com', {
        organizationId: opts?.organizationId || 'healthcheck',
        timeoutMs: opts?.timeoutMs ?? 12000,
        maxRetries: 1,
      });
      return {
        ok: true,
        message: `Crawl4AI (${cfg.mode}) connected and extracted ${page.markdown.length} chars from example.com.`,
        details: { mode: cfg.mode, apiUrl: cfg.apiUrl },
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Crawl4AI connection test failed.',
        details: { mode: cfg.mode, apiUrl: cfg.apiUrl },
      };
    }
  }
}
