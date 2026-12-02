import {
  computeContentHash,
  htmlToCleanMarkdown,
  normalizeUrlForDedup,
  safeFetchExternal,
  scoreAndSelectRelevantUrls,
} from './normalize.ts';
import type { CrawlAttemptError, CrawledPage, CrawlOptions, CrawlerProvider } from './types.ts';

export class NativeExtractorProvider implements CrawlerProvider {
  readonly id = 'native' as const;
  readonly label = 'Native HTML Extractor (Cheerio + Readability + Turndown)';

  isConfigured(): boolean {
    return true;
  }

  async scrapePage(url: string, opts: CrawlOptions): Promise<CrawledPage> {
    const cleanUrl = normalizeUrlForDedup(url);
    const timeoutMs = Math.max(3000, Math.min(30000, opts.timeoutMs ?? Number(process.env.CRAWL_TIMEOUT_MS || 15000)));
    const maxRetries = Math.min(2, opts.maxRetries ?? 1);

    let lastError: unknown;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const res = await safeFetchExternal(cleanUrl, { timeoutMs });
        if (res.status === 404) {
          throw new Error(`Page not found (HTTP 404): ${cleanUrl}`);
        }
        if (res.status >= 400) {
          const err = new Error(`Native fetch returned HTTP ${res.status} for ${cleanUrl}`);
          if ((res.status === 429 || res.status >= 500) && attempt < maxRetries) {
            lastError = err;
            await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
            continue;
          }
          throw err;
        }

        if (!/html|xml|text/i.test(res.contentType) && res.contentType) {
          throw new Error(`Unsupported content-type '${res.contentType}' on ${cleanUrl}`);
        }

        const extracted = htmlToCleanMarkdown(res.text, res.finalUrl);
        if (!extracted.markdown || extracted.markdown.length < 25) {
          throw new Error(
            extracted.needsJsRenderHint
              ? `Page appears to require JavaScript rendering (${res.finalUrl}).`
              : `No readable text extracted from ${res.finalUrl}.`
          );
        }

        const finalCanonical = normalizeUrlForDedup(res.finalUrl);
        return {
          url: res.finalUrl,
          canonicalUrl: finalCanonical,
          title: extracted.title,
          markdown: extracted.markdown,
          links: extracted.links,
          provider: 'native',
          contentHash: computeContentHash(extracted.markdown),
          jsRendered: false,
          needsJsRenderHint: extracted.needsJsRenderHint,
        };
      } catch (err) {
        lastError = err;
        if (attempt < maxRetries && !(err instanceof Error && /404|private|loopback|not permitted/i.test(err.message))) {
          await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
          continue;
        }
        break;
      }
    }

    throw lastError instanceof Error ? lastError : new Error(String(lastError || 'Native extraction failed.'));
  }

  async crawlSite(
    startUrl: string,
    opts: CrawlOptions
  ): Promise<{ pages: CrawledPage[]; errors: CrawlAttemptError[] }> {
    const maxPages = Math.max(1, Math.min(12, opts.maxPages ?? Number(process.env.CRAWL_MAX_PAGES || 5)));
    const errors: CrawlAttemptError[] = [];
    const pages: CrawledPage[] = [];

    const home = await this.scrapePage(startUrl, opts);
    pages.push(home);

    if (maxPages > 1 && home.links.length > 0) {
      const targets = scoreAndSelectRelevantUrls(startUrl, home.links, maxPages).filter(
        (u) => u !== home.canonicalUrl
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
            provider: 'native',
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
    try {
      const page = await this.scrapePage('https://example.com', {
        organizationId: opts?.organizationId || 'healthcheck',
        timeoutMs: opts?.timeoutMs ?? 12000,
      });
      return {
        ok: true,
        message: `Native HTML Extractor verified (${page.markdown.length} chars extracted from example.com).`,
        details: { title: page.title },
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Native HTML extraction test failed.',
      };
    }
  }
}
