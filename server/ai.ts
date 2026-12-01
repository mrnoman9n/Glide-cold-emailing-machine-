import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { db, getSupabaseClient } from './db.ts';
import type {
  AgentSlug,
  Campaign,
  EmailSequenceStep,
  Lead,
  LeadResearch,
  LearningInsight,
  ReplyClassification,
  VariantCode,
} from './types.ts';
import { broadcastToOrg } from './ws.ts';

const ALLOWED_MODELS = new Set([
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
  'gemini-4-neon',
  'gemini-4-carbon',
  'gemini-4-argon',
]);

function sanitizeModelName(model: string | undefined): string {
  if (model && ALLOWED_MODELS.has(model)) return model;
  return 'gemini-4-hydrogen';
}

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in environment secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function mapThinkingLevel(level: string | undefined, model: string): ThinkingLevel | undefined {
  if (model === 'gemini-3.1-flash-lite') return undefined;
  if (level === 'HIGH') return ThinkingLevel.HIGH;
  if (level === 'MEDIUM') return ThinkingLevel.MEDIUM;
  return ThinkingLevel.LOW;
}

function isTransientGeminiError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /503|429|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded|timed out|TimeoutError|AbortError|aborted|ECONNRESET/i.test(msg);
}

async function generateContentWithRetry(
  ai: GoogleGenAI,
  params: Parameters<GoogleGenAI['models']['generateContent']>[0]
) {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const cfg = { ...(params.config || {}), abortSignal: AbortSignal.timeout(28000) };
      return await ai.models.generateContent({ ...params, config: cfg });
    } catch (err) {
      lastErr = err;
      if (!isTransientGeminiError(err) || attempt === 1) break;
      await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
    }
  }

  if (isTransientGeminiError(lastErr) && params.model !== 'gemini-3.1-flash-lite') {
    for (let fbAttempt = 0; fbAttempt < 2; fbAttempt++) {
      try {
        const cleanConfig: Record<string, unknown> = params.config ? { ...params.config } : {};
        if ('thinkingConfig' in cleanConfig) {
          delete cleanConfig.thinkingConfig;
        }
        cleanConfig.abortSignal = AbortSignal.timeout(28000);
        return await ai.models.generateContent({
          ...params,
          model: 'gemini-3.1-flash-lite',
          config: cleanConfig as Parameters<GoogleGenAI['models']['generateContent']>[0]['config'],
        });
      } catch (fbErr) {
        lastErr = fbErr;
        if (!isTransientGeminiError(fbErr) || fbAttempt === 1) break;
        await new Promise((r) => setTimeout(r, 1200 * (fbAttempt + 1)));
      }
    }
  }

  throw lastErr;
}

function normalizeVector768(values: number[]): number[] {
  const slice = values.slice(0, 768);
  const norm = Math.sqrt(slice.reduce((acc, v) => acc + v * v, 0)) || 1;
  return slice.map((v) => v / norm);
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || b.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom === 0 ? 0 : dot / denom;
}

function chunkText(text: string, maxChars = 900): string[] {
  const paragraphs = text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  const chunks: string[] = [];
  let buffer = '';
  for (const p of paragraphs) {
    if ((buffer + '\n\n' + p).length > maxChars && buffer.length > 0) {
      chunks.push(buffer.trim());
      buffer = p;
    } else {
      buffer = buffer ? `${buffer}\n\n${p}` : p;
    }
  }
  if (buffer.trim()) chunks.push(buffer.trim());
  return chunks.length > 0 ? chunks : [text.slice(0, maxChars)];
}

export async function embedText(text: string): Promise<number[]> {
  const ai = getAiClient();
  const result = await ai.models.embedContent({
    model: 'gemini-embedding-2',
    contents: text,
    config: {
      outputDimensionality: 768,
    },
  });
  const values = result.embeddings?.[0]?.values || [];
  if (values.length === 0) {
    throw new Error('Embedding model returned empty vector.');
  }
  return normalizeVector768(values);
}

export async function indexKnowledgeEntry(organizationId: string, knowledgeId: string): Promise<number> {
  const entries = await db.listKnowledge(organizationId);
  const entry = entries.find((e) => e.id === knowledgeId);
  if (!entry) throw new Error('Knowledge entry not found.');

  const chunks = chunkText(`${entry.title}\nCategory: ${entry.category}\n\n${entry.content}`);
  const embeddedChunks: Array<{ chunk_index: number; chunk_text: string; embedding: number[] }> = [];

  for (let i = 0; i < chunks.length; i++) {
    const vector = await embedText(chunks[i]);
    embeddedChunks.push({
      chunk_index: i,
      chunk_text: chunks[i],
      embedding: vector,
    });
  }

  await db.replaceKnowledgeEmbeddings(organizationId, knowledgeId, embeddedChunks);
  await db.updateKnowledgeEntry(organizationId, knowledgeId, {
    status: 'indexed',
    chunk_count: embeddedChunks.length,
  });
  return embeddedChunks.length;
}

export async function retrieveRelevantKnowledge(
  organizationId: string,
  query: string,
  topK = 4
): Promise<Array<{ chunk_text: string; similarity: number }>> {
  const queryVec = await embedText(query);
  const supa = getSupabaseClient();

  if (supa) {
    const { data, error } = await supa.rpc('match_knowledge_embeddings', {
      query_embedding: queryVec,
      match_organization_id: organizationId,
      match_count: topK,
    });
    if (!error && Array.isArray(data) && data.length > 0) {
      return data.map((d: { chunk_text: string; similarity: number }) => ({
        chunk_text: d.chunk_text,
        similarity: Number(d.similarity || 0),
      }));
    }
  }

  const allEmbeddings = await db.listKnowledgeEmbeddings(organizationId);
  if (allEmbeddings.length === 0) {
    // Fallback to raw knowledge entries if not yet embedded
    const entries = await db.listKnowledge(organizationId);
    return entries.slice(0, topK).map((e) => ({
      chunk_text: `${e.title}\n${e.content}`,
      similarity: 0.5,
    }));
  }

  return allEmbeddings
    .map((row) => ({
      chunk_text: row.chunk_text,
      similarity: cosineSimilarity(queryVec, row.embedding),
    }))
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, topK);
}

async function getAgentRuntime(organizationId: string, slug: AgentSlug) {
  const rec = await db.getAgentConfigBySlug(organizationId, slug);
  if (!rec) {
    throw new Error(`AI agent '${slug}' configuration missing.`);
  }
  if (!rec.agent.is_enabled) {
    throw new Error(`AI agent '${rec.agent.name}' is currently disabled in AI Agent Studio.`);
  }
  return {
    model: sanitizeModelName(rec.config.model),
    systemInstruction: rec.config.system_instructions,
    thinkingLevel: rec.config.thinking_level,
  };
}

export async function runResearchAnalysis(
  organizationId: string,
  lead: Lead,
  sourceUrls: string[],
  extractedMarkdown: string
): Promise<Omit<LeadResearch, 'id' | 'organization_id' | 'lead_id' | 'created_at' | 'updated_at'>> {
  const ai = getAiClient();
  const runtime = await getAgentRuntime(organizationId, 'research');
  const thinkingLevel = mapThinkingLevel(runtime.thinkingLevel, runtime.model);

  const prompt = `Analyze this prospect using ONLY the verified lead info and crawled website pages below.
Do not invent services, team sizes, or website features not present in the source pages. Mark unconfirmed items in unknown_fields.

PROSPECT LEAD RECORD:
- Company: ${lead.company_name || 'Unknown'}
- Contact: ${lead.first_name} ${lead.last_name} (${lead.email})
- Industry: ${lead.industry || 'Unknown'}
- Location: ${lead.location || 'Unknown'}, ${lead.country}
- Website: ${lead.website}
- Notes: ${lead.custom_notes || 'None'}

CRAWLED SOURCE URLS:
${sourceUrls.join('\n')}

EXTRACTED WEBSITE CONTENT:
${extractedMarkdown.slice(0, 28000)}`;

  const response = await generateContentWithRetry(ai, {
    model: runtime.model,
    contents: prompt,
    config: {
      systemInstruction: runtime.systemInstruction,
      ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          company_overview: { type: Type.STRING },
          main_services: { type: Type.ARRAY, items: { type: Type.STRING } },
          target_audience: { type: Type.STRING },
          business_positioning: { type: Type.STRING },
          website_observations: { type: Type.ARRAY, items: { type: Type.STRING } },
          operational_challenges: { type: Type.ARRAY, items: { type: Type.STRING } },
          bottleneck_hypotheses: { type: Type.ARRAY, items: { type: Type.STRING } },
          opportunities: { type: Type.ARRAY, items: { type: Type.STRING } },
          personalization_angles: { type: Type.ARRAY, items: { type: Type.STRING } },
          recommended_framework: { type: Type.STRING, enum: ['A', 'B', 'C'] },
          recommended_reason: { type: Type.STRING },
          verified_facts: { type: Type.ARRAY, items: { type: Type.STRING } },
          unknown_fields: { type: Type.ARRAY, items: { type: Type.STRING } },
          confidence_score: { type: Type.INTEGER },
        },
        required: [
          'company_overview',
          'main_services',
          'target_audience',
          'business_positioning',
          'website_observations',
          'operational_challenges',
          'bottleneck_hypotheses',
          'opportunities',
          'personalization_angles',
          'recommended_framework',
          'recommended_reason',
          'verified_facts',
          'unknown_fields',
          'confidence_score',
        ],
      },
    },
  });

  const parsed = JSON.parse((response.text || '{}').trim()) as Record<string, unknown>;
  const recFramework: VariantCode =
    parsed.recommended_framework === 'B' || parsed.recommended_framework === 'C'
      ? parsed.recommended_framework
      : 'A';

  return {
    company_overview: String(parsed.company_overview || ''),
    main_services: Array.isArray(parsed.main_services) ? parsed.main_services.map(String) : [],
    target_audience: String(parsed.target_audience || 'Unknown'),
    business_positioning: String(parsed.business_positioning || 'Unknown'),
    website_observations: Array.isArray(parsed.website_observations) ? parsed.website_observations.map(String) : [],
    operational_challenges: Array.isArray(parsed.operational_challenges) ? parsed.operational_challenges.map(String) : [],
    bottleneck_hypotheses: Array.isArray(parsed.bottleneck_hypotheses) ? parsed.bottleneck_hypotheses.map(String) : [],
    opportunities: Array.isArray(parsed.opportunities) ? parsed.opportunities.map(String) : [],
    personalization_angles: Array.isArray(parsed.personalization_angles) ? parsed.personalization_angles.map(String) : [],
    recommended_framework: recFramework,
    recommended_reason: String(parsed.recommended_reason || 'Matched to strongest verified operational trigger.'),
    verified_facts: Array.isArray(parsed.verified_facts) ? parsed.verified_facts.map(String) : [],
    unknown_fields: Array.isArray(parsed.unknown_fields) ? parsed.unknown_fields.map(String) : [],
    confidence_score: Math.min(100, Math.max(0, Number(parsed.confidence_score || 0))),
    source_urls: sourceUrls,
    raw_markdown: extractedMarkdown.slice(0, 40000),
  };
}

export async function generateAndScoreVariations(
  organizationId: string,
  input: {
    lead: Lead;
    research: LeadResearch | null;
    campaign: Campaign;
    step: EmailSequenceStep;
    previousEmails: Array<{ step_number: number; subject: string; body: string }>;
  }
): Promise<
  Array<{
    variation_index: number;
    variant_code: VariantCode;
    angle_name: string;
    subject: string;
    body: string;
    score: number;
    evaluation_notes: string;
    is_selected: boolean;
  }>
> {
  const ai = getAiClient();
  const copyRuntime = await getAgentRuntime(organizationId, 'copywriter');
  const qcRuntime = await getAgentRuntime(organizationId, 'quality_control');

  // Retrieve semantic knowledge + active auto-learned rules & historical A/B performance
  const knowledgeQuery = `${input.lead.industry} ${input.campaign.selected_services.join(' ')} ${input.research?.main_services.join(' ') || ''} ${input.step.angle_guidance}`;
  let knowledgeChunks: Array<{ chunk_text: string; similarity: number }> = [];
  try {
    knowledgeChunks = await retrieveRelevantKnowledge(organizationId, knowledgeQuery, 5);
  } catch {
    const fallbackEntries = await db.listKnowledge(organizationId);
    knowledgeChunks = fallbackEntries.slice(0, 4).map((e) => ({
      chunk_text: `${e.title}\n${e.content}`,
      similarity: 0.5,
    }));
  }

  const [learnedRules, variantStats] = await Promise.all([
    db.listLearningInsights(organizationId, true),
    db.getVariantPerformance(organizationId),
  ]);

  const learnedRulesBlock =
    learnedRules.length > 0
      ? learnedRules
          .slice(0, 12)
          .map(
            (r) =>
              `- [${r.insight_type.toUpperCase()} | Framework ${r.framework_code} | Conf ${r.confidence}%] ${r.title}: ${r.rule_text}`
          )
          .join('\n')
      : 'No historical auto-learned rules recorded yet—follow the core GLIDE Copywriting Playbook strictly.';

  const variantStatsBlock = variantStats
    .map(
      (v) =>
        `Variant ${v.variant_code} (${v.framework_name}): sent=${v.sent}, replies=${v.replies} (${v.reply_rate}%), positive=${v.positive_replies} (${v.positive_rate}%), bounces=${v.bounces}`
    )
    .join('\n');

  const copyThinking = mapThinkingLevel(copyRuntime.thinkingLevel, copyRuntime.model);
  const copyPrompt = `Write 3 distinct, high-converting A/B/C cold email variations for Step ${input.step.step_number} of 4.
Variation 1 MUST have variant_code="A" (Hyper-Personalized Research + Bottleneck Audit: personal opening, specific problem, verified numbers/observations, business consequence, simple "you focus on jobs, we handle calls/follow-up" positioning, low-pressure CTA).
Variation 2 MUST have variant_code="B" (Sharp AIDA / Operational Outcome).
Variation 3 MUST have variant_code="C" (Ultra-Short Pattern Interrupt under 55 words).

PROSPECT:
- First Name: ${input.lead.first_name || 'there'}
- Last Name: ${input.lead.last_name}
- Company: ${input.lead.company_name || 'your team'}
- Industry: ${input.lead.industry || 'Home Services'}
- Location: ${input.lead.location || input.lead.country}
- Website: ${input.lead.website || 'Not provided'}

VERIFIED PROSPECT RESEARCH:
${
  input.research
    ? `Overview: ${input.research.company_overview}
Main Services: ${input.research.main_services.join(', ') || 'Unknown'}
Target Audience: ${input.research.target_audience}
Bottleneck Hypotheses: ${input.research.bottleneck_hypotheses.join(' | ') || 'None'}
Recommended Copy Framework: Variant ${input.research.recommended_framework} (${input.research.recommended_reason})
Verified Facts: ${input.research.verified_facts.join(' | ')}
Opportunities: ${input.research.opportunities.join(' | ')}
Personalization Angles: ${input.research.personalization_angles.join(' | ')}`
    : 'No website crawl report available. Keep observations general to their trade without pretending you read their website.'
}

CAMPAIGN CONTEXT:
- Campaign: ${input.campaign.name}
- A/B Testing Mode: ${input.campaign.ab_testing_mode}
- Services to highlight: ${input.campaign.selected_services.join(', ')}
- Step ${input.step.step_number} Subject Guidance: ${input.step.subject_guidance}
- Step ${input.step.step_number} Angle Guidance: ${input.step.angle_guidance}

PREVIOUS EMAILS IN THIS THREAD:
${
  input.previousEmails.length > 0
    ? input.previousEmails.map((p) => `Step ${p.step_number} Subject: ${p.subject}\nBody:\n${p.body}`).join('\n---\n')
    : 'None (this is the initial email).'
}

AUTO-LEARNED RULES & MISTAKES TO AVOID (MANDATORY):
${learnedRulesBlock}

HISTORICAL A/B VARIANT PERFORMANCE:
${variantStatsBlock}

RETRIEVED GLIDE MEDIA KNOWLEDGE BASE & COPYWRITING PLAYBOOK:
${knowledgeChunks.map((k, idx) => `[KB #${idx + 1}] ${k.chunk_text}`).join('\n\n')}

Strict Copy Constraints:
- 50 to 100 words per email body (under 55 words for Variant C). Plain prose paragraphs only—no HTML tags, no bullet lists, no excessive colons.
- Make the prospect feel you personally researched their business and reached out for a specific reason. Skip "Hi, my name is..." self-intros.
- Use real verified numbers/observations from research or notes when present; NEVER invent stats, competitor metrics, or fake testimonials.
- Never mention research/SEO/AI tools (never mention Semrush, Firecrawl, Gemini, or scrapers).
- Zero generic AI buzzwords ("cutting-edge", "synergy", "revolutionize", "AI automation solutions", "leverage").
- Explain how we work simply ("You focus on your jobs/crew, and we handle missed calls and lead follow-up") and finish with a low-pressure CTA ("Let me know what you think.", "Worth a quick look?", or "Mind if I send a 90-second breakdown?").
- Subject lines: 2-4 lowercase words, internal-feeling, zero hype/spam words.`;

  const copyRes = await generateContentWithRetry(ai, {
    model: copyRuntime.model,
    contents: copyPrompt,
    config: {
      systemInstruction: copyRuntime.systemInstruction,
      ...(copyThinking ? { thinkingConfig: { thinkingLevel: copyThinking } } : {}),
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          variations: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                variation_index: { type: Type.INTEGER },
                variant_code: { type: Type.STRING, enum: ['A', 'B', 'C'] },
                angle_name: { type: Type.STRING },
                subject: { type: Type.STRING },
                body: { type: Type.STRING },
              },
              required: ['variation_index', 'variant_code', 'angle_name', 'subject', 'body'],
            },
          },
        },
        required: ['variations'],
      },
    },
  });

  const copyParsed = JSON.parse((copyRes.text || '{}').trim()) as {
    variations?: Array<{
      variation_index: number;
      variant_code: VariantCode;
      angle_name: string;
      subject: string;
      body: string;
    }>;
  };
  const rawVars = (copyParsed.variations || []).slice(0, 3);
  if (rawVars.length === 0) {
    throw new Error('Copywriter agent failed to generate variations.');
  }

  // Quality Control Agent evaluates all 3 variations and auto-decides the winner for this prospect
  const qcThinking = mapThinkingLevel(qcRuntime.thinkingLevel, qcRuntime.model);
  const qcPrompt = `Evaluate these 3 A/B/C email variations for ${input.lead.company_name || input.lead.email} (${input.lead.industry || 'Home Services'}).
Select the SINGLE strongest variation best suited for this specific prospect's research profile and historical performance.
Penalize any variation that sounds AI-written, mentions scraping/SEO/AI tools (e.g. Semrush, Firecrawl, Gemini), uses excessive colons or structured bullet lists, invents fake stats/testimonials, or uses an aggressive meeting-demand CTA instead of a low-pressure human close ("Let me know what you think." / soft ask).

PROSPECT RESEARCH SIGNAL:
- Recommended Framework from Research: Variant ${input.research?.recommended_framework || 'A'} (${input.research?.recommended_reason || 'Default bottleneck fit'})
- Bottleneck Hypotheses: ${input.research?.bottleneck_hypotheses.join(' | ') || 'Standard after-hours / missed call leak'}
- Verified Facts Available: ${input.research?.verified_facts.join(' | ') || 'No website crawl verified facts; ensure zero fabricated website claims.'}

AUTO-LEARNED RULES TO ENFORCE:
${learnedRulesBlock}

HISTORICAL A/B STATS:
${variantStatsBlock}

VARIATIONS TO EVALUATE:
${rawVars
  .map(
    (v, i) => `--- VARIATION ${v.variation_index || i + 1} [Variant ${v.variant_code || (i === 0 ? 'A' : i === 1 ? 'B' : 'C')}] (${v.angle_name}) ---
Subject: ${v.subject}
Body:
${v.body}`
  )
  .join('\n\n')}`;

  const qcRes = await generateContentWithRetry(ai, {
    model: qcRuntime.model,
    contents: qcPrompt,
    config: {
      systemInstruction: qcRuntime.systemInstruction,
      ...(qcThinking ? { thinkingConfig: { thinkingLevel: qcThinking } } : {}),
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          selected_variation_index: { type: Type.INTEGER },
          decision_rationale: { type: Type.STRING },
          evaluations: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                variation_index: { type: Type.INTEGER },
                score: { type: Type.INTEGER },
                evaluation_notes: { type: Type.STRING },
              },
              required: ['variation_index', 'score', 'evaluation_notes'],
            },
          },
        },
        required: ['selected_variation_index', 'decision_rationale', 'evaluations'],
      },
    },
  });

  const qcParsed = JSON.parse((qcRes.text || '{}').trim()) as {
    selected_variation_index?: number;
    decision_rationale?: string;
    evaluations?: Array<{ variation_index: number; score: number; evaluation_notes: string }>;
  };

  const selectedIdx = qcParsed.selected_variation_index || rawVars[0].variation_index || 1;
  const evalMap = new Map((qcParsed.evaluations || []).map((e) => [e.variation_index, e]));

  return rawVars.map((v, i) => {
    const idx = v.variation_index || i + 1;
    const fallbackCode: VariantCode = i === 1 ? 'B' : i === 2 ? 'C' : 'A';
    const vCode: VariantCode = v.variant_code === 'A' || v.variant_code === 'B' || v.variant_code === 'C' ? v.variant_code : fallbackCode;
    const ev = evalMap.get(idx);
    const rationalePrefix = idx === selectedIdx && qcParsed.decision_rationale ? `AI Auto-Pick: ${qcParsed.decision_rationale} — ` : '';
    return {
      variation_index: idx,
      variant_code: vCode,
      angle_name: v.angle_name,
      subject: v.subject,
      body: v.body,
      score: Math.min(100, Math.max(0, Number(ev?.score ?? 80))),
      evaluation_notes: `${rationalePrefix}${ev?.evaluation_notes || 'Evaluated by Quality Control Agent.'}`,
      is_selected: idx === selectedIdx,
    };
  });
}

export async function classifyInboundReply(
  organizationId: string,
  input: {
    fromEmail: string;
    subject: string;
    bodyText: string;
    previousOutbound?: string;
  }
): Promise<{
  classification: ReplyClassification;
  confidence: number;
  reason: string;
}> {
  const ai = getAiClient();
  const runtime = await getAgentRuntime(organizationId, 'reply_classifier');
  const thinkingLevel = mapThinkingLevel(runtime.thinkingLevel, runtime.model);

  const response = await generateContentWithRetry(ai, {
    model: runtime.model,
    contents: `Classify this incoming email reply:
From: ${input.fromEmail}
Subject: ${input.subject}
Body:
${input.bodyText.slice(0, 6000)}

Previous outbound context:
${(input.previousOutbound || 'Not available').slice(0, 1500)}`,
    config: {
      systemInstruction: runtime.systemInstruction,
      ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          classification: {
            type: Type.STRING,
            enum: [
              'Interested',
              'Positive',
              'Meeting request',
              'Question',
              'Not interested',
              'Objection',
              'Out of office',
              'Unsubscribe',
              'Bounce',
              'Other',
            ],
          },
          confidence: { type: Type.INTEGER },
          reason: { type: Type.STRING },
        },
        required: ['classification', 'confidence', 'reason'],
      },
    },
  });

  const parsed = JSON.parse((response.text || '{}').trim()) as {
    classification?: ReplyClassification;
    confidence?: number;
    reason?: string;
  };

  return {
    classification: parsed.classification || 'Other',
    confidence: Math.min(100, Math.max(0, Number(parsed.confidence ?? 75))),
    reason: parsed.reason || 'Classified by Reply Classification Agent.',
  };
}

export async function generateCampaignInsights(
  organizationId: string,
  metricsSnapshot: Record<string, unknown>
): Promise<{
  headline: string;
  insights: Array<{ area: string; finding: string; recommendation: string }>;
}> {
  const ai = getAiClient();
  const runtime = await getAgentRuntime(organizationId, 'optimizer');
  const thinkingLevel = mapThinkingLevel(runtime.thinkingLevel, runtime.model);

  const response = await generateContentWithRetry(ai, {
    model: runtime.model,
    contents: `Analyze these real database outreach analytics and provide grounded optimization insights. If send volume is zero or very low, state that honestly and advise what initial setup or tests to run next—never fabricate performance trends.

DATABASE METRICS SNAPSHOT:
${JSON.stringify(metricsSnapshot, null, 2)}`,
    config: {
      systemInstruction: runtime.systemInstruction,
      ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          headline: { type: Type.STRING },
          insights: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                area: { type: Type.STRING },
                finding: { type: Type.STRING },
                recommendation: { type: Type.STRING },
              },
              required: ['area', 'finding', 'recommendation'],
            },
          },
        },
        required: ['headline', 'insights'],
      },
    },
  });

  const parsed = JSON.parse((response.text || '{}').trim()) as {
    headline?: string;
    insights?: Array<{ area: string; finding: string; recommendation: string }>;
  };

  return {
    headline: parsed.headline || 'Optimization Analysis',
    insights: parsed.insights || [],
  };
}

export async function runAutoLearnCycle(organizationId: string): Promise<{
  createdCount: number;
  insights: LearningInsight[];
}> {
  const ai = getAiClient();
  const runtime = await getAgentRuntime(organizationId, 'optimizer');
  const thinkingLevel = mapThinkingLevel(runtime.thinkingLevel, runtime.model);

  const [variantPerf, conversations, events, scheduled, existingInsights] = await Promise.all([
    db.getVariantPerformance(organizationId),
    db.listConversations(organizationId),
    db.listEmailEvents(organizationId, 500),
    db.listScheduledEmails(organizationId),
    db.listLearningInsights(organizationId, false),
  ]);

  const replySamples = conversations.slice(0, 20).map((c) => ({
    classification: c.classification,
    subject: c.subject,
    reason: c.classification_reason,
  }));

  const failedOrBounced = events
    .filter((e) => e.event_type === 'bounced' || e.event_type === 'failed' || e.event_type === 'unsubscribed')
    .slice(0, 15)
    .map((e) => ({
      event_type: e.event_type,
      metadata: e.metadata,
    }));

  const sentSubjects = scheduled
    .filter((s) => s.status === 'sent')
    .slice(0, 20)
    .map((s) => ({ variant_code: s.variant_code, step: s.step_number, subject: s.subject }));

  const existingTitles = new Set(existingInsights.map((i) => i.title.trim().toLowerCase()));

  const response = await generateContentWithRetry(ai, {
    model: runtime.model,
    contents: `Perform an Auto-Learning audit of GLIDE AI outreach outcomes to derive concrete copywriting rules and mistake-prevention guardrails.
If live send volume is still low/zero, extract high-value baseline guardrails from the GLIDE playbook & current campaign setup, and clearly mark evidence honestly without fabricating campaign numbers.

A/B VARIANT PERFORMANCE:
${JSON.stringify(variantPerf, null, 2)}

RECENT REPLY CLASSIFICATIONS:
${JSON.stringify(replySamples, null, 2)}

RECENT BOUNCES / UNSUBSCRIBES / FAILURES:
${JSON.stringify(failedOrBounced, null, 2)}

RECENT SENT SUBJECTS:
${JSON.stringify(sentSubjects, null, 2)}

EXISTING LEARNED RULES (DO NOT DUPLICATE):
${existingInsights.map((i) => `- ${i.title}: ${i.rule_text}`).join('\n') || 'None yet.'}

Output 2 to 3 crisp, actionable rules.`,
    config: {
      systemInstruction: runtime.systemInstruction,
      ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          new_rules: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                insight_type: {
                  type: Type.STRING,
                  enum: ['winning_pattern', 'mistake_to_avoid', 'subject_rule', 'cta_rule'],
                },
                framework_code: { type: Type.STRING, enum: ['A', 'B', 'C', 'ALL'] },
                title: { type: Type.STRING },
                rule_text: { type: Type.STRING },
                evidence_summary: { type: Type.STRING },
                confidence: { type: Type.INTEGER },
              },
              required: ['insight_type', 'framework_code', 'title', 'rule_text', 'evidence_summary', 'confidence'],
            },
          },
        },
        required: ['new_rules'],
      },
    },
  });

  const parsed = JSON.parse((response.text || '{}').trim()) as {
    new_rules?: Array<{
      insight_type: LearningInsight['insight_type'];
      framework_code: LearningInsight['framework_code'];
      title: string;
      rule_text: string;
      evidence_summary: string;
      confidence: number;
    }>;
  };

  let createdCount = 0;
  for (const r of (parsed.new_rules || []).slice(0, 4)) {
    const key = (r.title || '').trim().toLowerCase();
    if (!key || existingTitles.has(key)) continue;
    existingTitles.add(key);
    await db.createLearningInsight(organizationId, {
      insight_type: r.insight_type || 'winning_pattern',
      framework_code: r.framework_code || 'ALL',
      title: r.title.trim(),
      rule_text: r.rule_text.trim(),
      evidence_summary: r.evidence_summary.trim(),
      confidence: Math.min(100, Math.max(20, Number(r.confidence || 75))),
      is_active: true,
    });
    createdCount++;
  }

  const insights = await db.listLearningInsights(organizationId, false);
  broadcastToOrg(organizationId, 'learning:updated', { createdCount, total: insights.length });
  return { createdCount, insights };
}

export async function testAgentPrompt(input: {
  model: string;
  systemInstructions: string;
  thinkingLevel: string;
  testInput: string;
}): Promise<string> {
  const ai = getAiClient();
  const model = sanitizeModelName(input.model);
  const thinking = mapThinkingLevel(input.thinkingLevel, model);

  const response = await generateContentWithRetry(ai, {
    model,
    contents: input.testInput,
    config: {
      systemInstruction: input.systemInstructions,
      ...(thinking ? { thinkingConfig: { thinkingLevel: thinking } } : {}),
    },
  });
  return response.text || '';
}
