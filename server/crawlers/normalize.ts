import crypto from 'node:crypto';
import * as cheerio from 'cheerio';
import { Readability } from '@mozilla/readability';
import { JSDOM } from 'jsdom';
import TurndownService from 'turndown';
import { validateExternalHttpUrl } from '../crypto.ts';

const SKIP_EXTENSION_RE = /\.(pdf|jpg|jpeg|png|gif|svg|webp|ico|mp4|mp3|avi|mov|zip|gz|tar|css|js|json|xml|woff|woff2|ttf|eot)(\?|$)/i;

const PRIORITY_KEYWORDS = [
  'service',
  'services',
  'about',
  'about-us',
  'contact',
  'pricing',
  'book',
  'schedule',
  'appointment',
  'repair',
  'install',
  'maintenance',
  'emergency',
  'hvac',
  'plumb',
  'roof',
  'electr',
  'quote',
  'estimate',
  'areas',
  'locations',
];

const turndown = new TurndownService({
  headingStyle: 'atx',
  bulletListMarker: '-',
  codeBlockStyle: 'fenced',
});

turndown.remove(['script', 'style', 'noscript', 'iframe']);
turndown.remove((node) => node.nodeName.toLowerCase() === 'svg');

export function computeContentHash(text: string): string {
  return crypto.createHash('sha256').update(text || '', 'utf8').digest('hex');
}

export function normalizeMarkdown(raw: string): string {
  return (raw || '')
    .replace(/\r\n/g, '\n')
    .replace(/data:image\/[^)\s]+/gi, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function normalizeUrlForDedup(rawUrl: string): string {
  const parsed = validateExternalHttpUrl(rawUrl);
  parsed.hash = '';
  const trackingParams = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'fbclid', 'gclid', 'mc_cid', 'mc_eid'];
  for (const key of trackingParams) {
    parsed.searchParams.delete(key);
  }
  let normalized = parsed.toString();
  if (parsed.pathname !== '/' && normalized.endsWith('/')) {
    normalized = normalized.slice(0, -1);
  }
  return normalized;
}

function getRegistrableDomain(hostname: string): string {
  const clean = hostname.toLowerCase().replace(/^www\./, '');
  const parts = clean.split('.');
  if (parts.length <= 2) return clean;
  return parts.slice(-2).join('.');
}

export function isCrawlableInternalUrl(candidateUrl: string, baseHostname: string): boolean {
  try {
    const parsed = validateExternalHttpUrl(candidateUrl);
    if (SKIP_EXTENSION_RE.test(parsed.pathname + parsed.search)) {
      return false;
    }
    const candDomain = getRegistrableDomain(parsed.hostname);
    const rootDomain = getRegistrableDomain(baseHostname);
    return candDomain === rootDomain;
  } catch {
    return false;
  }
}

export function scoreAndSelectRelevantUrls(
  baseUrl: string,
  discovered: string[],
  maxPages = 5
): string[] {
  const parsedBase = validateExternalHttpUrl(baseUrl);
  const canonicalBase = normalizeUrlForDedup(parsedBase.toString());
  const seen = new Set<string>();
  const candidates: Array<{ url: string; score: number }> = [];

  const pushCandidate = (raw: string, isBase = false) => {
    try {
      if (!isBase && !isCrawlableInternalUrl(raw, parsedBase.hostname)) return;
      const canonical = normalizeUrlForDedup(raw);
      if (seen.has(canonical)) return;
      seen.add(canonical);

      const u = new URL(canonical);
      const lower = (u.pathname + u.search).toLowerCase();
      let score = isBase || canonical === canonicalBase ? 1000 : 0;

      for (const kw of PRIORITY_KEYWORDS) {
        if (lower.includes(kw)) score += 15;
      }
      // Prefer clean top-level pages over deep blog archives
      const depth = u.pathname.split('/').filter(Boolean).length;
      if (depth === 1) score += 8;
      if (depth > 3) score -= 10;
      if (/\/(blog|news|tag|category|author|privacy|terms|cookie|cart|checkout|wp-json|feed)/i.test(lower)) {
        score -= 25;
      }
      candidates.push({ url: canonical, score });
    } catch {
      // Ignore invalid or blocked URLs
    }
  };

  pushCandidate(canonicalBase, true);
  for (const item of discovered) {
    pushCandidate(item, false);
  }

  const limit = Math.max(1, Math.min(15, maxPages));
  return candidates
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((c) => c.url);
}

export function extractLinksFromHtml(baseUrl: string, html: string): string[] {
  const $ = cheerio.load(html);
  const baseHost = new URL(baseUrl).hostname;
  const out = new Set<string>();
  $('a[href]').each((_, el) => {
    const href = $(el).attr('href')?.trim();
    if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:') || href.startsWith('javascript:')) {
      return;
    }
    try {
      const resolved = new URL(href, baseUrl).toString();
      if (isCrawlableInternalUrl(resolved, baseHost)) {
        out.add(normalizeUrlForDedup(resolved));
      }
    } catch {
      // ignore malformed href
    }
  });
  return Array.from(out);
}

export function extractLinksFromMarkdown(baseUrl: string, markdown: string): string[] {
  const baseHost = new URL(baseUrl).hostname;
  const out = new Set<string>();
  const linkRe = /\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/gi;
  let match: RegExpExecArray | null;
  while ((match = linkRe.exec(markdown)) !== null) {
    const candidate = match[1];
    if (isCrawlableInternalUrl(candidate, baseHost)) {
      try {
        out.add(normalizeUrlForDedup(candidate));
      } catch {
        // ignore
      }
    }
  }
  return Array.from(out);
}

export function htmlToCleanMarkdown(
  html: string,
  pageUrl: string
): {
  title: string;
  markdown: string;
  links: string[];
  needsJsRenderHint: boolean;
} {
  const links = extractLinksFromHtml(pageUrl, html);
  const $ = cheerio.load(html);
  const title = ($('title').first().text() || $('h1').first().text() || '').trim();

  // Detect common empty SPA shell before stripping elements
  const rawBodyText = $('body').text().replace(/\s+/g, ' ').trim();
  const hasSpaRoot = Boolean($('#root, #app, #__next').length) && rawBodyText.length < 180;
  const needsJsRenderHint = hasSpaRoot || /enable javascript|requires javascript/i.test(rawBodyText);

  // Strip navigation, footers, scripts, popups, cookie banners, forms
  $(
    'script, style, noscript, iframe, svg, canvas, nav, footer, aside, [role="navigation"], [role="banner"], [aria-hidden="true"], .cookie, .cookies, #cookie-banner, .cookie-banner, .popup, .modal'
  ).remove();

  // Try Readability extraction for article/text-dense pages
  let readabilityMarkdown = '';
  try {
    const dom = new JSDOM(html, { url: pageUrl });
    const reader = new Readability(dom.window.document);
    const article = reader.parse();
    if (article?.content) {
      readabilityMarkdown = normalizeMarkdown(turndown.turndown(article.content));
    }
  } catch {
    // Fallback cleanly to Cheerio main container
  }

  const mainContainer = $('main, article, [role="main"]').first();
  const targetHtml =
    mainContainer.length > 0 && mainContainer.text().trim().length >= 120
      ? mainContainer.html() || ''
      : $('body').html() || '';

  const cheerioMarkdown = normalizeMarkdown(turndown.turndown(targetHtml));

  // Choose whichever extracted cleaner, richer content (small service homepages often lose nav-adjacent hero cards in Readability)
  const markdown =
    readabilityMarkdown.length >= Math.max(250, cheerioMarkdown.length * 0.65)
      ? readabilityMarkdown
      : cheerioMarkdown || readabilityMarkdown;

  return {
    title,
    markdown,
    links,
    needsJsRenderHint,
  };
}

export async function safeFetchExternal(
  rawUrl: string,
  options: {
    headers?: Record<string, string>;
    timeoutMs?: number;
    maxBytes?: number;
    maxRedirects?: number;
  } = {}
): Promise<{ finalUrl: string; status: number; contentType: string; text: string }> {
  const timeoutMs = Math.max(2000, Math.min(45000, options.timeoutMs ?? 15000));
  const maxBytes = options.maxBytes ?? 2_500_000;
  const maxRedirects = options.maxRedirects ?? 4;

  let currentUrl = validateExternalHttpUrl(rawUrl).toString();

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const res = await fetch(currentUrl, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 GLIDEBot/1.0',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,text/markdown;q=0.8,*/*;q=0.5',
        'Accept-Language': 'en-US,en;q=0.9',
        ...(options.headers || {}),
      },
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) {
        throw new Error(`HTTP ${res.status} redirect missing Location header.`);
      }
      const nextUrl = new URL(location, currentUrl).toString();
      currentUrl = validateExternalHttpUrl(nextUrl).toString();
      continue;
    }

    const contentType = res.headers.get('content-type') || '';
    const reader = res.body?.getReader();
    let text = '';
    if (reader) {
      const chunks: Uint8Array[] = [];
      let received = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          received += value.byteLength;
          if (received > maxBytes) {
            chunks.push(value.subarray(0, Math.max(0, maxBytes - (received - value.byteLength))));
            await reader.cancel().catch(() => {});
            break;
          }
          chunks.push(value);
        }
      }
      text = Buffer.concat(chunks).toString('utf8');
    } else {
      text = (await res.text()).slice(0, maxBytes);
    }

    return {
      finalUrl: currentUrl,
      status: res.status,
      contentType,
      text,
    };
  }

  throw new Error(`Too many redirects while fetching ${rawUrl}.`);
}
