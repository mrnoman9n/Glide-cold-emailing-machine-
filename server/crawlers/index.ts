import { validateExternalHttpUrl } from '../crypto.ts';
import { Crawl4AIProvider } from './Crawl4AIProvider.ts';
import { FirecrawlProvider } from './FirecrawlProvider.ts';
import { getJinaStatus, JinaReaderProvider } from './JinaReaderProvider.ts';
import { computeContentHash, normalizeUrlForDedup } from './normalize.ts';
import { NativeExtractorProvider } from './NativeExtractorProvider.ts';
import type {
  ConcreteCrawlerProviderId,
  CrawlAttemptError,
  CrawlOptions,
  CrawlResult,
  CrawlerProvider,
  CrawlerProviderMode,
  CrawlerTestResult,
} from './types.ts';

const crawl4ai = new Crawl4AIProvider();
const jina = new JinaReaderProvider();
const nativeExtractor = new NativeExtractorProvider();
const firecrawl = new FirecrawlProvider();

export { Crawl4AIProvider, FirecrawlProvider, JinaReaderProvider, NativeExtractorProvider };

const PROVIDERS: Record<ConcreteCrawlerProviderId, CrawlerProvider> = {
  crawl4ai,
  jina,
  native: nativeExtractor,
  firecrawl,
};

export function getCrawlerProviderMode(): CrawlerProviderMode {
  const raw = (process.env.CRAWLER_PROVIDER || 'auto').trim().toLowerCase();
  if (raw === 'crawl4ai' || raw === 'jina' || raw === 'native' || raw === 'firecrawl' || raw === 'auto') {
    return raw;
  }
  return 'auto';
}

export function buildProviderChain(
  mode: CrawlerProviderMode,
  opts: Partial<CrawlOptions>
): ConcreteCrawlerProviderId[] {
  const hasFirecrawl = firecrawl.isConfigured(opts);
  const firecrawlFallbackAllowed =
    hasFirecrawl && (process.env.CRAWL_ENABLE_FIRECRAWL_FALLBACK || '').trim().toLowerCase() === 'true';

  if (mode === 'crawl4ai') {
    const chain: ConcreteCrawlerProviderId[] = ['crawl4ai', 'jina', 'native'];
    if (firecrawlFallbackAllowed) chain.push('firecrawl');
    return chain;
  }
  if (mode === 'jina') {
    return ['jina', 'native'];
  }
  if (mode === 'native') {
    return ['native'];
  }
  if (mode === 'firecrawl') {
    return ['firecrawl', ...(crawl4ai.isConfigured() ? (['crawl4ai'] as ConcreteCrawlerProviderId[]) : []), 'jina', 'native'];
  }

  // 'auto': Primary Crawl4AI (if configured) -> Jina Reader -> Native HTML Extractor -> optional Firecrawl fallback
  const chain: ConcreteCrawlerProviderId[] = [];
  if (crawl4ai.isConfigured()) chain.push('crawl4ai');
  chain.push('jina');
  chain.push('native');
  if (firecrawlFallbackAllowed) chain.push('firecrawl');
  return chain;
}

export async function crawlWebsiteWithFallback(
  rawStartUrl: string,
  opts: CrawlOptions
): Promise<CrawlResult> {
  const validated = validateExternalHttpUrl(rawStartUrl);
  const startUrl = normalizeUrlForDedup(validated.toString());
  const mode = opts.preferredProvider || getCrawlerProviderMode();
  const chain = buildProviderChain(mode, opts);

  const errors: CrawlAttemptError[] = [];
  const fallbackChain: ConcreteCrawlerProviderId[] = [];

  for (const providerId of chain) {
    const provider = PROVIDERS[providerId];
    const configured = await provider.isConfigured(opts);
    if (!configured) {
      errors.push({
        provider: providerId,
        url: startUrl,
        error: `${provider.label} is not configured; skipping.`,
      });
      continue;
    }

    fallbackChain.push(providerId);

    try {
      const result = await provider.crawlSite(startUrl, opts);
      const validPages = result.pages.filter((p) => p.markdown.trim().length >= 25);
      errors.push(...result.errors);

      if (validPages.length > 0) {
        const combinedMarkdown = validPages
          .map((p) => `### SOURCE: ${p.url}${p.title ? ` (${p.title})` : ''}\n\n${p.markdown}`)
          .join('\n\n---\n\n');

        return {
          startUrl,
          providerUsed: providerId,
          fallbackChain,
          pages: validPages,
          combinedMarkdown,
          sourceUrls: validPages.map((p) => p.url),
          contentHash: computeContentHash(combinedMarkdown),
          errors,
        };
      }

      errors.push({
        provider: providerId,
        url: startUrl,
        error: `${provider.label} returned zero usable pages.`,
      });
    } catch (err) {
      errors.push({
        provider: providerId,
        url: startUrl,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const summary = errors.map((e) => `[${e.provider}] ${e.error}`).join(' | ');
  throw new Error(`All configured web crawlers failed for ${startUrl}. ${summary.slice(0, 400)}`);
}

export async function testCrawlerConnection(
  opts: Partial<CrawlOptions> & { provider?: CrawlerProviderMode }
): Promise<CrawlerTestResult> {
  const mode = opts.provider || getCrawlerProviderMode();
  const chain = buildProviderChain(mode, opts);

  for (const pid of chain) {
    const provider = PROVIDERS[pid];
    if (!(await provider.isConfigured(opts))) continue;
    const res = await provider.testConnection(opts);
    if (res.ok) {
      return {
        ok: true,
        provider: mode,
        activeProvider: pid,
        message: res.message,
        details: res.details,
      };
    }
    // If an explicit single provider was requested, return its failure immediately
    if (opts.provider && opts.provider !== 'auto') {
      return {
        ok: false,
        provider: mode,
        activeProvider: pid,
        message: res.message,
        details: res.details,
      };
    }
  }

  return {
    ok: false,
    provider: mode,
    activeProvider: null,
    message: 'No configured crawler provider succeeded during verification.',
  };
}

export async function getCrawlerDiagnostics(firecrawlKey?: string) {
  const mode = getCrawlerProviderMode();
  const crawl4aiUrl = (process.env.CRAWL4AI_API_URL || '').trim();
  const jinaStatus = getJinaStatus();
  const activeChain = buildProviderChain(mode, { firecrawlKey });

  return {
    providerMode: mode,
    activeChain,
    maxPagesDefault: Math.max(1, Math.min(12, Number(process.env.CRAWL_MAX_PAGES || 5))),
    timeoutMsDefault: Math.max(2000, Math.min(45000, Number(process.env.CRAWL_TIMEOUT_MS || 15000))),
    providers: {
      crawl4ai: {
        configured: Boolean(crawl4aiUrl),
        mode: !crawl4aiUrl ? 'unconfigured' : /crawl4ai\.com/i.test(crawl4aiUrl) ? 'cloud' : 'self_hosted',
      },
      jina: {
        configured: true,
        ...jinaStatus,
      },
      native: {
        configured: true,
        engine: 'fetch + cheerio + readability + turndown',
      },
      firecrawl: {
        configured: Boolean((firecrawlKey || process.env.FIRECRAWL_API_KEY || '').trim()),
        fallbackEnabled: (process.env.CRAWL_ENABLE_FIRECRAWL_FALLBACK || '').trim().toLowerCase() === 'true',
      },
    },
  };
}
