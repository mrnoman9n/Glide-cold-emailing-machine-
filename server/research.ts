import { runResearchAnalysis } from './ai.ts';
import { decryptSecret, validateExternalHttpUrl } from './crypto.ts';
import { db } from './db.ts';
import { sendDiscordNotification } from './discord.ts';
import type { LeadResearch } from './types.ts';
import { broadcastToOrg } from './ws.ts';

export async function getFirecrawlApiKey(organizationId: string): Promise<string> {
  const settings = await db.getSettings(organizationId);
  const fromDb = decryptSecret(settings.firecrawl_key_enc);
  if (fromDb) return fromDb;
  return process.env.FIRECRAWL_API_KEY?.trim() || '';
}

async function firecrawlMap(apiKey: string, url: string): Promise<string[]> {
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
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Firecrawl map failed (${res.status}): ${text.slice(0, 200)}`);
  }
  const data = (await res.json()) as { success?: boolean; links?: string[] };
  return Array.isArray(data.links) ? data.links : [url];
}

async function firecrawlScrape(apiKey: string, url: string): Promise<{ url: string; markdown: string }> {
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
    markdown: (json.data?.markdown || '').trim(),
  };
}

function selectRelevantUrls(baseUrl: string, discovered: string[]): string[] {
  const priorityKeywords = ['service', 'about', 'contact', 'repair', 'install', 'hvac', 'plumb', 'roof', 'electr', 'emergency', 'book', 'schedule'];
  const unique = Array.from(new Set([baseUrl, ...discovered])).filter((u) => {
    try {
      validateExternalHttpUrl(u);
      return !/\.(pdf|jpg|jpeg|png|gif|svg|webp|mp4|zip)$/i.test(u);
    } catch {
      return false;
    }
  });

  const scored = unique.map((u) => {
    const lower = u.toLowerCase();
    let score = u === baseUrl ? 100 : 0;
    for (const kw of priorityKeywords) {
      if (lower.includes(kw)) score += 10;
    }
    return { url: u, score };
  });

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .map((s) => s.url);
}

export async function testFirecrawlConnection(apiKey: string): Promise<{ ok: boolean; message: string }> {
  if (!apiKey.trim()) {
    return { ok: false, message: 'Firecrawl API key is missing.' };
  }
  const res = await fetch('https://api.firecrawl.dev/v1/scrape', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey.trim()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      url: 'https://example.com',
      formats: ['markdown'],
    }),
  });
  if (!res.ok) {
    const txt = await res.text();
    return { ok: false, message: `Firecrawl returned ${res.status}: ${txt.slice(0, 160)}` };
  }
  return { ok: true, message: 'Firecrawl API key verified and scraping is operational.' };
}

export async function researchLeadWebsite(organizationId: string, leadId: string): Promise<LeadResearch> {
  const lead = await db.getLead(organizationId, leadId);
  if (!lead) throw new Error('Lead not found.');
  if (!lead.website) {
    await db.updateLead(organizationId, leadId, { research_status: 'skipped' });
    throw new Error('Lead has no website URL to crawl.');
  }

  const parsedUrl = validateExternalHttpUrl(lead.website);
  const targetUrl = parsedUrl.toString();

  await db.updateLead(organizationId, leadId, { research_status: 'researching' });
  broadcastToOrg(organizationId, 'lead:updated', { leadId, research_status: 'researching' });

  try {
    const firecrawlKey = await getFirecrawlApiKey(organizationId);
    if (!firecrawlKey) {
      throw new Error('Firecrawl API key is not configured. Add FIRECRAWL_API_KEY in environment secrets or Settings.');
    }

    let discoveredLinks: string[] = [targetUrl];
    try {
      discoveredLinks = await firecrawlMap(firecrawlKey, targetUrl);
    } catch {
      discoveredLinks = [targetUrl];
    }

    const pagesToCrawl = selectRelevantUrls(targetUrl, discoveredLinks);
    const scrapedPages: Array<{ url: string; markdown: string }> = [];

    for (const pageUrl of pagesToCrawl) {
      try {
        const page = await firecrawlScrape(firecrawlKey, pageUrl);
        if (page.markdown) scrapedPages.push(page);
      } catch {
        // Continue with other pages if a single subpage fails
      }
    }

    if (scrapedPages.length === 0) {
      throw new Error(`Firecrawl could not extract readable content from ${targetUrl}.`);
    }

    const combinedMarkdown = scrapedPages
      .map((p) => `### SOURCE: ${p.url}\n\n${p.markdown}`)
      .join('\n\n---\n\n');

    const analysis = await runResearchAnalysis(
      organizationId,
      lead,
      scrapedPages.map((p) => p.url),
      combinedMarkdown
    );

    const saved = await db.upsertLeadResearch(organizationId, leadId, analysis);
    await db.updateLead(organizationId, leadId, { research_status: 'completed' });

    const log = await db.logActivity({
      organization_id: organizationId,
      actor_id: null,
      entity_type: 'lead',
      entity_id: leadId,
      action: 'research_completed',
      summary: `Researched ${lead.company_name || lead.email} (${saved.source_urls.length} pages, confidence ${saved.confidence_score}%)`,
      level: 'info',
    });

    broadcastToOrg(organizationId, 'lead:researched', { leadId, research: saved });
    broadcastToOrg(organizationId, 'activity:logged', log);

    return saved;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await db.updateLead(organizationId, leadId, { research_status: 'failed' });
    const log = await db.logActivity({
      organization_id: organizationId,
      actor_id: null,
      entity_type: 'lead',
      entity_id: leadId,
      action: 'research_failed',
      summary: `Research failed for ${lead.company_name || lead.email}: ${msg}`,
      level: 'error',
    });
    broadcastToOrg(organizationId, 'lead:updated', { leadId, research_status: 'failed' });
    broadcastToOrg(organizationId, 'activity:logged', log);
    await sendDiscordNotification(organizationId, {
      type: 'system_error',
      title: 'Lead Research Error',
      message: `Failed researching ${lead.company_name || lead.email}: ${msg}`,
    }).catch(() => {});
    throw err;
  }
}
