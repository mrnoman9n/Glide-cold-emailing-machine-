import { validateExternalHttpUrl } from '../crypto.ts';
import {
  computeContentHash,
  extractLinksFromMarkdown,
  normalizeMarkdown,
  normalizeUrlForDedup,
  scoreAndSelectRelevantUrls,
} from './normalize.ts';
import type { CrawlAttemptError, CrawledPage, CrawlOptions, CrawlerProvider } from './types.ts';

// Conservative in-memory sliding window limiter for Jina Reader
const jinaCallTimestamps: number[] = [];

function checkAndRecordJinaRateLimit(hasApiKey: boolean): void {
  const now = Date.now();
  const windowMs = 60_000;
  const maxPerMinute = hasApiKey ? 60 : 15;
  while (jinaCallTimestamps.length > 0 && jinaCallTimestamps[0] <= now - windowMs) {
    jinaCallTimestamps.shift();
  }
  if (jinaCallTimestamps.length >= maxPerMinute) {
    throw new Error(`Jina Reader local rate limit reached (${maxPerMinute}/min). Triggering fallback crawler.`);
  }
  jinaCallTimestamps.push(now);
}

export function getJinaStatus(): { hasApiKey: boolean; callsInLastMinute: number; maxCallsPerMinute: number } {
  const now = Date.now();
  const hasApiKey = Boolean(process.env.JINA_API_KEY?.trim());
  while (jinaCallTimestamps.length > 0 && jinaCallTimestamps[0] <= now - 60_000) {
    jinaCallTimestamps.shift();
  }
  return {
    hasApiKey,
    callsInLastMinute: jinaCallTimestamps.length,
    maxCallsPerMinute: hasApiKey ? 60 : 15,
  };
}

export class JinaReaderProvider implements CrawlerProvider {
  readonly id = 'jina' as const;
  readonly label = 'Jina Reader (Markdown Fallback)';

  isConfigured(): boolean {
    return true;
  }

  async scrapePage(url: string, opts: CrawlOptions): Promise<CrawledPage> {
    const cleanUrl = normalizeUrlForDedup(validateExternalHttpUrl(url).toString());
    const apiKey = process.env.JINA_API_KEY?.trim() || '';
    const timeoutMs = Math.max(3000, Math.min(25000, opts.timeoutMs ?? Number(process.env.CRAWL_TIMEOUT_MS || 15000)));
    const maxRetries = Math.min(1, opts.maxRetries ?? 1);

    checkAndRecordJinaRateLimit(Boolean(apiKey));

    const targetReaderUrl = `https://r.jina.ai/${cleanUrl}`;
    const headers: Record<string, string> = {
      Accept: 'text/markdown, text/plain;q=0.9',
      'X-Return-Format': 'markdown',
      'X-No-Cache': 'false',
    };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    let lastError: unknown;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const res = await fetch(targetReaderUrl, {
          method: 'GET',
          headers,
          signal: AbortSignal.timeout(timeoutMs),
        });

        if (res.status === 429) {
          throw new Error('Jina Reader rate limit (HTTP 429).');
        }
        if (!res.ok) {
          const text = await res.text();
          const err = new Error(`Jina Reader HTTP ${res.status}: ${text.slice(0, 180)}`);
          if (res.status >= 500 && attempt < maxRetries) {
            lastError = err;
            await new Promise((r) => setTimeout(r, 500));
            continue;
          }
          throw err;
        }

        const raw = await res.text();
        // Strip Jina header preamble lines while keeping title & markdown content
        let title = '';
        const titleMatch = raw.match(/^Title:\s*(.+)$/m);
        if (titleMatch) title = titleMatch[1].trim();

        const contentMarker = raw.indexOf('Markdown Content:');
        const bodySlice = contentMarker >= 0 ? raw.slice(contentMarker + 'Markdown Content:'.length) : raw;
        const markdown = normalizeMarkdown(bodySlice);

        if (!markdown || markdown.length < 40) {
          throw new Error(`Jina Reader returned insufficient content for ${cleanUrl}.`);
        }

        const links = extractLinksFromMarkdown(cleanUrl, markdown);
        return {
          url: cleanUrl,
          canonicalUrl: cleanUrl,
          title,
          markdown,
          links,
          provider: 'jina',
          contentHash: computeContentHash(markdown),
        };
      } catch (err) {
        lastError = err;
        if (attempt < maxRetries && !(err instanceof Error && /429|rate limit/i.test(err.message))) {
          await new Promise((r) => setTimeout(r, 500));
          continue;
        }
        break;
      }
    }

    throw lastError instanceof Error ? lastError : new Error(String(lastError || 'Jina Reader extraction failed.'));
  }

  async crawlSite(
    startUrl: string,
    opts: CrawlOptions
  ): Promise<{ pages: CrawledPage[]; errors: CrawlAttemptError[] }> {
    const maxPages = Math.max(1, Math.min(8, opts.maxPages ?? Number(process.env.CRAWL_MAX_PAGES || 5)));
    const errors: CrawlAttemptError[] = [];
    const pages: CrawledPage[] = [];

    const home = await this.scrapePage(startUrl, opts);
    pages.push(home);

    if (maxPages > 1 && home.links.length > 0) {
      const targets = scoreAndSelectRelevantUrls(startUrl, home.links, maxPages).filter(
        (u) => u !== home.canonicalUrl
      );
      for (const target of targets) {
        if (pages.length >= maxPages) break;
        try {
          const sub = await this.scrapePage(target, opts);
          if (sub.markdown && !pages.some((p) => p.contentHash === sub.contentHash)) {
            pages.push(sub);
          }
        } catch (err) {
          errors.push({
            provider: 'jina',
            url: target,
            error: err instanceof Error ? err.message : String(err),
          });
          if (err instanceof Error && /429|rate limit/i.test(err.message)) {
            break;
          }
        }
      }
    }

    return { pages, errors };
  }

  async testConnection(
    opts?: Partial<CrawlOptions>
  ): Promise<{ ok: boolean; message: string; details?: Record<string, unknown> }> {
    try {
      const page = await this.scrapePage('https://example.com', {
        organizationId: opts?.organizationId || 'healthcheck',
        timeoutMs: opts?.timeoutMs ?? 12000,
      });
      return {
        ok: true,
        message: `Jina Reader verified (${page.markdown.length} chars extracted from example.com).`,
        details: getJinaStatus(),
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Jina Reader test failed.',
        details: getJinaStatus(),
      };
    }
  }
}
