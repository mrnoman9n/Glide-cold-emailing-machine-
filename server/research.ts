import { runResearchAnalysis } from './ai.ts';
import {
  crawlWebsiteWithFallback,
  FirecrawlProvider,
  getCrawlerDiagnostics,
  testCrawlerConnection,
} from './crawlers/index.ts';
import type { CrawlerProviderMode } from './crawlers/types.ts';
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

export async function testFirecrawlConnection(apiKey: string): Promise<{ ok: boolean; message: string }> {
  const provider = new FirecrawlProvider();
  const res = await provider.testConnection({ firecrawlKey: apiKey });
  return { ok: res.ok, message: res.message };
}

export { getCrawlerDiagnostics, testCrawlerConnection };

export async function researchLeadWebsite(
  organizationId: string,
  leadId: string,
  options: {
    force?: boolean;
    userId?: string | null;
    preferredProvider?: CrawlerProviderMode;
  } = {}
): Promise<LeadResearch> {
  const lead = await db.getLead(organizationId, leadId);
  if (!lead) throw new Error('Lead not found.');
  if (!lead.website) {
    await db.updateLead(organizationId, leadId, { research_status: 'skipped' });
    throw new Error('Lead has no website URL to crawl.');
  }

  const parsedUrl = validateExternalHttpUrl(lead.website);
  const targetUrl = parsedUrl.toString();

  // Reuse recent cached research when not forcing a fresh crawl (saves crawler & AI credits)
  if (!options.force) {
    const existingForLead = await db.getLeadResearch(organizationId, leadId);
    if (
      existingForLead &&
      lead.research_status === 'completed' &&
      existingForLead.company_overview.trim() &&
      Date.now() - new Date(existingForLead.updated_at).getTime() < 7 * 24 * 3600_000
    ) {
      return existingForLead;
    }

    const domainCached = await db.findCachedLeadResearchByWebsite(organizationId, parsedUrl.hostname, 72);
    if (domainCached) {
      const cloned = await db.upsertLeadResearch(organizationId, leadId, {
        company_overview: domainCached.company_overview,
        main_services: domainCached.main_services,
        target_audience: domainCached.target_audience,
        business_positioning: domainCached.business_positioning,
        website_observations: domainCached.website_observations,
        operational_challenges: domainCached.operational_challenges,
        bottleneck_hypotheses: domainCached.bottleneck_hypotheses,
        opportunities: domainCached.opportunities,
        personalization_angles: domainCached.personalization_angles,
        recommended_framework: domainCached.recommended_framework,
        recommended_reason: domainCached.recommended_reason,
        verified_facts: domainCached.verified_facts,
        unknown_fields: domainCached.unknown_fields,
        confidence_score: domainCached.confidence_score,
        source_urls: domainCached.source_urls,
        raw_markdown: domainCached.raw_markdown,
        crawl_provider: domainCached.crawl_provider ? `${domainCached.crawl_provider}:cached` : 'cached',
        content_hash: domainCached.content_hash || '',
      });
      await db.updateLead(organizationId, leadId, { research_status: 'completed' });
      broadcastToOrg(organizationId, 'lead:researched', { leadId, research: cloned });
      return cloned;
    }
  }

  await db.updateLead(organizationId, leadId, { research_status: 'researching' });
  broadcastToOrg(organizationId, 'lead:updated', { leadId, research_status: 'researching' });

  try {
    const firecrawlKey = await getFirecrawlApiKey(organizationId);
    const crawlResult = await crawlWebsiteWithFallback(targetUrl, {
      organizationId,
      preferredProvider: options.preferredProvider,
      maxPages: Math.max(1, Math.min(10, Number(process.env.CRAWL_MAX_PAGES || 5))),
      timeoutMs: Math.max(3000, Math.min(30000, Number(process.env.CRAWL_TIMEOUT_MS || 15000))),
      firecrawlKey,
    });

    // If page content hash matches existing research for this lead, avoid redundant LLM spend
    if (!options.force) {
      const existing = await db.getLeadResearch(organizationId, leadId);
      if (existing && existing.content_hash && existing.content_hash === crawlResult.contentHash && existing.company_overview.trim()) {
        await db.updateLead(organizationId, leadId, { research_status: 'completed' });
        broadcastToOrg(organizationId, 'lead:researched', { leadId, research: existing });
        return existing;
      }
    }

    const analysis = await runResearchAnalysis(
      organizationId,
      lead,
      crawlResult.sourceUrls,
      crawlResult.combinedMarkdown,
      { userId: options.userId }
    );

    const saved = await db.upsertLeadResearch(organizationId, leadId, {
      ...analysis,
      crawl_provider: crawlResult.providerUsed,
      content_hash: crawlResult.contentHash,
    });
    await db.updateLead(organizationId, leadId, { research_status: 'completed' });

    const log = await db.logActivity({
      organization_id: organizationId,
      actor_id: options.userId || null,
      entity_type: 'lead',
      entity_id: leadId,
      action: 'research_completed',
      summary: `Researched ${lead.company_name || lead.email} via ${crawlResult.providerUsed} (${saved.source_urls.length} pages, confidence ${saved.confidence_score}%)`,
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
      actor_id: options.userId || null,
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
