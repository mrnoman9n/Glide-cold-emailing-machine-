import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { decryptSecret } from './crypto.ts';
import { db, getSupabaseClient } from './db.ts';
import type {
  AgentKeyPoolMode,
  AgentSlug,
  AiOperationType,
  AiUsageMode,
  Campaign,
  EmailSequenceStep,
  GeminiApiKey,
  GeminiRateLimit,
  Lead,
  LeadResearch,
  LearningInsight,
  PlatformAiConfig,
  ReplyClassification,
  SafeGeminiApiKey,
  UsageAgentSlug,
  VariantCode,
  WorkspaceAiSettings,
} from './types.ts';
import { broadcastToOrg } from './ws.ts';

export const ALLOWED_MODELS = new Set([
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
  'gemini-4-neon',
  'gemini-4-carbon',
  'gemini-4-argon',
]);

export const ENV_GEMINI_KEY_ID = 'env_gemini_api_key';

let rotationCursor = 0;

// In-memory sliding window AI rate limiters (per-user & per-workspace)
const aiRateBuckets = new Map<string, number[]>();

function enforceAiRateLimit(organizationId: string, userId?: string | null): void {
  const now = Date.now();
  const windowMs = 60_000;
  const checkKey = (key: string, maxPerMin: number, label: string) => {
    const arr = (aiRateBuckets.get(key) || []).filter((ts) => ts > now - windowMs);
    if (arr.length >= maxPerMin) {
      const err = new Error(`${label} AI rate limit (${maxPerMin}/min) reached. Please wait briefly before retrying.`);
      (err as Error & { statusCode?: number }).statusCode = 429;
      throw err;
    }
    arr.push(now);
    aiRateBuckets.set(key, arr);
  };

  checkKey(`org:${organizationId}`, 60, 'Workspace');
  if (userId) {
    checkKey(`user:${userId}`, 30, 'User');
  }
}

function estimateGeminiCostCents(model: string, inputTokens: number, outputTokens: number): number {
  const ratesPer1MTokens: Record<string, { inCents: number; outCents: number }> = {
    'gemini-4-hydrogen': { inCents: 10, outCents: 40 },
    'gemini-3.1-flash-lite': { inCents: 7.5, outCents: 30 },
    'gemini-4-neon': { inCents: 30, outCents: 120 },
    'gemini-4-carbon': { inCents: 125, outCents: 500 },
    'gemini-4-argon': { inCents: 250, outCents: 1000 },
    'gemini-embedding-2': { inCents: 2.5, outCents: 0 },
  };
  const rate = ratesPer1MTokens[model] || ratesPer1MTokens['gemini-4-hydrogen'];
  const cents = (inputTokens * rate.inCents + outputTokens * rate.outCents) / 1_000_000;
  return Number(cents.toFixed(6));
}

function extractUsageMetadata(response: unknown, fallbackInputChars = 0, fallbackOutputChars = 0) {
  const meta =
    typeof response === 'object' && response !== null && 'usageMetadata' in response
      ? (response as { usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number } })
          .usageMetadata
      : undefined;

  const inputTokens = Number(meta?.promptTokenCount ?? Math.ceil(fallbackInputChars / 4));
  const outputTokens = Number(meta?.candidatesTokenCount ?? Math.ceil(fallbackOutputChars / 4));
  const totalTokens = Number(meta?.totalTokenCount ?? inputTokens + outputTokens);
  return {
    inputTokens: Math.max(0, inputTokens),
    outputTokens: Math.max(0, outputTokens),
    totalTokens: Math.max(0, totalTokens),
  };
}

function sanitizeModelName(model: string | undefined): string {
  if (model && ALLOWED_MODELS.has(model)) return model;
  return 'gemini-4-hydrogen';
}

function sanitizeFallbackModel(model: string | undefined): string {
  if (!model || model === 'none') return '';
  if (ALLOWED_MODELS.has(model)) return model;
  return 'gemini-3.1-flash-lite';
}

function createGenAiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function resolveProjectScope(key: { id: string; google_cloud_project: string; isEnv?: boolean }): string {
  const proj = key.google_cloud_project.trim().toLowerCase();
  if (proj) return `gcp:${proj}`;
  if (key.isEnv) return 'env:default';
  return `key:${key.id}`;
}

export function toSafeGeminiKey(
  k: GeminiApiKey,
  rateLimits: GeminiRateLimit[] = []
): SafeGeminiApiKey {
  const { key_enc: _enc, key_fingerprint: _fp, ...rest } = k;
  const projectScope = resolveProjectScope({ id: k.id, google_cloud_project: k.google_cloud_project });
  const nowMs = Date.now();
  const activeCooldowns = rateLimits
    .filter(
      (rl) =>
        rl.project_scope === projectScope &&
        rl.cooldown_until &&
        new Date(rl.cooldown_until).getTime() > nowMs
    )
    .map((rl) => ({
      model: rl.model,
      cooldown_until: rl.cooldown_until!,
      last_status_code: rl.last_status_code,
      last_error: rl.last_error,
    }));

  // Automatic status recovery display once cooldown expires
  const effectiveStatus = !k.is_enabled
    ? 'disabled'
    : k.status === 'rate_limited' && activeCooldowns.length === 0
    ? 'active'
    : k.status;

  return {
    ...rest,
    status: effectiveStatus,
    has_key: Boolean(_enc),
    project_scope: projectScope,
    active_cooldowns: activeCooldowns,
  };
}

export async function hasAvailableGeminiKey(organizationId: string): Promise<boolean> {
  const ws = await db.getWorkspaceAiSettings(organizationId);
  if (ws.ai_mode === 'byok') {
    const keys = await db.listGeminiKeys(organizationId);
    return keys.some((k) => k.is_enabled);
  }
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

interface KeyCandidate {
  id: string;
  name: string;
  apiKey: string;
  googleCloudProject: string;
  projectScope: string;
  supportedModels: string[];
  requestCount: number;
  isEnv: boolean;
}

function classifyGeminiError(err: unknown): {
  status: 'rate_limited' | 'unavailable' | 'error';
  httpStatus: number | null;
  isTransient: boolean;
  isAuthError: boolean;
  message: string;
} {
  const msg = err instanceof Error ? err.message : String(err);
  const statusProp =
    typeof err === 'object' && err !== null && 'status' in err
      ? Number((err as { status?: unknown }).status)
      : NaN;

  if (statusProp === 429 || /\b429\b|RESOURCE_EXHAUSTED|rate limit|quota exceeded/i.test(msg)) {
    return {
      status: 'rate_limited',
      httpStatus: 429,
      isTransient: true,
      isAuthError: false,
      message: msg,
    };
  }
  if (
    statusProp === 503 ||
    /\b503\b|UNAVAILABLE|high demand|overloaded|timed out|TimeoutError|AbortError|aborted|ECONNRESET|ETIMEDOUT/i.test(
      msg
    )
  ) {
    return {
      status: 'unavailable',
      httpStatus: Number.isFinite(statusProp) ? statusProp : 503,
      isTransient: true,
      isAuthError: false,
      message: msg,
    };
  }
  if (
    statusProp === 401 ||
    statusProp === 403 ||
    /\b401\b|\b403\b|API_KEY_INVALID|API key not valid|PERMISSION_DENIED/i.test(msg)
  ) {
    return {
      status: 'error',
      httpStatus: Number.isFinite(statusProp) ? statusProp : 401,
      isTransient: false,
      isAuthError: true,
      message: msg,
    };
  }

  return {
    status: 'error',
    httpStatus: Number.isFinite(statusProp) ? statusProp : null,
    isTransient: false,
    isAuthError: false,
    message: msg,
  };
}

async function resolveCandidates(
  organizationId: string,
  options: {
    model: string;
    aiMode: AiUsageMode;
    keyPoolMode?: AgentKeyPoolMode;
    assignedKeyIds?: string[];
  }
): Promise<{
  eligible: KeyCandidate[];
  allConfiguredCount: number;
  rateLimits: GeminiRateLimit[];
}> {
  const [dbKeys, rateLimits] = await Promise.all([
    options.aiMode === 'byok' ? db.listGeminiKeys(organizationId) : Promise.resolve([]),
    db.listRateLimits(organizationId),
  ]);

  const poolMode = options.keyPoolMode || 'all_eligible';
  const assignedSet = new Set(options.assignedKeyIds || []);
  const envKey = process.env.GEMINI_API_KEY?.trim() || '';

  const allCandidates: KeyCandidate[] = [];

  if (options.aiMode === 'byok') {
    // STRICT BYOK ISOLATION: Never fall back to platform GEMINI_API_KEY
    for (const k of dbKeys) {
      if (!k.is_enabled) continue;
      if (poolMode === 'specific_keys' && assignedSet.size > 0 && !assignedSet.has(k.id)) continue;
      const rawKey = decryptSecret(k.key_enc);
      if (!rawKey) continue;
      allCandidates.push({
        id: k.id,
        name: k.name,
        apiKey: rawKey,
        googleCloudProject: k.google_cloud_project,
        projectScope: resolveProjectScope({ id: k.id, google_cloud_project: k.google_cloud_project }),
        supportedModels: k.supported_models || [],
        requestCount: k.request_count || 0,
        isEnv: false,
      });
    }
  } else {
    // STRICT MANAGED ISOLATION: Only use platform-owned GEMINI_API_KEY pool
    if (envKey) {
      allCandidates.push({
        id: ENV_GEMINI_KEY_ID,
        name: 'GLIDE Managed AI Pool (GEMINI_API_KEY)',
        apiKey: envKey,
        googleCloudProject: 'managed-platform',
        projectScope: 'env:default',
        supportedModels: [],
        requestCount: 0,
        isEnv: true,
      });
    }
  }

  if (allCandidates.length === 0) {
    return { eligible: [], allConfiguredCount: 0, rateLimits };
  }

  const nowMs = Date.now();
  const isInCooldown = (scope: string, model: string): boolean => {
    const rl = rateLimits.find((r) => r.project_scope === scope && r.model === model);
    if (!rl || !rl.cooldown_until) return false;
    return new Date(rl.cooldown_until).getTime() > nowMs;
  };

  const nonCooling = allCandidates.filter((c) => !isInCooldown(c.projectScope, options.model));

  const supportsModelScore = (c: KeyCandidate): number => {
    if (c.supportedModels.length === 0) return 1;
    if (c.supportedModels.includes(options.model)) return 2;
    return 0;
  };

  const cursor = rotationCursor++;
  const sorted = [...nonCooling].sort((a, b) => {
    const supDiff = supportsModelScore(b) - supportsModelScore(a);
    if (supDiff !== 0) return supDiff;
    const reqDiff = a.requestCount - b.requestCount;
    if (reqDiff !== 0) return reqDiff;
    return ((allCandidates.indexOf(a) + cursor) % allCandidates.length) - ((allCandidates.indexOf(b) + cursor) % allCandidates.length);
  });

  return {
    eligible: sorted,
    allConfiguredCount: allCandidates.length,
    rateLimits,
  };
}

interface BillingReservation {
  transactionId: string;
  periodMonth: string;
  creditsReserved: number;
  balanceAfter: number;
  usedCredits: number;
  totalLimitCredits: number;
}

async function emitManagedQuotaAlertIfNeeded(
  organizationId: string,
  reservation: BillingReservation
): Promise<void> {
  if (reservation.totalLimitCredits <= 0) return;
  const ratioUsed = reservation.usedCredits / reservation.totalLimitCredits;
  if (ratioUsed < 0.8) return;

  const thresholdLabel = reservation.balanceAfter <= 0 ? '100%' : '80%';
  const recent = await db.listNotifications(organizationId);
  const title =
    thresholdLabel === '100%'
      ? 'Managed AI Credits Exhausted'
      : 'Managed AI Credits Approaching Limit (80%)';
  const alreadyNotified = recent.some(
    (n) => n.title === title && n.created_at.startsWith(reservation.periodMonth)
  );
  if (alreadyNotified) return;

  const notification = await db.createNotification({
    organization_id: organizationId,
    type: 'ai_quota_alert',
    title,
    message:
      thresholdLabel === '100%'
        ? 'Your workspace has reached 100% of its monthly GLIDE Managed AI credits. Add a BYOK Gemini API key in Settings or upgrade your plan.'
        : `Your workspace has used ${reservation.usedCredits} of ${reservation.totalLimitCredits} Managed AI credits this month (${reservation.balanceAfter} remaining).`,
    sent_to_discord: false,
    is_read: false,
  });
  broadcastToOrg(organizationId, 'notification:created', notification);
}

async function withManagedOperationBilling<T>(
  organizationId: string,
  options: {
    userId?: string | null;
    creditOperation: AiOperationType;
    skipCreditCharge?: boolean;
  },
  fn: (ctx: {
    aiMode: AiUsageMode;
    wsSettings: WorkspaceAiSettings;
    platformCfg: PlatformAiConfig;
    reservation: BillingReservation | null;
  }) => Promise<{
    data: T;
    modelUsed?: string;
    agentSlug?: UsageAgentSlug;
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
  }>
): Promise<T> {
  const [wsSettings, platformCfg] = await Promise.all([
    db.getWorkspaceAiSettings(organizationId),
    db.getPlatformAiConfig(),
  ]);

  if (wsSettings.ai_restricted) {
    const err = new Error(wsSettings.restriction_reason || 'AI features are currently restricted for this workspace.');
    (err as Error & { statusCode?: number }).statusCode = 403;
    throw err;
  }

  enforceAiRateLimit(organizationId, options.userId);

  const isManagedChargeable = wsSettings.ai_mode === 'managed' && !options.skipCreditCharge;
  let reservation: BillingReservation | null = null;

  if (isManagedChargeable) {
    const creditCost = Math.max(1, Number(platformCfg.credit_costs[options.creditOperation] ?? 1));
    reservation = await db.reserveManagedAiCredits({
      organizationId,
      userId: options.userId,
      operation: options.creditOperation,
      creditsRequired: creditCost,
    });
  }

  try {
    const out = await fn({
      aiMode: wsSettings.ai_mode,
      wsSettings,
      platformCfg,
      reservation,
    });

    if (!options.skipCreditCharge) {
      const modelUsed = out.modelUsed || wsSettings.preferred_model || platformCfg.default_model;
      const inTok = out.inputTokens || 0;
      const outTok = out.outputTokens || 0;
      const totTok = out.totalTokens || inTok + outTok;
      const estCostCents = estimateGeminiCostCents(modelUsed, inTok, outTok);

      await db.logAiUsageLedger({
        organization_id: organizationId,
        user_id: options.userId || null,
        ai_provider: wsSettings.ai_mode === 'byok' ? 'gemini_byok' : 'gemini_managed',
        ai_mode: wsSettings.ai_mode,
        agent_slug: out.agentSlug || 'system',
        model: modelUsed,
        operation: options.creditOperation,
        input_tokens: inTok,
        output_tokens: outTok,
        total_tokens: totTok,
        credits_consumed: reservation ? reservation.creditsReserved : 0,
        estimated_cost_cents: estCostCents,
        status: 'success',
        error_message: '',
      });

      if (reservation) {
        await emitManagedQuotaAlertIfNeeded(organizationId, reservation).catch(() => {});
      }
    }

    return out.data;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (reservation) {
      await db
        .refundManagedAiCredits({
          organizationId,
          userId: options.userId,
          periodMonth: reservation.periodMonth,
          operation: options.creditOperation,
          creditsToRefund: reservation.creditsReserved,
          referenceTxId: reservation.transactionId,
          reason: `Automatic refund after failed ${options.creditOperation}: ${msg}`,
        })
        .catch(() => {});

      await db
        .logAiUsageLedger({
          organization_id: organizationId,
          user_id: options.userId || null,
          ai_provider: 'gemini_managed',
          ai_mode: 'managed',
          agent_slug: 'system',
          model: wsSettings.preferred_model || platformCfg.default_model,
          operation: options.creditOperation,
          input_tokens: 0,
          output_tokens: 0,
          total_tokens: 0,
          credits_consumed: 0,
          estimated_cost_cents: 0,
          status: 'refunded',
          error_message: msg,
        })
        .catch(() => {});
    } else if (!options.skipCreditCharge) {
      await db
        .logAiUsageLedger({
          organization_id: organizationId,
          user_id: options.userId || null,
          ai_provider: wsSettings.ai_mode === 'byok' ? 'gemini_byok' : 'gemini_managed',
          ai_mode: wsSettings.ai_mode,
          agent_slug: 'system',
          model: wsSettings.preferred_model || platformCfg.default_model,
          operation: options.creditOperation,
          input_tokens: 0,
          output_tokens: 0,
          total_tokens: 0,
          credits_consumed: 0,
          estimated_cost_cents: 0,
          status: 'failed',
          error_message: msg,
        })
        .catch(() => {});
    }

    throw err;
  }
}

async function runSingleAttemptWithModel<T>(input: {
  organizationId: string;
  aiMode: AiUsageMode;
  agentSlug: UsageAgentSlug;
  model: string;
  operation: string;
  keyPoolMode?: AgentKeyPoolMode;
  assignedKeyIds?: string[];
  maxRetries: number;
  retryBackoffMs: number;
  fn: (ai: GoogleGenAI, activeModel: string) => Promise<T>;
}): Promise<{ result: T; usedKeyName: string; usedModel: string }> {
  const { eligible, allConfiguredCount, rateLimits } = await resolveCandidates(input.organizationId, {
    model: input.model,
    aiMode: input.aiMode,
    keyPoolMode: input.keyPoolMode,
    assignedKeyIds: input.assignedKeyIds,
  });

  if (allConfiguredCount === 0) {
    if (input.aiMode === 'byok') {
      throw new Error(
        'BYOK mode is active, but no enabled Gemini API keys are configured. Add a key in Settings → Gemini API Key Management or switch to GLIDE Managed AI.'
      );
    }
    throw new Error(
      'GLIDE Managed AI pool key (GEMINI_API_KEY) is not configured on this server. Add your own key in BYOK mode or contact platform support.'
    );
  }

  if (eligible.length === 0) {
    throw new Error(
      `All configured Gemini API keys/projects are currently in rate-limit cooldown for model '${input.model}'.`
    );
  }

  const distinctProjectCandidates: KeyCandidate[] = [];
  const seenScopes = new Set<string>();
  for (const c of eligible) {
    if (!seenScopes.has(c.projectScope)) {
      seenScopes.add(c.projectScope);
      distinctProjectCandidates.push(c);
    }
  }

  const maxAttempts = Math.min(Math.max(1, distinctProjectCandidates.length), Math.max(1, input.maxRetries + 1));
  let lastError: unknown;

  const canRetrySameProjectOn503 = distinctProjectCandidates.length === 1 && input.maxRetries > 0;
  const loopLimit = canRetrySameProjectOn503 ? Math.min(4, input.maxRetries + 1) : maxAttempts;

  for (let attempt = 0; attempt < loopLimit; attempt++) {
    const candidate = distinctProjectCandidates[attempt % distinctProjectCandidates.length];
    const startedAt = Date.now();
    const ai = createGenAiClient(candidate.apiKey);

    try {
      const result = await input.fn(ai, input.model);
      const latencyMs = Date.now() - startedAt;

      await db.clearRateLimit(input.organizationId, candidate.projectScope, input.model);
      if (!candidate.isEnv) {
        await db.incrementGeminiKeyStats(input.organizationId, candidate.id, 'success');
      }
      await db.logGeminiUsage({
        organization_id: input.organizationId,
        key_id: candidate.id,
        key_name: candidate.name,
        google_cloud_project: candidate.googleCloudProject,
        agent_slug: input.agentSlug,
        model: input.model,
        operation: input.operation,
        status: 'success',
        http_status: 200,
        latency_ms: latencyMs,
        error_message: '',
      });

      return { result, usedKeyName: candidate.name, usedModel: input.model };
    } catch (err) {
      lastError = err;
      const latencyMs = Date.now() - startedAt;
      const classified = classifyGeminiError(err);

      if (!candidate.isEnv) {
        await db.incrementGeminiKeyStats(input.organizationId, candidate.id, classified.status, classified.message);
      }

      await db.logGeminiUsage({
        organization_id: input.organizationId,
        key_id: candidate.id,
        key_name: candidate.name,
        google_cloud_project: candidate.googleCloudProject,
        agent_slug: input.agentSlug,
        model: input.model,
        operation: input.operation,
        status: classified.status,
        http_status: classified.httpStatus,
        latency_ms: latencyMs,
        error_message: classified.message,
      });

      if (classified.status === 'rate_limited' || classified.status === 'unavailable') {
        const prev = rateLimits.find(
          (r) => r.project_scope === candidate.projectScope && r.model === input.model
        );
        const nextErrCount = (prev?.consecutive_errors || 0) + 1;

        if (classified.status === 'rate_limited') {
          const cooldownMs = Math.min(10 * 60_000, 45_000 * Math.pow(2, Math.min(3, nextErrCount - 1)));
          await db.upsertRateLimit({
            organization_id: input.organizationId,
            project_scope: candidate.projectScope,
            model: input.model,
            cooldown_until: new Date(Date.now() + cooldownMs).toISOString(),
            consecutive_errors: nextErrCount,
            last_status_code: 429,
            last_error: classified.message,
          });
          if (distinctProjectCandidates.length === 1) break;
        } else {
          if (distinctProjectCandidates.length > 1) {
            const cooldownMs = Math.min(120_000, 15_000 * nextErrCount);
            await db.upsertRateLimit({
              organization_id: input.organizationId,
              project_scope: candidate.projectScope,
              model: input.model,
              cooldown_until: new Date(Date.now() + cooldownMs).toISOString(),
              consecutive_errors: nextErrCount,
              last_status_code: 503,
              last_error: classified.message,
            });
          } else if (attempt + 1 < loopLimit) {
            const delayMs = Math.min(6000, Math.max(250, input.retryBackoffMs) * Math.pow(2, attempt));
            await new Promise((r) => setTimeout(r, delayMs));
          }
        }
        continue;
      }

      if (classified.isAuthError && attempt + 1 < loopLimit) {
        continue;
      }

      break;
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError || 'Gemini API request failed.'));
}

async function executeGeminiWithRotation<T>(input: {
  organizationId: string;
  aiMode?: AiUsageMode;
  agentSlug: UsageAgentSlug;
  primaryModel: string;
  fallbackModel?: string;
  keyPoolMode?: AgentKeyPoolMode;
  assignedKeyIds?: string[];
  maxRetries?: number;
  retryBackoffMs?: number;
  operation: string;
  fn: (ai: GoogleGenAI, activeModel: string, isFallback: boolean) => Promise<T>;
}): Promise<T> {
  const [ws, platformCfg] = await Promise.all([
    input.aiMode ? Promise.resolve({ ai_mode: input.aiMode } as WorkspaceAiSettings) : db.getWorkspaceAiSettings(input.organizationId),
    db.getPlatformAiConfig(),
  ]);
  const maxRetries = Math.min(platformCfg.max_retries ?? 2, Math.max(0, input.maxRetries ?? 2));
  const retryBackoffMs = Math.min(10000, Math.max(250, input.retryBackoffMs ?? 1200));

  try {
    const out = await runSingleAttemptWithModel({
      organizationId: input.organizationId,
      aiMode: ws.ai_mode,
      agentSlug: input.agentSlug,
      model: input.primaryModel,
      operation: input.operation,
      keyPoolMode: input.keyPoolMode,
      assignedKeyIds: input.assignedKeyIds,
      maxRetries,
      retryBackoffMs,
      fn: (ai, m) => input.fn(ai, m, false),
    });
    return out.result;
  } catch (primaryErr) {
    const fbModel = sanitizeFallbackModel(input.fallbackModel);
    const classified = classifyGeminiError(primaryErr);
    const canFallback =
      Boolean(fbModel) &&
      fbModel !== input.primaryModel &&
      (classified.isTransient || /cooldown/i.test(classified.message));

    if (!canFallback) {
      throw primaryErr;
    }

    const fbOut = await runSingleAttemptWithModel({
      organizationId: input.organizationId,
      aiMode: ws.ai_mode,
      agentSlug: input.agentSlug,
      model: fbModel,
      operation: `${input.operation}:fallback`,
      keyPoolMode: input.keyPoolMode,
      assignedKeyIds: input.assignedKeyIds,
      maxRetries: Math.min(2, maxRetries),
      retryBackoffMs,
      fn: (ai, m) => input.fn(ai, m, true),
    });
    return fbOut.result;
  }
}

export async function testGeminiApiKey(
  organizationId: string,
  keyId: string
): Promise<{
  ok: boolean;
  key: SafeGeminiApiKey;
  supportedModels: string[];
  projectDetected: boolean;
  message: string;
}> {
  const key = await db.getGeminiKey(organizationId, keyId);
  if (!key) throw new Error('Gemini API key not found.');
  const rawKey = decryptSecret(key.key_enc);
  if (!rawKey) throw new Error('Unable to decrypt stored API key.');

  const startedAt = Date.now();
  const ai = createGenAiClient(rawKey);
  const now = new Date().toISOString();

  try {
    const pager = await ai.models.list({ config: { pageSize: 50 } });
    const discovered: string[] = [];
    for await (const m of pager) {
      const short = (m.name || '').replace(/^models\//, '').trim();
      if (short && !discovered.includes(short)) {
        discovered.push(short);
      }
      if (discovered.length >= 60) break;
    }

    const latencyMs = Date.now() - startedAt;
    const updated = await db.updateGeminiKey(organizationId, keyId, {
      status: key.is_enabled ? 'active' : 'disabled',
      supported_models: discovered,
      last_error: '',
      last_tested_at: now,
    });

    await db.logGeminiUsage({
      organization_id: organizationId,
      key_id: key.id,
      key_name: key.name,
      google_cloud_project: key.google_cloud_project,
      agent_slug: 'system_test',
      model: 'models.list',
      operation: 'key_test',
      status: 'success',
      http_status: 200,
      latency_ms: latencyMs,
      error_message: '',
    });

    const rateLimits = await db.listRateLimits(organizationId);
    return {
      ok: true,
      key: toSafeGeminiKey(updated || key, rateLimits),
      supportedModels: discovered,
      projectDetected: Boolean(key.google_cloud_project.trim()),
      message: `Connected successfully (${discovered.length} models listed in ${latencyMs}ms). Note: Gemini Developer API does not return Google Cloud Project IDs automatically—set Project ID manually if keys share one GCP project.`,
    };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const classified = classifyGeminiError(err);
    const updated = await db.updateGeminiKey(organizationId, keyId, {
      status: classified.status === 'rate_limited' ? 'rate_limited' : 'error',
      last_error: classified.message.slice(0, 500),
      last_tested_at: now,
    });

    await db.logGeminiUsage({
      organization_id: organizationId,
      key_id: key.id,
      key_name: key.name,
      google_cloud_project: key.google_cloud_project,
      agent_slug: 'system_test',
      model: 'models.list',
      operation: 'key_test',
      status: classified.status,
      http_status: classified.httpStatus,
      latency_ms: latencyMs,
      error_message: classified.message,
    });

    const rateLimits = await db.listRateLimits(organizationId);
    return {
      ok: false,
      key: toSafeGeminiKey(updated || key, rateLimits),
      supportedModels: updated?.supported_models || [],
      projectDetected: Boolean(key.google_cloud_project.trim()),
      message: classified.message,
    };
  }
}

export async function verifyAgentModels(
  organizationId: string,
  agentId: string,
  preferredModel: string,
  fallbackModel?: string
): Promise<{
  ok: boolean;
  checkedWithKeyName: string;
  checkedAt: string;
  primary: {
    model: string;
    available: boolean;
    displayName?: string;
    inputTokenLimit?: number;
    outputTokenLimit?: number;
    error?: string;
  };
  fallback?: {
    model: string;
    available: boolean;
    displayName?: string;
    error?: string;
  };
}> {
  const agents = await db.listAgentsWithConfigs(organizationId);
  const agent = agents.find((a) => a.id === agentId);
  if (!agent) throw new Error('Agent not found.');

  if (!ALLOWED_MODELS.has(preferredModel)) {
    throw new Error(`Model '${preferredModel}' is not an allowed active Gemini model.`);
  }

  const fb = fallbackModel && fallbackModel !== 'none' ? fallbackModel : '';
  if (fb && !ALLOWED_MODELS.has(fb)) {
    throw new Error(`Fallback model '${fb}' is not an allowed active Gemini model.`);
  }

  const ws = await db.getWorkspaceAiSettings(organizationId);
  const { eligible, allConfiguredCount } = await resolveCandidates(organizationId, {
    model: preferredModel,
    aiMode: ws.ai_mode,
    keyPoolMode: agent.config.key_pool_mode,
    assignedKeyIds: agent.config.assigned_key_ids,
  });

  if (allConfiguredCount === 0 || eligible.length === 0) {
    throw new Error('No eligible enabled Gemini API key is available to verify model availability.');
  }

  const candidate = eligible[0];
  const ai = createGenAiClient(candidate.apiKey);
  const checkedAt = new Date().toISOString();

  const checkOne = async (modelName: string) => {
    const started = Date.now();
    try {
      const info = await ai.models.get({ model: modelName });
      await db.logGeminiUsage({
        organization_id: organizationId,
        key_id: candidate.id,
        key_name: candidate.name,
        google_cloud_project: candidate.googleCloudProject,
        agent_slug: agent.slug,
        model: modelName,
        operation: 'models.get',
        status: 'success',
        http_status: 200,
        latency_ms: Date.now() - started,
        error_message: '',
      });
      return {
        model: modelName,
        available: true,
        displayName: info.displayName || modelName,
        inputTokenLimit: info.inputTokenLimit,
        outputTokenLimit: info.outputTokenLimit,
      };
    } catch (err) {
      const classified = classifyGeminiError(err);
      await db.logGeminiUsage({
        organization_id: organizationId,
        key_id: candidate.id,
        key_name: candidate.name,
        google_cloud_project: candidate.googleCloudProject,
        agent_slug: agent.slug,
        model: modelName,
        operation: 'models.get',
        status: classified.status,
        http_status: classified.httpStatus,
        latency_ms: Date.now() - started,
        error_message: classified.message,
      });
      return {
        model: modelName,
        available: false,
        error: classified.message,
      };
    }
  };

  const primary = await checkOne(preferredModel);
  const fallback = fb && fb !== preferredModel ? await checkOne(fb) : undefined;
  const ok = primary.available && (!fallback || fallback.available);
  const checkStatus = primary.available
    ? fallback && !fallback.available
      ? `primary_verified_fallback_error`
      : 'verified'
    : `unavailable: ${primary.error?.slice(0, 120) || 'check failed'}`;

  await db.updateAgentConfig(organizationId, agentId, {
    last_model_check_status: checkStatus,
    last_model_checked_at: checkedAt,
    updated_by: 'model_verifier',
  });

  return {
    ok,
    checkedWithKeyName: candidate.name,
    checkedAt,
    primary,
    ...(fallback ? { fallback } : {}),
  };
}

function mapThinkingLevel(level: string | undefined, model: string): ThinkingLevel | undefined {
  if (model === 'gemini-3.1-flash-lite') return undefined;
  if (level === 'HIGH') return ThinkingLevel.HIGH;
  if (level === 'MEDIUM') return ThinkingLevel.MEDIUM;
  return ThinkingLevel.LOW;
}

function buildGenerateParams(
  params: Parameters<GoogleGenAI['models']['generateContent']>[0],
  activeModel: string,
  thinkingLevel: string | undefined,
  limits?: { maxOutputTokens?: number; timeoutMs?: number }
): Parameters<GoogleGenAI['models']['generateContent']>[0] {
  const cleanConfig: Record<string, unknown> = params.config ? { ...params.config } : {};
  const mappedThinking = mapThinkingLevel(thinkingLevel, activeModel);
  if (mappedThinking) {
    cleanConfig.thinkingConfig = { thinkingLevel: mappedThinking };
  } else if ('thinkingConfig' in cleanConfig) {
    delete cleanConfig.thinkingConfig;
  }
  if (limits?.maxOutputTokens && !cleanConfig.maxOutputTokens) {
    cleanConfig.maxOutputTokens = Math.min(8192, Math.max(256, limits.maxOutputTokens));
  }
  cleanConfig.abortSignal = AbortSignal.timeout(Math.max(5000, Math.min(60000, limits?.timeoutMs ?? 28000)));
  return {
    ...params,
    model: activeModel,
    config: cleanConfig as Parameters<GoogleGenAI['models']['generateContent']>[0]['config'],
  };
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

export async function embedText(
  text: string,
  organizationId?: string,
  opts?: { userId?: string | null; skipCreditCharge?: boolean }
): Promise<number[]> {
  if (organizationId) {
    return withManagedOperationBilling(
      organizationId,
      {
        userId: opts?.userId,
        creditOperation: 'knowledge_embedding',
        skipCreditCharge: opts?.skipCreditCharge,
      },
      async ({ aiMode, platformCfg }) => {
        const slicedText = text.slice(0, Math.min(8000, platformCfg.max_input_chars));
        const vector = await executeGeminiWithRotation({
          organizationId,
          aiMode,
          agentSlug: 'knowledge_embedding',
          primaryModel: 'gemini-embedding-2',
          fallbackModel: '',
          maxRetries: platformCfg.max_retries,
          retryBackoffMs: 1000,
          operation: 'embedContent',
          fn: async (ai, activeModel) => {
            const result = await ai.models.embedContent({
              model: activeModel,
              contents: slicedText,
              config: {
                outputDimensionality: 768,
              },
            });
            const values = result.embeddings?.[0]?.values || [];
            if (values.length === 0) {
              throw new Error('Embedding model returned empty vector.');
            }
            return normalizeVector768(values);
          },
        });
        const estIn = Math.ceil(slicedText.length / 4);
        return {
          data: vector,
          modelUsed: 'gemini-embedding-2',
          agentSlug: 'knowledge_embedding',
          inputTokens: estIn,
          outputTokens: 0,
          totalTokens: estIn,
        };
      }
    );
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in environment secrets.');
  }
  const ai = createGenAiClient(apiKey);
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

export async function indexKnowledgeEntry(
  organizationId: string,
  knowledgeId: string,
  opts?: { userId?: string | null }
): Promise<number> {
  const entries = await db.listKnowledge(organizationId);
  const entry = entries.find((e) => e.id === knowledgeId);
  if (!entry) throw new Error('Knowledge entry not found.');

  const chunks = chunkText(`${entry.title}\nCategory: ${entry.category}\n\n${entry.content}`);

  return withManagedOperationBilling(
    organizationId,
    {
      userId: opts?.userId,
      creditOperation: 'knowledge_embedding',
    },
    async () => {
      const embeddedChunks: Array<{ chunk_index: number; chunk_text: string; embedding: number[] }> = [];
      let totalChars = 0;

      for (let i = 0; i < chunks.length; i++) {
        totalChars += chunks[i].length;
        const vector = await embedText(chunks[i], organizationId, {
          userId: opts?.userId,
          skipCreditCharge: true,
        });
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

      const estIn = Math.ceil(totalChars / 4);
      return {
        data: embeddedChunks.length,
        modelUsed: 'gemini-embedding-2',
        agentSlug: 'knowledge_embedding',
        inputTokens: estIn,
        outputTokens: 0,
        totalTokens: estIn,
      };
    }
  );
}

export async function retrieveRelevantKnowledge(
  organizationId: string,
  query: string,
  topK = 4,
  opts?: { userId?: string | null; skipCreditCharge?: boolean }
): Promise<Array<{ chunk_text: string; similarity: number }>> {
  const queryVec = await embedText(query, organizationId, {
    userId: opts?.userId,
    skipCreditCharge: opts?.skipCreditCharge,
  });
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

async function getAgentRuntime(
  organizationId: string,
  slug: AgentSlug,
  workspacePreferredModel?: string,
  aiMode?: AiUsageMode
) {
  const rec = await db.getAgentConfigBySlug(organizationId, slug);
  if (!rec) {
    throw new Error(`AI agent '${slug}' configuration missing.`);
  }
  if (!rec.agent.is_enabled) {
    throw new Error(`AI agent '${rec.agent.name}' is currently disabled in AI Agent Studio.`);
  }
  const baseModel = sanitizeModelName(rec.config.model);
  const effectiveModel =
    aiMode === 'managed' &&
    workspacePreferredModel &&
    ALLOWED_MODELS.has(workspacePreferredModel) &&
    rec.config.model === 'gemini-4-hydrogen'
      ? workspacePreferredModel
      : baseModel;
  return {
    model: effectiveModel,
    fallbackModel: sanitizeFallbackModel(rec.config.fallback_model),
    keyPoolMode: rec.config.key_pool_mode,
    assignedKeyIds: rec.config.assigned_key_ids,
    maxRetries: rec.config.max_retries,
    retryBackoffMs: rec.config.retry_backoff_ms,
    systemInstruction: rec.config.system_instructions,
    thinkingLevel: rec.config.thinking_level,
  };
}

export async function runResearchAnalysis(
  organizationId: string,
  lead: Lead,
  sourceUrls: string[],
  extractedMarkdown: string,
  opts?: { userId?: string | null }
): Promise<Omit<LeadResearch, 'id' | 'organization_id' | 'lead_id' | 'created_at' | 'updated_at'>> {
  return withManagedOperationBilling(
    organizationId,
    {
      userId: opts?.userId,
      creditOperation: 'deep_research',
    },
    async ({ aiMode, wsSettings, platformCfg }) => {
      const runtime = await getAgentRuntime(organizationId, 'research', wsSettings.preferred_model, aiMode);
      const boundedMarkdown = extractedMarkdown.slice(0, Math.min(28000, platformCfg.max_input_chars));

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
${boundedMarkdown}`;

      const response = await executeGeminiWithRotation({
        organizationId,
        aiMode,
        agentSlug: 'research',
        primaryModel: runtime.model,
        fallbackModel: runtime.fallbackModel,
        keyPoolMode: runtime.keyPoolMode,
        assignedKeyIds: runtime.assignedKeyIds,
        maxRetries: runtime.maxRetries,
        retryBackoffMs: runtime.retryBackoffMs,
        operation: 'research_analysis',
        fn: (ai, activeModel) =>
          ai.models.generateContent(
            buildGenerateParams(
              {
                model: activeModel,
                contents: prompt,
                config: {
                  systemInstruction: runtime.systemInstruction,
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
              },
              activeModel,
              runtime.thinkingLevel,
              { maxOutputTokens: platformCfg.max_output_tokens, timeoutMs: platformCfg.request_timeout_ms }
            )
          ),
      });

      const rawText = (response.text || '').trim();
      const parsed = JSON.parse(rawText || '{}') as Record<string, unknown>;
      const companyOverview = String(parsed.company_overview || '').trim();
      if (!companyOverview) {
        throw new Error('Research agent returned empty analysis.');
      }

      const recFramework: VariantCode =
        parsed.recommended_framework === 'B' || parsed.recommended_framework === 'C'
          ? parsed.recommended_framework
          : 'A';

      const usage = extractUsageMetadata(response, prompt.length, rawText.length);
      return {
        data: {
          company_overview: companyOverview,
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
        },
        modelUsed: runtime.model,
        agentSlug: 'research',
        ...usage,
      };
    }
  );
}

export async function generateQuickEmailDraft(
  organizationId: string,
  input: {
    lead: Lead;
    research: LeadResearch | null;
    campaign: Campaign;
    step: EmailSequenceStep;
    previousEmails: Array<{ step_number: number; subject: string; body: string }>;
  },
  opts?: { userId?: string | null }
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
  return withManagedOperationBilling(
    organizationId,
    {
      userId: opts?.userId,
      creditOperation: 'quick_email',
    },
    async ({ aiMode, wsSettings, platformCfg }) => {
      const copyRuntime = await getAgentRuntime(organizationId, 'copywriter', wsSettings.preferred_model, aiMode);
      const recFramework: VariantCode = input.research?.recommended_framework || 'A';

      const prompt = `Write 1 focused, high-converting cold email for Step ${input.step.step_number} of 4 using Variant ${recFramework}.
PROSPECT:
- First Name: ${input.lead.first_name || 'there'}
- Last Name: ${input.lead.last_name}
- Company: ${input.lead.company_name || 'your team'}
- Industry: ${input.lead.industry || 'Home Services'}
- Location: ${input.lead.location || input.lead.country}
- Website: ${input.lead.website || 'Not provided'}

RESEARCH SUMMARY:
${input.research ? `${input.research.company_overview}\nBottlenecks: ${input.research.bottleneck_hypotheses.slice(0, 2).join(' | ')}` : 'General trade context only — do not claim to have read their site.'}

CAMPAIGN:
- Services: ${input.campaign.selected_services.join(', ')}
- Guidance: ${input.step.angle_guidance}
${input.previousEmails.length > 0 ? `Previous Step Subject: ${input.previousEmails[input.previousEmails.length - 1].subject}` : ''}

Constraints: 50-95 words, owner-to-owner tone, problem-first, no word "AI", no video offer, no bullet lists, mobile-safe subject line (30-48 chars, no fake Re: on Step 1).`;

      const boundedPrompt = prompt.slice(0, platformCfg.max_input_chars);
      const res = await executeGeminiWithRotation({
        organizationId,
        aiMode,
        agentSlug: 'copywriter',
        primaryModel: copyRuntime.model,
        fallbackModel: copyRuntime.fallbackModel,
        keyPoolMode: copyRuntime.keyPoolMode,
        assignedKeyIds: copyRuntime.assignedKeyIds,
        maxRetries: copyRuntime.maxRetries,
        retryBackoffMs: copyRuntime.retryBackoffMs,
        operation: 'generate_quick_email',
        fn: (ai, activeModel) =>
          ai.models.generateContent(
            buildGenerateParams(
              {
                model: activeModel,
                contents: boundedPrompt,
                config: {
                  systemInstruction: copyRuntime.systemInstruction,
                  responseMimeType: 'application/json',
                  responseSchema: {
                    type: Type.OBJECT,
                    properties: {
                      angle_name: { type: Type.STRING },
                      subject: { type: Type.STRING },
                      body: { type: Type.STRING },
                    },
                    required: ['angle_name', 'subject', 'body'],
                  },
                },
              },
              activeModel,
              copyRuntime.thinkingLevel,
              { maxOutputTokens: Math.min(1024, platformCfg.max_output_tokens), timeoutMs: platformCfg.request_timeout_ms }
            )
          ),
      });

      const rawText = (res.text || '').trim();
      const parsed = JSON.parse(rawText || '{}') as {
        angle_name?: string;
        subject?: string;
        body?: string;
      };
      if (!parsed.subject?.trim() || !parsed.body?.trim()) {
        throw new Error('Copywriter agent failed to generate quick email draft.');
      }

      const usage = extractUsageMetadata(res, boundedPrompt.length, rawText.length);
      return {
        data: [
          {
            variation_index: 1,
            variant_code: recFramework,
            angle_name: parsed.angle_name?.trim() || `Quick Draft (${recFramework})`,
            subject: parsed.subject.trim(),
            body: parsed.body.trim(),
            score: 88,
            evaluation_notes: 'Quick Email mode — 1 credit lightweight personalized draft.',
            is_selected: true,
          },
        ],
        modelUsed: copyRuntime.model,
        agentSlug: 'copywriter',
        ...usage,
      };
    }
  );
}

export async function generateAndScoreVariations(
  organizationId: string,
  input: {
    lead: Lead;
    research: LeadResearch | null;
    campaign: Campaign;
    step: EmailSequenceStep;
    previousEmails: Array<{ step_number: number; subject: string; body: string }>;
  },
  opts?: { userId?: string | null }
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
  const creditOperation: AiOperationType =
    input.step.step_number > 1 ? 'followup_sequence' : 'three_variations';

  return withManagedOperationBilling(
    organizationId,
    {
      userId: opts?.userId,
      creditOperation,
    },
    async ({ aiMode, wsSettings, platformCfg }) => {
      const copyRuntime = await getAgentRuntime(organizationId, 'copywriter', wsSettings.preferred_model, aiMode);
      const qcRuntime = await getAgentRuntime(organizationId, 'quality_control', wsSettings.preferred_model, aiMode);

      const knowledgeQuery = `${input.lead.industry} ${input.campaign.selected_services.join(' ')} ${input.research?.main_services.join(' ') || ''} ${input.step.angle_guidance}`;
      let knowledgeChunks: Array<{ chunk_text: string; similarity: number }> = [];
      try {
        knowledgeChunks = await retrieveRelevantKnowledge(organizationId, knowledgeQuery, 5, {
          userId: opts?.userId,
          skipCreditCharge: true,
        });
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

      const copyPrompt = `Write 3 distinct, high-converting A/B/C cold email variations for Step ${input.step.step_number} of 4.
Variation 1 MUST have variant_code="A" (Hyper-Personalized Research + Bottleneck Audit: personal opening, specific operational/website problem, real verified data/observations when available, why it matters, natural GLIDE Media intro, simple "you focus on jobs, we handle calls/follow-up" model, low-pressure CTA).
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
- ${input.step.angle_guidance}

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

Strict Copy & Subject Line Constraints:
- NEVER write an email simply to promote GLIDE Media. Start by showing you understand the prospect's business, point out a genuine operational or website problem, explain why it costs them jobs, and naturally introduce how GLIDE Media helps—like one business owner talking to another, not a marketing agency.
- AVOID THE WORD "AI" in contractor-facing email bodies and subject lines unless explicitly requested; use plain trade terms (after-hours call answering, missed-call text-back, 24/7 receptionist coverage, live booking).
- NON-VIDEO WORKFLOW: Never offer a video, Loom, or video walkthrough. Offer a quick text example, a live test call number to try, or a simple "Let me know what you think." / "Worth a quick look?".
- 50 to 100 words per email body (under 55 words for Variant C). Plain prose paragraphs only—no HTML tags, no bullet lists, no excessive colons. Skip "Hi, my name is..." self-intros.
- Use real verified numbers/observations from research or notes when present; NEVER invent stats, competitor metrics, or fake testimonials.
- Never mention research/SEO/AI tools (Semrush, Firecrawl, Gemini, or scrapers) or generic buzzwords ("cutting-edge", "synergy", "leverage", "AI automation solutions").
- SUBJECT LINE RULES (30-50 chars max, mobile-safe, Body Line 1 MUST connect immediately to the subject):
  * On Step 1, NEVER use fake "Re:" / "Re: our thread", marketing jargon, generic greetings ("Let's connect"), fake urgency ("Urgent", "Time-sensitive"), ALL CAPS, or exclamation marks.
  * Test 3 distinct high-reply subject styles: Variant A = question about company / company + gap ("question about [Company]" or "[Company] after-hours calls"), Variant B = first-name or operational hook ("[FirstName], missed calls after 5" or "dispatch coverage at [Company]"), Variant C = ultra-short lowercase open loop ("quick question" or "after-hours calls?").`;

      const boundedCopyPrompt = copyPrompt.slice(0, platformCfg.max_input_chars);
      const copyRes = await executeGeminiWithRotation({
        organizationId,
        aiMode,
        agentSlug: 'copywriter',
        primaryModel: copyRuntime.model,
        fallbackModel: copyRuntime.fallbackModel,
        keyPoolMode: copyRuntime.keyPoolMode,
        assignedKeyIds: copyRuntime.assignedKeyIds,
        maxRetries: copyRuntime.maxRetries,
        retryBackoffMs: copyRuntime.retryBackoffMs,
        operation: 'generate_variations',
        fn: (ai, activeModel) =>
          ai.models.generateContent(
            buildGenerateParams(
              {
                model: activeModel,
                contents: boundedCopyPrompt,
                config: {
                  systemInstruction: copyRuntime.systemInstruction,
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
              },
              activeModel,
              copyRuntime.thinkingLevel,
              { maxOutputTokens: platformCfg.max_output_tokens, timeoutMs: platformCfg.request_timeout_ms }
            )
          ),
      });

      const copyRawText = (copyRes.text || '').trim();
      const copyParsed = JSON.parse(copyRawText || '{}') as {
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

      const qcPrompt = `Evaluate these 3 A/B/C email variations for ${input.lead.company_name || input.lead.email} (${input.lead.industry || 'Home Services'}).
Select the SINGLE strongest variation best suited for this specific prospect's research profile and historical performance.
Heavily PENALIZE any variation that:
- Sounds like a marketing agency pitching GLIDE Media upfront instead of an owner-to-owner problem-first note.
- Mentions "AI" unnecessarily to a traditional contractor, offers a video / "video walkthrough" instead of a live test call number or quick text example, or uses AI buzzwords / tool name-drops (Semrush, Firecrawl, Gemini).
- Uses excessive colons, structured bullet lists, invented stats/testimonials, or an aggressive meeting-demand CTA instead of a low-pressure human close ("Let me know what you think." / soft ask).
- Uses a weak, deceptive, or spammy subject line (e.g. fake "Re:" on Step 1, corporate jargon, generic "Let's connect", urgency traps, ALL CAPS, or >50 chars). Reward 2-6 word peer/company/open-loop subject lines that match Body Line 1.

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

      const boundedQcPrompt = qcPrompt.slice(0, platformCfg.max_input_chars);
      const qcRes = await executeGeminiWithRotation({
        organizationId,
        aiMode,
        agentSlug: 'quality_control',
        primaryModel: qcRuntime.model,
        fallbackModel: qcRuntime.fallbackModel,
        keyPoolMode: qcRuntime.keyPoolMode,
        assignedKeyIds: qcRuntime.assignedKeyIds,
        maxRetries: qcRuntime.maxRetries,
        retryBackoffMs: qcRuntime.retryBackoffMs,
        operation: 'quality_control_score',
        fn: (ai, activeModel) =>
          ai.models.generateContent(
            buildGenerateParams(
              {
                model: activeModel,
                contents: boundedQcPrompt,
                config: {
                  systemInstruction: qcRuntime.systemInstruction,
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
              },
              activeModel,
              qcRuntime.thinkingLevel,
              { maxOutputTokens: Math.min(1200, platformCfg.max_output_tokens), timeoutMs: platformCfg.request_timeout_ms }
            )
          ),
      });

      const qcRawText = (qcRes.text || '').trim();
      const qcParsed = JSON.parse(qcRawText || '{}') as {
        selected_variation_index?: number;
        decision_rationale?: string;
        evaluations?: Array<{ variation_index: number; score: number; evaluation_notes: string }>;
      };

      const selectedIdx = qcParsed.selected_variation_index || rawVars[0].variation_index || 1;
      const evalMap = new Map((qcParsed.evaluations || []).map((e) => [e.variation_index, e]));

      const copyUsage = extractUsageMetadata(copyRes, boundedCopyPrompt.length, copyRawText.length);
      const qcUsage = extractUsageMetadata(qcRes, boundedQcPrompt.length, qcRawText.length);

      const scored = rawVars.map((v, i) => {
        const idx = v.variation_index || i + 1;
        const fallbackCode: VariantCode = i === 1 ? 'B' : i === 2 ? 'C' : 'A';
        const vCode: VariantCode =
          v.variant_code === 'A' || v.variant_code === 'B' || v.variant_code === 'C' ? v.variant_code : fallbackCode;
        const ev = evalMap.get(idx);
        const rationalePrefix =
          idx === selectedIdx && qcParsed.decision_rationale ? `AI Auto-Pick: ${qcParsed.decision_rationale} — ` : '';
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

      return {
        data: scored,
        modelUsed: copyRuntime.model,
        agentSlug: 'copywriter',
        inputTokens: copyUsage.inputTokens + qcUsage.inputTokens,
        outputTokens: copyUsage.outputTokens + qcUsage.outputTokens,
        totalTokens: copyUsage.totalTokens + qcUsage.totalTokens,
      };
    }
  );
}

export async function classifyInboundReply(
  organizationId: string,
  input: {
    fromEmail: string;
    subject: string;
    bodyText: string;
    previousOutbound?: string;
  },
  opts?: { userId?: string | null }
): Promise<{
  classification: ReplyClassification;
  confidence: number;
  reason: string;
}> {
  return withManagedOperationBilling(
    organizationId,
    {
      userId: opts?.userId,
      creditOperation: 'reply_analysis',
    },
    async ({ aiMode, wsSettings, platformCfg }) => {
      const runtime = await getAgentRuntime(organizationId, 'reply_classifier', wsSettings.preferred_model, aiMode);
      const contents = `Classify this incoming email reply:
From: ${input.fromEmail}
Subject: ${input.subject}
Body:
${input.bodyText.slice(0, Math.min(6000, platformCfg.max_input_chars))}

Previous outbound context:
${(input.previousOutbound || 'Not available').slice(0, 1500)}`;

      const response = await executeGeminiWithRotation({
        organizationId,
        aiMode,
        agentSlug: 'reply_classifier',
        primaryModel: runtime.model,
        fallbackModel: runtime.fallbackModel,
        keyPoolMode: runtime.keyPoolMode,
        assignedKeyIds: runtime.assignedKeyIds,
        maxRetries: runtime.maxRetries,
        retryBackoffMs: runtime.retryBackoffMs,
        operation: 'classify_reply',
        fn: (ai, activeModel) =>
          ai.models.generateContent(
            buildGenerateParams(
              {
                model: activeModel,
                contents,
                config: {
                  systemInstruction: runtime.systemInstruction,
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
              },
              activeModel,
              runtime.thinkingLevel,
              { maxOutputTokens: Math.min(600, platformCfg.max_output_tokens), timeoutMs: platformCfg.request_timeout_ms }
            )
          ),
      });

      const rawText = (response.text || '').trim();
      const parsed = JSON.parse(rawText || '{}') as {
        classification?: ReplyClassification;
        confidence?: number;
        reason?: string;
      };
      const usage = extractUsageMetadata(response, contents.length, rawText.length);

      return {
        data: {
          classification: parsed.classification || 'Other',
          confidence: Math.min(100, Math.max(0, Number(parsed.confidence ?? 75))),
          reason: parsed.reason || 'Classified by Reply Classification Agent.',
        },
        modelUsed: runtime.model,
        agentSlug: 'reply_classifier',
        ...usage,
      };
    }
  );
}

export async function generateCampaignInsights(
  organizationId: string,
  metricsSnapshot: Record<string, unknown>,
  opts?: { userId?: string | null }
): Promise<{
  headline: string;
  insights: Array<{ area: string; finding: string; recommendation: string }>;
}> {
  return withManagedOperationBilling(
    organizationId,
    {
      userId: opts?.userId,
      creditOperation: 'optimizer',
    },
    async ({ aiMode, wsSettings, platformCfg }) => {
      const runtime = await getAgentRuntime(organizationId, 'optimizer', wsSettings.preferred_model, aiMode);
      const contents = `Analyze these real database outreach analytics and provide grounded optimization insights. If send volume is zero or very low, state that honestly and advise what initial setup or tests to run next—never fabricate performance trends.

DATABASE METRICS SNAPSHOT:
${JSON.stringify(metricsSnapshot, null, 2).slice(0, platformCfg.max_input_chars)}`;

      const response = await executeGeminiWithRotation({
        organizationId,
        aiMode,
        agentSlug: 'optimizer',
        primaryModel: runtime.model,
        fallbackModel: runtime.fallbackModel,
        keyPoolMode: runtime.keyPoolMode,
        assignedKeyIds: runtime.assignedKeyIds,
        maxRetries: runtime.maxRetries,
        retryBackoffMs: runtime.retryBackoffMs,
        operation: 'campaign_insights',
        fn: (ai, activeModel) =>
          ai.models.generateContent(
            buildGenerateParams(
              {
                model: activeModel,
                contents,
                config: {
                  systemInstruction: runtime.systemInstruction,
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
              },
              activeModel,
              runtime.thinkingLevel,
              { maxOutputTokens: platformCfg.max_output_tokens, timeoutMs: platformCfg.request_timeout_ms }
            )
          ),
      });

      const rawText = (response.text || '').trim();
      const parsed = JSON.parse(rawText || '{}') as {
        headline?: string;
        insights?: Array<{ area: string; finding: string; recommendation: string }>;
      };
      const usage = extractUsageMetadata(response, contents.length, rawText.length);

      return {
        data: {
          headline: parsed.headline || 'Optimization Analysis',
          insights: parsed.insights || [],
        },
        modelUsed: runtime.model,
        agentSlug: 'optimizer',
        ...usage,
      };
    }
  );
}

export async function runAutoLearnCycle(
  organizationId: string,
  opts?: { userId?: string | null }
): Promise<{
  createdCount: number;
  insights: LearningInsight[];
}> {
  return withManagedOperationBilling(
    organizationId,
    {
      userId: opts?.userId,
      creditOperation: 'optimizer',
    },
    async ({ aiMode, wsSettings, platformCfg }) => {
      const runtime = await getAgentRuntime(organizationId, 'optimizer', wsSettings.preferred_model, aiMode);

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

      const contents = `Perform an Auto-Learning audit of GLIDE AI outreach outcomes to derive concrete copywriting rules and mistake-prevention guardrails.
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

Output 2 to 3 crisp, actionable rules.`.slice(0, platformCfg.max_input_chars);

      const response = await executeGeminiWithRotation({
        organizationId,
        aiMode,
        agentSlug: 'optimizer',
        primaryModel: runtime.model,
        fallbackModel: runtime.fallbackModel,
        keyPoolMode: runtime.keyPoolMode,
        assignedKeyIds: runtime.assignedKeyIds,
        maxRetries: runtime.maxRetries,
        retryBackoffMs: runtime.retryBackoffMs,
        operation: 'auto_learn_cycle',
        fn: (ai, activeModel) =>
          ai.models.generateContent(
            buildGenerateParams(
              {
                model: activeModel,
                contents,
                config: {
                  systemInstruction: runtime.systemInstruction,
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
              },
              activeModel,
              runtime.thinkingLevel,
              { maxOutputTokens: platformCfg.max_output_tokens, timeoutMs: platformCfg.request_timeout_ms }
            )
          ),
      });

      const rawText = (response.text || '').trim();
      const parsed = JSON.parse(rawText || '{}') as {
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
      const usage = extractUsageMetadata(response, contents.length, rawText.length);

      return {
        data: { createdCount, insights },
        modelUsed: runtime.model,
        agentSlug: 'optimizer',
        ...usage,
      };
    }
  );
}

export async function testAgentPrompt(input: {
  organizationId: string;
  userId?: string | null;
  agentId?: string;
  agentSlug?: UsageAgentSlug;
  model: string;
  fallbackModel?: string;
  keyPoolMode?: AgentKeyPoolMode;
  assignedKeyIds?: string[];
  maxRetries?: number;
  retryBackoffMs?: number;
  systemInstructions: string;
  thinkingLevel: string;
  testInput: string;
}): Promise<string> {
  return withManagedOperationBilling(
    input.organizationId,
    {
      userId: input.userId,
      creditOperation: 'assistant',
    },
    async ({ aiMode, wsSettings, platformCfg }) => {
      const requestedModel = sanitizeModelName(input.model);
      const model =
        aiMode === 'managed' &&
        wsSettings.preferred_model &&
        ALLOWED_MODELS.has(wsSettings.preferred_model) &&
        requestedModel === 'gemini-4-hydrogen'
          ? wsSettings.preferred_model
          : requestedModel;
      const fallbackModel = sanitizeFallbackModel(input.fallbackModel);

      let poolMode = input.keyPoolMode;
      let assignedIds = input.assignedKeyIds;
      let maxRetries = input.maxRetries;
      let retryBackoffMs = input.retryBackoffMs;
      let slug: UsageAgentSlug = input.agentSlug || 'system_test';

      if (input.agentId) {
        const agents = await db.listAgentsWithConfigs(input.organizationId);
        const found = agents.find((a) => a.id === input.agentId);
        if (found) {
          slug = found.slug;
          poolMode = poolMode ?? found.config.key_pool_mode;
          assignedIds = assignedIds ?? found.config.assigned_key_ids;
          maxRetries = maxRetries ?? found.config.max_retries;
          retryBackoffMs = retryBackoffMs ?? found.config.retry_backoff_ms;
        }
      }

      const boundedInput = input.testInput.slice(0, platformCfg.max_input_chars);
      const response = await executeGeminiWithRotation({
        organizationId: input.organizationId,
        aiMode,
        agentSlug: slug,
        primaryModel: model,
        fallbackModel,
        keyPoolMode: poolMode,
        assignedKeyIds: assignedIds,
        maxRetries,
        retryBackoffMs,
        operation: 'agent_sandbox_test',
        fn: (ai, activeModel) =>
          ai.models.generateContent(
            buildGenerateParams(
              {
                model: activeModel,
                contents: boundedInput,
                config: {
                  systemInstruction: input.systemInstructions,
                },
              },
              activeModel,
              input.thinkingLevel,
              { maxOutputTokens: Math.min(1500, platformCfg.max_output_tokens), timeoutMs: platformCfg.request_timeout_ms }
            )
          ),
      });

      const outText = response.text || '';
      const usage = extractUsageMetadata(response, boundedInput.length, outText.length);
      return {
        data: outText,
        modelUsed: model,
        agentSlug: slug,
        ...usage,
      };
    }
  );
}
