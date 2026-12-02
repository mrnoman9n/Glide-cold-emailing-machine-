export type CrawlerProviderMode = 'auto' | 'crawl4ai' | 'jina' | 'native' | 'firecrawl';
export type ConcreteCrawlerProviderId = 'crawl4ai' | 'jina' | 'native' | 'firecrawl';

export interface CrawledPage {
  url: string;
  canonicalUrl: string;
  title: string;
  markdown: string;
  links: string[];
  provider: ConcreteCrawlerProviderId;
  contentHash: string;
  jsRendered?: boolean;
  needsJsRenderHint?: boolean;
}

export interface CrawlOptions {
  organizationId: string;
  preferredProvider?: CrawlerProviderMode;
  maxPages?: number;
  timeoutMs?: number;
  maxRetries?: number;
  jsRender?: boolean;
  firecrawlKey?: string;
}

export interface CrawlAttemptError {
  provider: ConcreteCrawlerProviderId;
  url: string;
  error: string;
}

export interface CrawlResult {
  startUrl: string;
  providerUsed: ConcreteCrawlerProviderId;
  fallbackChain: ConcreteCrawlerProviderId[];
  pages: CrawledPage[];
  combinedMarkdown: string;
  sourceUrls: string[];
  contentHash: string;
  errors: CrawlAttemptError[];
}

export interface CrawlerTestResult {
  ok: boolean;
  provider: CrawlerProviderMode;
  activeProvider: ConcreteCrawlerProviderId | null;
  message: string;
  details?: Record<string, unknown>;
}

export interface CrawlerProvider {
  readonly id: ConcreteCrawlerProviderId;
  readonly label: string;
  isConfigured(opts?: Partial<CrawlOptions>): boolean | Promise<boolean>;
  scrapePage(url: string, opts: CrawlOptions): Promise<CrawledPage>;
  crawlSite(startUrl: string, opts: CrawlOptions): Promise<{
    pages: CrawledPage[];
    errors: CrawlAttemptError[];
  }>;
  testConnection(opts?: Partial<CrawlOptions>): Promise<{ ok: boolean; message: string; details?: Record<string, unknown> }>;
}
