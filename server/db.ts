import Database from 'better-sqlite3';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import fs from 'node:fs';
import path from 'node:path';
import { newId } from './crypto.ts';
import { DEFAULT_AGENTS, DEFAULT_KNOWLEDGE_ENTRIES } from './seedDefaults.ts';
import type {
  ActivityLog,
  AgentConfiguration,
  AgentKeyPoolMode,
  AgentSlug,
  AIAgent,
  AiOperationType,
  AiUsageLedgerRecord,
  AiUsageMode,
  ApplicationSettings,
  BackgroundJob,
  Campaign,
  CampaignLead,
  Conversation,
  CreditTransaction,
  EmailEvent,
  EmailSequenceStep,
  EmailVariation,
  EncryptionType,
  GeminiApiKey,
  GeminiKeyStatus,
  GeminiRateLimit,
  GeminiUsageLog,
  KnowledgeEmbedding,
  KnowledgeEntry,
  Lead,
  LeadResearch,
  LearningInsight,
  Mailbox,
  MailboxConnectionStatus,
  MailboxConnectionType,
  MailboxProviderType,
  Message,
  NotificationRecord,
  Organization,
  PlatformAiConfig,
  PlatformRole,
  PromptVersion,
  ScheduledEmail,
  SubscriptionRecord,
  SupportTicket,
  SuppressionRecord,
  UsageAgentSlug,
  User,
  UserAccountStatus,
  VariantCode,
  VariantPerformance,
  WorkspaceAiSettings,
  WorkspaceCreditBalance,
  WorkspaceRole,
  WorkspaceSummary,
} from './types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const sqlite = new Database(path.join(DATA_DIR, 'glide.db'));
sqlite.pragma('journal_mode = WAL');
sqlite.pragma('foreign_keys = ON');

// Initialize relational SQLite schema mirroring supabase/schema.sql
sqlite.exec(`
CREATE TABLE IF NOT EXISTS organizations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'admin',
  password_hash TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  last_login_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS leads (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  first_name TEXT NOT NULL DEFAULT '',
  last_name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL,
  company_name TEXT NOT NULL DEFAULT '',
  website TEXT NOT NULL DEFAULT '',
  industry TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT 'US',
  timezone TEXT NOT NULL DEFAULT 'America/New_York',
  phone TEXT NOT NULL DEFAULT '',
  custom_notes TEXT NOT NULL DEFAULT '',
  research_status TEXT NOT NULL DEFAULT 'pending',
  outreach_status TEXT NOT NULL DEFAULT 'new',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (organization_id, email)
);

CREATE TABLE IF NOT EXISTS lead_research (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  lead_id TEXT NOT NULL UNIQUE REFERENCES leads(id) ON DELETE CASCADE,
  company_overview TEXT NOT NULL DEFAULT '',
  main_services TEXT NOT NULL DEFAULT '[]',
  target_audience TEXT NOT NULL DEFAULT '',
  business_positioning TEXT NOT NULL DEFAULT '',
  website_observations TEXT NOT NULL DEFAULT '[]',
  operational_challenges TEXT NOT NULL DEFAULT '[]',
  bottleneck_hypotheses TEXT NOT NULL DEFAULT '[]',
  opportunities TEXT NOT NULL DEFAULT '[]',
  personalization_angles TEXT NOT NULL DEFAULT '[]',
  recommended_framework TEXT NOT NULL DEFAULT 'A',
  recommended_reason TEXT NOT NULL DEFAULT '',
  verified_facts TEXT NOT NULL DEFAULT '[]',
  unknown_fields TEXT NOT NULL DEFAULT '[]',
  confidence_score INTEGER NOT NULL DEFAULT 0,
  source_urls TEXT NOT NULL DEFAULT '[]',
  raw_markdown TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS mailboxes (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  smtp_host TEXT NOT NULL DEFAULT 'mail.spacemail.com',
  smtp_port INTEGER NOT NULL DEFAULT 465,
  smtp_user TEXT NOT NULL,
  smtp_pass_enc TEXT NOT NULL,
  imap_host TEXT NOT NULL DEFAULT 'mail.spacemail.com',
  imap_port INTEGER NOT NULL DEFAULT 993,
  imap_user TEXT NOT NULL,
  imap_pass_enc TEXT NOT NULL,
  daily_limit INTEGER NOT NULL DEFAULT 30,
  sent_today INTEGER NOT NULL DEFAULT 0,
  total_sent INTEGER NOT NULL DEFAULT 0,
  last_reset_date TEXT NOT NULL,
  is_enabled INTEGER NOT NULL DEFAULT 1,
  health_status TEXT NOT NULL DEFAULT 'unverified',
  last_checked_at TEXT,
  last_error TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (organization_id, email)
);

CREATE TABLE IF NOT EXISTS campaigns (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  target_audience TEXT NOT NULL DEFAULT '',
  selected_services TEXT NOT NULL DEFAULT '[]',
  daily_limit INTEGER NOT NULL DEFAULT 50,
  sending_days TEXT NOT NULL DEFAULT '["Mon","Tue","Wed","Thu","Fri"]',
  start_time TEXT NOT NULL DEFAULT '08:30',
  end_time TEXT NOT NULL DEFAULT '17:00',
  timezone TEXT NOT NULL DEFAULT 'America/New_York',
  mailbox_ids TEXT NOT NULL DEFAULT '[]',
  track_opens INTEGER NOT NULL DEFAULT 0,
  auto_reply_policy TEXT NOT NULL DEFAULT 'manual_approval',
  ab_testing_mode TEXT NOT NULL DEFAULT 'auto_ai_decide',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS email_sequences (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  step_number INTEGER NOT NULL,
  delay_days INTEGER NOT NULL DEFAULT 0,
  subject_guidance TEXT NOT NULL DEFAULT '',
  angle_guidance TEXT NOT NULL DEFAULT '',
  UNIQUE (campaign_id, step_number)
);

CREATE TABLE IF NOT EXISTS campaign_leads (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  lead_id TEXT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  current_step INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'queued',
  assigned_mailbox_id TEXT,
  next_send_at TEXT,
  last_sent_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (campaign_id, lead_id)
);

CREATE TABLE IF NOT EXISTS email_variations (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  campaign_lead_id TEXT NOT NULL REFERENCES campaign_leads(id) ON DELETE CASCADE,
  step_number INTEGER NOT NULL,
  variation_index INTEGER NOT NULL,
  variant_code TEXT NOT NULL DEFAULT 'A',
  angle_name TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  score INTEGER NOT NULL DEFAULT 0,
  evaluation_notes TEXT NOT NULL DEFAULT '',
  is_selected INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  UNIQUE (campaign_lead_id, step_number, variation_index)
);

CREATE TABLE IF NOT EXISTS scheduled_emails (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  campaign_lead_id TEXT NOT NULL REFERENCES campaign_leads(id) ON DELETE CASCADE,
  lead_id TEXT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  mailbox_id TEXT,
  step_number INTEGER NOT NULL,
  variant_code TEXT NOT NULL DEFAULT 'A',
  framework_name TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  scheduled_for_utc TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  idempotency_key TEXT NOT NULL UNIQUE,
  unsubscribe_token TEXT NOT NULL UNIQUE,
  retry_count INTEGER NOT NULL DEFAULT 0,
  next_retry_at TEXT,
  last_error TEXT NOT NULL DEFAULT '',
  message_id TEXT NOT NULL DEFAULT '',
  sent_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS email_events (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  scheduled_email_id TEXT,
  campaign_id TEXT,
  lead_id TEXT,
  mailbox_id TEXT,
  event_type TEXT NOT NULL,
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  lead_id TEXT,
  campaign_id TEXT,
  mailbox_id TEXT,
  prospect_email TEXT NOT NULL,
  prospect_name TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT '',
  classification TEXT NOT NULL DEFAULT 'Other',
  classification_confidence INTEGER NOT NULL DEFAULT 0,
  classification_reason TEXT NOT NULL DEFAULT '',
  is_read INTEGER NOT NULL DEFAULT 0,
  is_archived INTEGER NOT NULL DEFAULT 0,
  last_message_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  direction TEXT NOT NULL,
  from_email TEXT NOT NULL,
  to_email TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '',
  body_text TEXT NOT NULL DEFAULT '',
  body_html TEXT NOT NULL DEFAULT '',
  message_id TEXT NOT NULL UNIQUE,
  in_reply_to TEXT NOT NULL DEFAULT '',
  received_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS suppression_records (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'global',
  campaign_id TEXT,
  reason TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'system',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS knowledge_base (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'services',
  content TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'indexed',
  chunk_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS knowledge_embeddings (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  knowledge_id TEXT NOT NULL REFERENCES knowledge_base(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL DEFAULT 0,
  chunk_text TEXT NOT NULL,
  embedding TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_agents (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  is_enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  UNIQUE (organization_id, slug)
);

CREATE TABLE IF NOT EXISTS agent_configurations (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  agent_id TEXT NOT NULL UNIQUE REFERENCES ai_agents(id) ON DELETE CASCADE,
  model TEXT NOT NULL DEFAULT 'gemini-4-hydrogen',
  system_instructions TEXT NOT NULL,
  temperature REAL NOT NULL DEFAULT 0.4,
  thinking_level TEXT NOT NULL DEFAULT 'LOW',
  active_version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS prompt_versions (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  agent_id TEXT NOT NULL REFERENCES ai_agents(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  model TEXT NOT NULL,
  system_instructions TEXT NOT NULL,
  temperature REAL NOT NULL DEFAULT 0.4,
  change_note TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL DEFAULT 'system',
  created_at TEXT NOT NULL,
  UNIQUE (agent_id, version_number)
);

CREATE TABLE IF NOT EXISTS background_jobs (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  job_type TEXT NOT NULL,
  payload TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  run_at TEXT NOT NULL,
  locked_at TEXT,
  last_error TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS activity_logs (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  actor_id TEXT,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  summary TEXT NOT NULL,
  level TEXT NOT NULL DEFAULT 'info',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  is_read INTEGER NOT NULL DEFAULT 0,
  sent_to_discord INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS application_settings (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL UNIQUE REFERENCES organizations(id) ON DELETE CASCADE,
  firecrawl_key_enc TEXT NOT NULL DEFAULT '',
  discord_webhook_enc TEXT NOT NULL DEFAULT '',
  default_timezone TEXT NOT NULL DEFAULT 'America/New_York',
  default_daily_limit INTEGER NOT NULL DEFAULT 40,
  sending_window_start TEXT NOT NULL DEFAULT '08:30',
  sending_window_end TEXT NOT NULL DEFAULT '17:00',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS runtime_integration_config (
  id TEXT PRIMARY KEY,
  supabase_url TEXT NOT NULL DEFAULT '',
  supabase_secret_enc TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS learning_insights (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  insight_type TEXT NOT NULL,
  framework_code TEXT NOT NULL DEFAULT 'ALL',
  title TEXT NOT NULL,
  rule_text TEXT NOT NULL,
  evidence_summary TEXT NOT NULL DEFAULT '',
  confidence INTEGER NOT NULL DEFAULT 75,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS gemini_api_keys (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  key_enc TEXT NOT NULL,
  key_fingerprint TEXT NOT NULL,
  key_hint TEXT NOT NULL,
  google_cloud_project TEXT NOT NULL DEFAULT '',
  is_enabled INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'untested',
  supported_models TEXT NOT NULL DEFAULT '[]',
  last_error TEXT NOT NULL DEFAULT '',
  last_tested_at TEXT,
  request_count INTEGER NOT NULL DEFAULT 0,
  success_count INTEGER NOT NULL DEFAULT 0,
  error_count INTEGER NOT NULL DEFAULT 0,
  rate_limit_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (organization_id, key_fingerprint)
);

CREATE TABLE IF NOT EXISTS gemini_rate_limits (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  project_scope TEXT NOT NULL,
  model TEXT NOT NULL,
  cooldown_until TEXT,
  consecutive_errors INTEGER NOT NULL DEFAULT 0,
  last_status_code INTEGER,
  last_error TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  UNIQUE (organization_id, project_scope, model)
);

CREATE TABLE IF NOT EXISTS gemini_usage_logs (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  key_id TEXT,
  key_name TEXT NOT NULL,
  google_cloud_project TEXT NOT NULL DEFAULT '',
  agent_slug TEXT NOT NULL,
  model TEXT NOT NULL,
  operation TEXT NOT NULL DEFAULT 'generateContent',
  status TEXT NOT NULL,
  http_status INTEGER,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  error_message TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS workspace_memberships (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'workspace_owner',
  created_at TEXT NOT NULL,
  UNIQUE (workspace_id, user_id)
);

CREATE TABLE IF NOT EXISTS email_verification_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS oauth_states (
  id TEXT PRIMARY KEY,
  state_hash TEXT NOT NULL UNIQUE,
  provider TEXT NOT NULL,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  redirect_uri TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL UNIQUE REFERENCES organizations(id) ON DELETE CASCADE,
  plan_tier TEXT NOT NULL DEFAULT 'byok_preview',
  status TEXT NOT NULL DEFAULT 'active',
  monthly_price_cents INTEGER NOT NULL DEFAULT 0,
  lead_limit INTEGER NOT NULL DEFAULT 10000,
  mailbox_limit INTEGER NOT NULL DEFAULT 25,
  daily_email_limit INTEGER NOT NULL DEFAULT 1000,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS support_tickets (
  id TEXT PRIMARY KEY,
  organization_id TEXT,
  user_id TEXT,
  ticket_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  company TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT 'General Inquiry',
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  admin_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS platform_ai_config (
  id TEXT PRIMARY KEY,
  managed_ai_enabled INTEGER NOT NULL DEFAULT 1,
  default_model TEXT NOT NULL DEFAULT 'gemini-4-hydrogen',
  default_monthly_credits INTEGER NOT NULL DEFAULT 150,
  default_daily_credit_limit INTEGER NOT NULL DEFAULT 50,
  global_daily_usd_cap_cents INTEGER NOT NULL DEFAULT 300,
  global_monthly_usd_cap_cents INTEGER NOT NULL DEFAULT 1500,
  max_output_tokens INTEGER NOT NULL DEFAULT 2048,
  max_input_chars INTEGER NOT NULL DEFAULT 32000,
  request_timeout_ms INTEGER NOT NULL DEFAULT 28000,
  max_retries INTEGER NOT NULL DEFAULT 2,
  credit_costs TEXT NOT NULL DEFAULT '{"quick_email":1,"three_variations":2,"followup_sequence":2,"deep_research":3,"reply_analysis":1,"knowledge_embedding":1,"optimizer":1,"assistant":1}',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS workspace_ai_settings (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL UNIQUE REFERENCES organizations(id) ON DELETE CASCADE,
  ai_mode TEXT NOT NULL DEFAULT 'managed',
  preferred_model TEXT NOT NULL DEFAULT 'gemini-4-hydrogen',
  monthly_credit_limit INTEGER NOT NULL DEFAULT 150,
  daily_credit_limit INTEGER NOT NULL DEFAULT 50,
  monthly_usd_cap_cents INTEGER NOT NULL DEFAULT 1500,
  daily_usd_cap_cents INTEGER NOT NULL DEFAULT 300,
  ai_restricted INTEGER NOT NULL DEFAULT 0,
  restriction_reason TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS workspace_credit_balances (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  period_month TEXT NOT NULL,
  allocated_credits INTEGER NOT NULL DEFAULT 150,
  bonus_credits INTEGER NOT NULL DEFAULT 0,
  used_credits INTEGER NOT NULL DEFAULT 0,
  refunded_credits INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  UNIQUE (organization_id, period_month)
);

CREATE TABLE IF NOT EXISTS credit_transactions (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id TEXT,
  period_month TEXT NOT NULL,
  tx_type TEXT NOT NULL,
  credits_delta INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  operation TEXT NOT NULL DEFAULT '',
  reference_id TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_usage_ledger (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id TEXT,
  ai_provider TEXT NOT NULL,
  ai_mode TEXT NOT NULL,
  agent_slug TEXT NOT NULL,
  model TEXT NOT NULL,
  operation TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  total_tokens INTEGER NOT NULL DEFAULT 0,
  credits_consumed INTEGER NOT NULL DEFAULT 0,
  estimated_cost_cents REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  error_message TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
`);

function ensureColumn(tableName: string, columnName: string, alterSql: string): void {
  const cols = sqlite.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === columnName)) {
    sqlite.exec(`ALTER TABLE ${tableName} ADD COLUMN ${alterSql}`);
  }
}

ensureColumn('lead_research', 'bottleneck_hypotheses', "bottleneck_hypotheses TEXT NOT NULL DEFAULT '[]'");
ensureColumn('lead_research', 'recommended_framework', "recommended_framework TEXT NOT NULL DEFAULT 'A'");
ensureColumn('lead_research', 'recommended_reason', "recommended_reason TEXT NOT NULL DEFAULT ''");
ensureColumn('campaigns', 'ab_testing_mode', "ab_testing_mode TEXT NOT NULL DEFAULT 'auto_ai_decide'");
ensureColumn('email_variations', 'variant_code', "variant_code TEXT NOT NULL DEFAULT 'A'");
ensureColumn('scheduled_emails', 'variant_code', "variant_code TEXT NOT NULL DEFAULT 'A'");
ensureColumn('scheduled_emails', 'framework_name', "framework_name TEXT NOT NULL DEFAULT ''");
ensureColumn('agent_configurations', 'fallback_model', "fallback_model TEXT NOT NULL DEFAULT 'gemini-3.1-flash-lite'");
ensureColumn('agent_configurations', 'key_pool_mode', "key_pool_mode TEXT NOT NULL DEFAULT 'all_eligible'");
ensureColumn('agent_configurations', 'assigned_key_ids', "assigned_key_ids TEXT NOT NULL DEFAULT '[]'");
ensureColumn('agent_configurations', 'max_retries', 'max_retries INTEGER NOT NULL DEFAULT 2');
ensureColumn('agent_configurations', 'retry_backoff_ms', 'retry_backoff_ms INTEGER NOT NULL DEFAULT 1200');
ensureColumn('agent_configurations', 'last_model_check_status', "last_model_check_status TEXT NOT NULL DEFAULT 'unverified'");
ensureColumn('agent_configurations', 'last_model_checked_at', 'last_model_checked_at TEXT');

// Batch 2 additive migrations (preserve existing rows cleanly)
ensureColumn('users', 'workspace_role', "workspace_role TEXT NOT NULL DEFAULT 'workspace_owner'");
ensureColumn('users', 'platform_role', "platform_role TEXT NOT NULL DEFAULT 'user'");
ensureColumn('users', 'status', "status TEXT NOT NULL DEFAULT 'active'");
ensureColumn('users', 'email_verified', 'email_verified INTEGER NOT NULL DEFAULT 0');
ensureColumn('users', 'email_verified_at', 'email_verified_at TEXT');

ensureColumn('mailboxes', 'provider', "provider TEXT NOT NULL DEFAULT 'spacemail'");
ensureColumn('mailboxes', 'connection_type', "connection_type TEXT NOT NULL DEFAULT 'smtp_imap'");
ensureColumn('mailboxes', 'connection_status', "connection_status TEXT NOT NULL DEFAULT 'connected'");
ensureColumn('mailboxes', 'smtp_encryption', "smtp_encryption TEXT NOT NULL DEFAULT 'ssl'");
ensureColumn('mailboxes', 'imap_encryption', "imap_encryption TEXT NOT NULL DEFAULT 'ssl'");
ensureColumn('mailboxes', 'encrypted_access_token', "encrypted_access_token TEXT NOT NULL DEFAULT ''");
ensureColumn('mailboxes', 'encrypted_refresh_token', "encrypted_refresh_token TEXT NOT NULL DEFAULT ''");
ensureColumn('mailboxes', 'token_expires_at', 'token_expires_at TEXT');
ensureColumn('mailboxes', 'oauth_scopes', "oauth_scopes TEXT NOT NULL DEFAULT '[]'");
ensureColumn('mailboxes', 'replies_received', 'replies_received INTEGER NOT NULL DEFAULT 0');
ensureColumn('mailboxes', 'last_sync_at', 'last_sync_at TEXT');
ensureColumn('lead_research', 'crawl_provider', "crawl_provider TEXT NOT NULL DEFAULT ''");
ensureColumn('lead_research', 'content_hash', "content_hash TEXT NOT NULL DEFAULT ''");

function syncBatch2MultiTenantBackfill(): void {
  const now = new Date().toISOString();
  const users = sqlite
    .prepare('SELECT id, organization_id, email, role, platform_role, is_active, status, created_at FROM users ORDER BY created_at ASC')
    .all() as Array<{
      id: string;
      organization_id: string;
      email: string;
      role: string;
      platform_role: string;
      is_active: number;
      status: string;
      created_at: string;
    }>;

  const hasSuperAdmin = users.some((u) => u.platform_role === 'super_admin');
  const superAdminEnv = process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase() || '';

  for (let i = 0; i < users.length; i++) {
    const u = users[i];
    const wsRole: WorkspaceRole = u.role === 'member' ? 'workspace_member' : 'workspace_owner';
    sqlite.prepare('UPDATE users SET workspace_role = ? WHERE id = ?').run(wsRole, u.id);
    if (!u.is_active && u.status === 'active') {
      sqlite.prepare("UPDATE users SET status = 'suspended' WHERE id = ?").run(u.id);
    }
    if (!hasSuperAdmin && ((superAdminEnv && u.email === superAdminEnv) || (!superAdminEnv && i === 0 && u.role === 'owner'))) {
      sqlite.prepare("UPDATE users SET platform_role = 'super_admin', email_verified = 1 WHERE id = ?").run(u.id);
    }
    sqlite
      .prepare('INSERT OR IGNORE INTO workspace_memberships (id, workspace_id, user_id, role, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(newId(), u.organization_id, u.id, wsRole, u.created_at || now);
  }

  const orgs = sqlite.prepare('SELECT id, created_at FROM organizations').all() as Array<{ id: string; created_at: string }>;
  for (const org of orgs) {
    sqlite
      .prepare(
        `INSERT OR IGNORE INTO subscriptions (id, organization_id, plan_tier, status, monthly_price_cents, lead_limit, mailbox_limit, daily_email_limit, created_at, updated_at)
         VALUES (?, ?, 'byok_preview', 'active', 0, 10000, 25, 1000, ?, ?)`
      )
      .run(newId(), org.id, org.created_at || now, now);
  }

  // Backfill provider column for legacy mailboxes based on smtp_host
  sqlite
    .prepare("UPDATE mailboxes SET provider = 'gmail_app' WHERE provider = 'spacemail' AND (smtp_host LIKE '%gmail%' OR smtp_host LIKE '%googlemail%')")
    .run();
  sqlite
    .prepare("UPDATE mailboxes SET provider = 'custom_smtp' WHERE provider = 'spacemail' AND smtp_host <> 'mail.spacemail.com'")
    .run();
}

syncBatch2MultiTenantBackfill();

function syncUpgradedDefaultsForSqlite(): void {
  const orgs = sqlite.prepare('SELECT id FROM organizations').all() as Array<{ id: string }>;
  const now = new Date().toISOString();
  for (const org of orgs) {
    for (const tmpl of DEFAULT_AGENTS) {
      const agent = sqlite
        .prepare('SELECT id FROM ai_agents WHERE organization_id = ? AND slug = ?')
        .get(org.id, tmpl.slug) as { id: string } | undefined;
      if (!agent) continue;
      const cfg = sqlite
        .prepare('SELECT id, active_version, system_instructions, thinking_level FROM agent_configurations WHERE agent_id = ?')
        .get(agent.id) as { id: string; active_version: number; system_instructions: string; thinking_level: string } | undefined;
      if (
        cfg &&
        cfg.active_version === 1 &&
        (cfg.system_instructions !== tmpl.system_instructions || cfg.thinking_level !== tmpl.thinking_level)
      ) {
        sqlite.prepare('UPDATE ai_agents SET name = ?, description = ? WHERE id = ?').run(tmpl.name, tmpl.description, agent.id);
        sqlite
          .prepare('UPDATE agent_configurations SET system_instructions = ?, thinking_level = ?, updated_at = ? WHERE id = ?')
          .run(tmpl.system_instructions, tmpl.thinking_level, now, cfg.id);
        sqlite
          .prepare('UPDATE prompt_versions SET system_instructions = ? WHERE agent_id = ? AND version_number = 1')
          .run(tmpl.system_instructions, agent.id);
      }
    }

    for (const kb of DEFAULT_KNOWLEDGE_ENTRIES) {
      const exists = sqlite
        .prepare('SELECT id, content FROM knowledge_base WHERE organization_id = ? AND title = ?')
        .get(org.id, kb.title) as { id: string; content: string } | undefined;
      if (!exists) {
        sqlite
          .prepare(
            'INSERT INTO knowledge_base (id, organization_id, title, category, content, status, chunk_count, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)'
          )
          .run(newId(), org.id, kb.title, kb.category, kb.content, 'pending', now, now);
      } else if (exists.content !== kb.content) {
        sqlite
          .prepare('UPDATE knowledge_base SET content = ?, status = ?, updated_at = ? WHERE id = ?')
          .run(kb.content, 'pending', now, exists.id);
      }
    }
  }
}

syncUpgradedDefaultsForSqlite();

function nowIso(): string {
  return new Date().toISOString();
}

function parseJson<T>(val: unknown, fallback: T): T {
  if (val === null || val === undefined) return fallback;
  if (typeof val !== 'string') return val as T;
  try {
    return JSON.parse(val) as T;
  } catch {
    return fallback;
  }
}

let supabaseClient: SupabaseClient | null = null;
let activeDriver: 'sqlite' | 'supabase' = 'sqlite';
let supabaseStatusMessage = 'Using local SQLite storage. Configure SUPABASE_URL and SUPABASE_SECRET_KEY in environment secrets and apply supabase/schema.sql to switch to cloud PostgreSQL.';

export function getDatabaseStatus(): {
  driver: 'sqlite' | 'supabase';
  supabaseConfigured: boolean;
  supabaseUrl: string;
  message: string;
} {
  const url = process.env.SUPABASE_URL?.trim() || getRuntimeSupabaseConfig().supabaseUrl;
  const hasSecret = Boolean(process.env.SUPABASE_SECRET_KEY?.trim() || getRuntimeSupabaseConfig().supabaseSecretEnc);
  return {
    driver: activeDriver,
    supabaseConfigured: Boolean(url && hasSecret),
    supabaseUrl: url ? url.replace(/\/+$/, '') : '',
    message: supabaseStatusMessage,
  };
}

function getRuntimeSupabaseConfig(): { supabaseUrl: string; supabaseSecretEnc: string } {
  const row = sqlite
    .prepare('SELECT supabase_url, supabase_secret_enc FROM runtime_integration_config WHERE id = ?')
    .get('default') as { supabase_url: string; supabase_secret_enc: string } | undefined;
  return {
    supabaseUrl: row?.supabase_url || '',
    supabaseSecretEnc: row?.supabase_secret_enc || '',
  };
}

export function saveRuntimeSupabaseConfig(supabaseUrl: string, supabaseSecretEnc: string): void {
  sqlite
    .prepare(
      `INSERT INTO runtime_integration_config (id, supabase_url, supabase_secret_enc, updated_at)
       VALUES ('default', ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         supabase_url = excluded.supabase_url,
         supabase_secret_enc = CASE WHEN excluded.supabase_secret_enc <> '' THEN excluded.supabase_secret_enc ELSE runtime_integration_config.supabase_secret_enc END,
         updated_at = excluded.updated_at`
    )
    .run(supabaseUrl.trim(), supabaseSecretEnc, nowIso());
}

export async function initSupabaseIfAvailable(decryptFn: (enc: string) => string): Promise<{
  connected: boolean;
  driver: 'sqlite' | 'supabase';
  message: string;
}> {
  const runtimeCfg = getRuntimeSupabaseConfig();
  const url = process.env.SUPABASE_URL?.trim() || runtimeCfg.supabaseUrl;
  const secret = process.env.SUPABASE_SECRET_KEY?.trim() || decryptFn(runtimeCfg.supabaseSecretEnc);

  if (!url || !secret) {
    supabaseClient = null;
    activeDriver = 'sqlite';
    supabaseStatusMessage =
      'Supabase environment variables (SUPABASE_URL, SUPABASE_SECRET_KEY) not detected. Using local persistent SQLite database.';
    return { connected: false, driver: activeDriver, message: supabaseStatusMessage };
  }

  try {
    const client = createClient(url, secret, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error } = await client.from('organizations').select('id').limit(1);
    if (error) {
      supabaseClient = null;
      activeDriver = 'sqlite';
      supabaseStatusMessage = `Supabase reachable but schema check returned: ${error.message}. Run supabase/schema.sql in Supabase SQL Editor. Currently running on local SQLite.`;
      return { connected: false, driver: activeDriver, message: supabaseStatusMessage };
    }
    supabaseClient = client;
    activeDriver = 'supabase';
    supabaseStatusMessage = 'Connected to Supabase PostgreSQL + pgvector.';
    return { connected: true, driver: activeDriver, message: supabaseStatusMessage };
  } catch (err) {
    supabaseClient = null;
    activeDriver = 'sqlite';
    supabaseStatusMessage = `Supabase connection error: ${err instanceof Error ? err.message : String(err)}. Running on local SQLite.`;
    return { connected: false, driver: activeDriver, message: supabaseStatusMessage };
  }
}

export function getSupabaseClient(): SupabaseClient | null {
  return activeDriver === 'supabase' ? supabaseClient : null;
}

function mapLeadRow(r: Record<string, unknown>): Lead {
  return {
    id: String(r.id),
    organization_id: String(r.organization_id),
    first_name: String(r.first_name || ''),
    last_name: String(r.last_name || ''),
    email: String(r.email),
    company_name: String(r.company_name || ''),
    website: String(r.website || ''),
    industry: String(r.industry || ''),
    location: String(r.location || ''),
    country: String(r.country || 'US'),
    timezone: String(r.timezone || 'America/New_York'),
    phone: String(r.phone || ''),
    custom_notes: String(r.custom_notes || ''),
    research_status: (r.research_status as Lead['research_status']) || 'pending',
    outreach_status: (r.outreach_status as Lead['outreach_status']) || 'new',
    created_at: String(r.created_at),
    updated_at: String(r.updated_at),
  };
}

function normalizeVariantCode(val: unknown, fallbackIndex = 1): VariantCode {
  if (val === 'A' || val === 'B' || val === 'C') return val;
  if (fallbackIndex === 2) return 'B';
  if (fallbackIndex === 3) return 'C';
  return 'A';
}

function mapResearchRow(r: Record<string, unknown>): LeadResearch {
  return {
    id: String(r.id),
    organization_id: String(r.organization_id),
    lead_id: String(r.lead_id),
    company_overview: String(r.company_overview || ''),
    main_services: parseJson<string[]>(r.main_services, []),
    target_audience: String(r.target_audience || ''),
    business_positioning: String(r.business_positioning || ''),
    website_observations: parseJson<string[]>(r.website_observations, []),
    operational_challenges: parseJson<string[]>(r.operational_challenges, []),
    bottleneck_hypotheses: parseJson<string[]>(r.bottleneck_hypotheses, []),
    opportunities: parseJson<string[]>(r.opportunities, []),
    personalization_angles: parseJson<string[]>(r.personalization_angles, []),
    recommended_framework: normalizeVariantCode(r.recommended_framework, 1),
    recommended_reason: String(r.recommended_reason || ''),
    verified_facts: parseJson<string[]>(r.verified_facts, []),
    unknown_fields: parseJson<string[]>(r.unknown_fields, []),
    confidence_score: Number(r.confidence_score || 0),
    source_urls: parseJson<string[]>(r.source_urls, []),
    raw_markdown: String(r.raw_markdown || ''),
    crawl_provider: String(r.crawl_provider || ''),
    content_hash: String(r.content_hash || ''),
    created_at: String(r.created_at),
    updated_at: String(r.updated_at),
  };
}

function mapUserRow(r: Record<string, unknown>, organizationName?: string): User & { organization_name: string } {
  const legacyRole = (r.role as User['role']) || 'member';
  const workspaceRole: WorkspaceRole =
    r.workspace_role === 'workspace_owner' || r.workspace_role === 'workspace_member'
      ? (r.workspace_role as WorkspaceRole)
      : legacyRole === 'member'
      ? 'workspace_member'
      : 'workspace_owner';
  const platformRole: PlatformRole = r.platform_role === 'super_admin' ? 'super_admin' : 'user';
  const isActive = Boolean(r.is_active ?? true);
  const status: UserAccountStatus =
    r.status === 'suspended' || !isActive ? 'suspended' : 'active';

  return {
    id: String(r.id),
    organization_id: String(r.organization_id),
    email: String(r.email),
    full_name: String(r.full_name || ''),
    role: legacyRole,
    workspace_role: workspaceRole,
    platform_role: platformRole,
    status,
    email_verified: Boolean(r.email_verified),
    email_verified_at: r.email_verified_at ? String(r.email_verified_at) : null,
    password_hash: String(r.password_hash || ''),
    is_active: isActive && status === 'active',
    last_login_at: r.last_login_at ? String(r.last_login_at) : null,
    created_at: String(r.created_at),
    organization_name: organizationName || String(r.organization_name || 'GLIDE Workspace'),
  };
}

function inferProviderFromHost(smtpHost: string, connType?: unknown): MailboxProviderType {
  if (connType === 'oauth2') {
    const h = (smtpHost || '').toLowerCase();
    return h.includes('microsoft') || h.includes('graph') ? 'microsoft_oauth' : 'google_oauth';
  }
  const h = (smtpHost || '').toLowerCase();
  if (h.includes('gmail') || h.includes('googlemail')) return 'gmail_app';
  if (h.includes('spacemail')) return 'spacemail';
  if (h.includes('zoho')) return 'zoho';
  if (h.includes('fastmail')) return 'fastmail';
  if (h.includes('titan')) return 'titan';
  if (h.includes('yahoo')) return 'yahoo';
  if (h.includes('mail.me.com')) return 'icloud';
  return 'custom_smtp';
}

function mapMailboxRow(r: Record<string, unknown>): Mailbox {
  const smtpHost = String(r.smtp_host || 'mail.spacemail.com');
  const smtpPort = Number(r.smtp_port || 465);
  const imapHost = String(r.imap_host || 'mail.spacemail.com');
  const imapPort = Number(r.imap_port || 993);
  const connectionType: MailboxConnectionType = r.connection_type === 'oauth2' ? 'oauth2' : 'smtp_imap';
  const provider = (r.provider as MailboxProviderType) || inferProviderFromHost(smtpHost, connectionType);

  return {
    id: String(r.id),
    organization_id: String(r.organization_id),
    email: String(r.email),
    display_name: String(r.display_name || ''),
    provider,
    connection_type: connectionType,
    connection_status:
      (r.connection_status as MailboxConnectionStatus) ||
      (r.health_status === 'error' ? 'error' : r.is_enabled === 0 || r.is_enabled === false ? 'disconnected' : 'connected'),
    smtp_host: smtpHost,
    smtp_port: smtpPort,
    smtp_encryption:
      (r.smtp_encryption as EncryptionType) || (smtpPort === 465 ? 'ssl' : smtpPort === 587 ? 'starttls' : 'none'),
    smtp_user: String(r.smtp_user || ''),
    smtp_pass_enc: String(r.smtp_pass_enc || ''),
    imap_host: imapHost,
    imap_port: imapPort,
    imap_encryption:
      (r.imap_encryption as EncryptionType) || (imapPort === 993 ? 'ssl' : 'starttls'),
    imap_user: String(r.imap_user || ''),
    imap_pass_enc: String(r.imap_pass_enc || ''),
    encrypted_access_token: String(r.encrypted_access_token || ''),
    encrypted_refresh_token: String(r.encrypted_refresh_token || ''),
    token_expires_at: r.token_expires_at ? String(r.token_expires_at) : null,
    oauth_scopes: parseJson<string[]>(r.oauth_scopes, []),
    daily_limit: Number(r.daily_limit || 30),
    sent_today: Number(r.sent_today || 0),
    total_sent: Number(r.total_sent || 0),
    replies_received: Number(r.replies_received || 0),
    last_reset_date: String(r.last_reset_date || ''),
    last_sync_at: r.last_sync_at ? String(r.last_sync_at) : null,
    is_enabled: Boolean(r.is_enabled),
    health_status: (r.health_status as Mailbox['health_status']) || 'unverified',
    last_checked_at: r.last_checked_at ? String(r.last_checked_at) : null,
    last_error: String(r.last_error || ''),
    created_at: String(r.created_at),
    updated_at: String(r.updated_at),
  };
}

function mapCampaignRow(r: Record<string, unknown>): Campaign {
  return {
    id: String(r.id),
    organization_id: String(r.organization_id),
    name: String(r.name),
    status: (r.status as Campaign['status']) || 'draft',
    target_audience: String(r.target_audience || ''),
    selected_services: parseJson<string[]>(r.selected_services, []),
    daily_limit: Number(r.daily_limit || 50),
    sending_days: parseJson<string[]>(r.sending_days, ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']),
    start_time: String(r.start_time || '08:30'),
    end_time: String(r.end_time || '17:00'),
    timezone: String(r.timezone || 'America/New_York'),
    mailbox_ids: parseJson<string[]>(r.mailbox_ids, []),
    track_opens: Boolean(r.track_opens),
    auto_reply_policy: (r.auto_reply_policy as Campaign['auto_reply_policy']) || 'manual_approval',
    ab_testing_mode: (r.ab_testing_mode as Campaign['ab_testing_mode']) || 'auto_ai_decide',
    created_at: String(r.created_at),
    updated_at: String(r.updated_at),
  };
}

export const db = {
  // ===== Auth & Organizations =====
  async hasAnyUsers(): Promise<boolean> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { count } = await supabaseClient.from('users').select('id', { count: 'exact', head: true });
      return (count || 0) > 0;
    }
    const row = sqlite.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number };
    return row.c > 0;
  },

  async createOrganizationWithOwner(input: {
    orgName: string;
    fullName: string;
    email: string;
    passwordHash: string;
    platformRole?: PlatformRole;
    emailVerified?: boolean;
  }): Promise<{ org: Organization; user: User }> {
    const now = nowIso();
    const cleanEmail = input.email.trim().toLowerCase();
    const superAdminEnv = process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase() || '';
    const platformRole: PlatformRole =
      input.platformRole === 'super_admin' || (superAdminEnv && cleanEmail === superAdminEnv)
        ? 'super_admin'
        : 'user';

    const org: Organization = {
      id: newId(),
      name: input.orgName.trim(),
      slug: `${input.orgName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32)}-${Math.floor(Math.random() * 9000 + 1000)}`,
      created_at: now,
    };
    const emailVerified = Boolean(input.emailVerified);
    const user: User = {
      id: newId(),
      organization_id: org.id,
      email: cleanEmail,
      full_name: input.fullName.trim(),
      role: 'owner',
      workspace_role: 'workspace_owner',
      platform_role: platformRole,
      status: 'active',
      email_verified: emailVerified,
      email_verified_at: emailVerified ? now : null,
      password_hash: input.passwordHash,
      is_active: true,
      last_login_at: now,
      created_at: now,
    };

    if (supabaseClient && activeDriver === 'supabase') {
      const { error: orgErr } = await supabaseClient.from('organizations').insert(org);
      if (orgErr) throw new Error(orgErr.message);
      const { error: userErr } = await supabaseClient.from('users').insert(user);
      if (userErr) throw new Error(userErr.message);
      await supabaseClient.from('workspace_memberships').insert({
        id: newId(),
        workspace_id: org.id,
        user_id: user.id,
        role: 'workspace_owner',
        created_at: now,
      });
      await supabaseClient.from('subscriptions').insert({
        id: newId(),
        organization_id: org.id,
        plan_tier: 'byok_preview',
        status: 'active',
        monthly_price_cents: 0,
        lead_limit: 10000,
        mailbox_limit: 25,
        daily_email_limit: 1000,
        created_at: now,
        updated_at: now,
      });
    } else {
      sqlite
        .prepare('INSERT INTO organizations (id, name, slug, created_at) VALUES (?, ?, ?, ?)')
        .run(org.id, org.name, org.slug, org.created_at);
      sqlite
        .prepare(
          `INSERT INTO users (id, organization_id, email, full_name, role, workspace_role, platform_role, status, email_verified, email_verified_at, password_hash, is_active, last_login_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, 1, ?, ?)`
        )
        .run(
          user.id,
          user.organization_id,
          user.email,
          user.full_name,
          user.role,
          user.workspace_role,
          user.platform_role,
          user.email_verified ? 1 : 0,
          user.email_verified_at,
          user.password_hash,
          user.last_login_at,
          user.created_at
        );
      sqlite
        .prepare('INSERT INTO workspace_memberships (id, workspace_id, user_id, role, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(newId(), org.id, user.id, 'workspace_owner', now);
      sqlite
        .prepare(
          `INSERT INTO subscriptions (id, organization_id, plan_tier, status, monthly_price_cents, lead_limit, mailbox_limit, daily_email_limit, created_at, updated_at)
           VALUES (?, ?, 'byok_preview', 'active', 0, 10000, 25, 1000, ?, ?)`
        )
        .run(newId(), org.id, now, now);
    }

    await this.seedOrganizationDefaults(org.id, user.email);
    return { org, user };
  },

  async createWorkspaceForUser(userId: string, orgName: string, userEmail: string): Promise<WorkspaceSummary> {
    const now = nowIso();
    const org: Organization = {
      id: newId(),
      name: orgName.trim(),
      slug: `${orgName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32)}-${Math.floor(Math.random() * 9000 + 1000)}`,
      created_at: now,
    };
    if (supabaseClient && activeDriver === 'supabase') {
      const { error: orgErr } = await supabaseClient.from('organizations').insert(org);
      if (orgErr) throw new Error(orgErr.message);
      await supabaseClient.from('workspace_memberships').insert({
        id: newId(),
        workspace_id: org.id,
        user_id: userId,
        role: 'workspace_owner',
        created_at: now,
      });
      await supabaseClient.from('subscriptions').insert({
        id: newId(),
        organization_id: org.id,
        plan_tier: 'byok_preview',
        status: 'active',
        monthly_price_cents: 0,
        lead_limit: 10000,
        mailbox_limit: 25,
        daily_email_limit: 1000,
        created_at: now,
        updated_at: now,
      });
    } else {
      sqlite
        .prepare('INSERT INTO organizations (id, name, slug, created_at) VALUES (?, ?, ?, ?)')
        .run(org.id, org.name, org.slug, org.created_at);
      sqlite
        .prepare('INSERT INTO workspace_memberships (id, workspace_id, user_id, role, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(newId(), org.id, userId, 'workspace_owner', now);
      sqlite
        .prepare(
          `INSERT INTO subscriptions (id, organization_id, plan_tier, status, monthly_price_cents, lead_limit, mailbox_limit, daily_email_limit, created_at, updated_at)
           VALUES (?, ?, 'byok_preview', 'active', 0, 10000, 25, 1000, ?, ?)`
        )
        .run(newId(), org.id, now, now);
    }
    await this.seedOrganizationDefaults(org.id, userEmail);
    return { id: org.id, name: org.name, slug: org.slug, role: 'workspace_owner' };
  },

  async listUserWorkspaces(userId: string): Promise<WorkspaceSummary[]> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('workspace_memberships')
        .select('role, organizations(id, name, slug)')
        .eq('user_id', userId)
        .order('created_at', { ascending: true });
      return (data || [])
        .map((r) => {
          const org = r.organizations as { id?: string; name?: string; slug?: string } | null;
          if (!org?.id) return null;
          return {
            id: org.id,
            name: org.name || 'Workspace',
            slug: org.slug || '',
            role: (r.role as WorkspaceRole) || 'workspace_member',
          };
        })
        .filter((x): x is WorkspaceSummary => Boolean(x));
    }
    const rows = sqlite
      .prepare(
        `SELECT o.id, o.name, o.slug, m.role
         FROM workspace_memberships m
         JOIN organizations o ON o.id = m.workspace_id
         WHERE m.user_id = ?
         ORDER BY m.created_at ASC`
      )
      .all(userId) as Array<{ id: string; name: string; slug: string; role: WorkspaceRole }>;
    return rows;
  },

  async getWorkspaceMembership(workspaceId: string, userId: string): Promise<{ role: WorkspaceRole } | null> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('workspace_memberships')
        .select('role')
        .eq('workspace_id', workspaceId)
        .eq('user_id', userId)
        .maybeSingle();
      return data ? { role: data.role as WorkspaceRole } : null;
    }
    const row = sqlite
      .prepare('SELECT role FROM workspace_memberships WHERE workspace_id = ? AND user_id = ?')
      .get(workspaceId, userId) as { role: WorkspaceRole } | undefined;
    return row ? { role: row.role } : null;
  },

  async switchActiveSessionWorkspace(tokenHash: string, userId: string, workspaceId: string): Promise<boolean> {
    const membership = await this.getWorkspaceMembership(workspaceId, userId);
    if (!membership) return false;
    const legacyRole: User['role'] = membership.role === 'workspace_owner' ? 'owner' : 'member';
    if (supabaseClient && activeDriver === 'supabase') {
      await supabaseClient.from('user_sessions').update({ organization_id: workspaceId }).eq('token_hash', tokenHash).eq('user_id', userId);
      await supabaseClient.from('users').update({ organization_id: workspaceId, workspace_role: membership.role, role: legacyRole }).eq('id', userId);
    } else {
      sqlite.prepare('UPDATE user_sessions SET organization_id = ? WHERE token_hash = ? AND user_id = ?').run(workspaceId, tokenHash, userId);
      sqlite.prepare('UPDATE users SET organization_id = ?, workspace_role = ?, role = ? WHERE id = ?').run(workspaceId, membership.role, legacyRole, userId);
    }
    return true;
  },

  async seedOrganizationDefaults(organizationId: string, createdBy: string): Promise<void> {
    const now = nowIso();
    // 1. Default application settings
    await this.upsertSettings(organizationId, {});

    // 2. Seed 5 AI Agents + Configurations + Version 1 History
    for (const tmpl of DEFAULT_AGENTS) {
      const agentId = newId();
      const configId = newId();
      const versionId = newId();
      if (supabaseClient && activeDriver === 'supabase') {
        await supabaseClient.from('ai_agents').insert({
          id: agentId,
          organization_id: organizationId,
          slug: tmpl.slug,
          name: tmpl.name,
          description: tmpl.description,
          is_enabled: true,
          created_at: now,
        });
        await supabaseClient.from('agent_configurations').insert({
          id: configId,
          organization_id: organizationId,
          agent_id: agentId,
          model: tmpl.model,
          fallback_model: 'gemini-3.1-flash-lite',
          key_pool_mode: 'all_eligible',
          assigned_key_ids: [],
          max_retries: 2,
          retry_backoff_ms: 1200,
          last_model_check_status: 'unverified',
          last_model_checked_at: null,
          system_instructions: tmpl.system_instructions,
          temperature: tmpl.temperature,
          thinking_level: tmpl.thinking_level,
          active_version: 1,
          updated_at: now,
        });
        await supabaseClient.from('prompt_versions').insert({
          id: versionId,
          organization_id: organizationId,
          agent_id: agentId,
          version_number: 1,
          model: tmpl.model,
          system_instructions: tmpl.system_instructions,
          temperature: tmpl.temperature,
          change_note: 'Initial GLIDE AI production prompt',
          created_by: createdBy,
          created_at: now,
        });
      } else {
        sqlite
          .prepare(
            'INSERT OR IGNORE INTO ai_agents (id, organization_id, slug, name, description, is_enabled, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)'
          )
          .run(agentId, organizationId, tmpl.slug, tmpl.name, tmpl.description, now);
        sqlite
          .prepare(
            `INSERT OR IGNORE INTO agent_configurations
             (id, organization_id, agent_id, model, fallback_model, key_pool_mode, assigned_key_ids, max_retries, retry_backoff_ms, last_model_check_status, last_model_checked_at, system_instructions, temperature, thinking_level, active_version, updated_at)
             VALUES (?, ?, ?, ?, 'gemini-3.1-flash-lite', 'all_eligible', '[]', 2, 1200, 'unverified', NULL, ?, ?, ?, 1, ?)`
          )
          .run(
            configId,
            organizationId,
            agentId,
            tmpl.model,
            tmpl.system_instructions,
            tmpl.temperature,
            tmpl.thinking_level,
            now
          );
        sqlite
          .prepare(
            'INSERT OR IGNORE INTO prompt_versions (id, organization_id, agent_id, version_number, model, system_instructions, temperature, change_note, created_by, created_at) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?)'
          )
          .run(
            versionId,
            organizationId,
            agentId,
            tmpl.model,
            tmpl.system_instructions,
            tmpl.temperature,
            'Initial GLIDE AI production prompt',
            createdBy,
            now
          );
      }
    }

    // 3. Seed GLIDE Media Knowledge Base
    for (const kb of DEFAULT_KNOWLEDGE_ENTRIES) {
      await this.createKnowledgeEntry({
        organization_id: organizationId,
        title: kb.title,
        category: kb.category,
        content: kb.content,
        status: 'pending',
        chunk_count: 0,
      });
    }
  },

  async findUserByEmail(email: string): Promise<(User & { organization_name: string }) | null> {
    const norm = email.trim().toLowerCase();
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('users')
        .select('*, organizations(name)')
        .eq('email', norm)
        .maybeSingle();
      if (!data) return null;
      const orgRel = data.organizations as { name?: string } | null;
      return mapUserRow(data as Record<string, unknown>, orgRel?.name || 'GLIDE Workspace');
    }
    const row = sqlite
      .prepare(
        `SELECT u.*, o.name as organization_name
         FROM users u
         JOIN organizations o ON o.id = u.organization_id
         WHERE u.email = ?`
      )
      .get(norm) as (Record<string, unknown> & { organization_name: string }) | undefined;
    if (!row) return null;
    return mapUserRow(row, String(row.organization_name));
  },

  async findUserById(userId: string): Promise<(User & { organization_name: string }) | null> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('users')
        .select('*, organizations(name)')
        .eq('id', userId)
        .maybeSingle();
      if (!data) return null;
      const orgRel = data.organizations as { name?: string } | null;
      return mapUserRow(data as Record<string, unknown>, orgRel?.name || 'GLIDE Workspace');
    }
    const row = sqlite
      .prepare(
        `SELECT u.*, o.name as organization_name
         FROM users u
         JOIN organizations o ON o.id = u.organization_id
         WHERE u.id = ?`
      )
      .get(userId) as (Record<string, unknown> & { organization_name: string }) | undefined;
    if (!row) return null;
    return mapUserRow(row, String(row.organization_name));
  },

  async createTeamUser(input: {
    organization_id: string;
    email: string;
    full_name: string;
    role: User['role'];
    password_hash: string;
  }): Promise<User> {
    const now = nowIso();
    const workspaceRole: WorkspaceRole = input.role === 'member' ? 'workspace_member' : 'workspace_owner';
    const user: User = {
      id: newId(),
      organization_id: input.organization_id,
      email: input.email.trim().toLowerCase(),
      full_name: input.full_name.trim(),
      role: input.role,
      workspace_role: workspaceRole,
      platform_role: 'user',
      status: 'active',
      email_verified: false,
      email_verified_at: null,
      password_hash: input.password_hash,
      is_active: true,
      last_login_at: null,
      created_at: now,
    };
    if (supabaseClient && activeDriver === 'supabase') {
      const { error } = await supabaseClient.from('users').insert(user);
      if (error) throw new Error(error.message);
      await supabaseClient.from('workspace_memberships').insert({
        id: newId(),
        workspace_id: input.organization_id,
        user_id: user.id,
        role: workspaceRole,
        created_at: now,
      });
    } else {
      sqlite
        .prepare(
          `INSERT INTO users (id, organization_id, email, full_name, role, workspace_role, platform_role, status, email_verified, email_verified_at, password_hash, is_active, last_login_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'user', 'active', 0, NULL, ?, 1, NULL, ?)`
        )
        .run(
          user.id,
          user.organization_id,
          user.email,
          user.full_name,
          user.role,
          user.workspace_role,
          user.password_hash,
          now
        );
      sqlite
        .prepare('INSERT INTO workspace_memberships (id, workspace_id, user_id, role, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(newId(), input.organization_id, user.id, workspaceRole, now);
    }
    return user;
  },

  async listUsers(organizationId: string): Promise<Array<Omit<User, 'password_hash'>>> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('users')
        .select('id, organization_id, email, full_name, role, workspace_role, platform_role, status, email_verified, email_verified_at, is_active, last_login_at, created_at')
        .eq('organization_id', organizationId)
        .order('created_at', { ascending: true });
      return (data || []).map((r) => {
        const mapped = mapUserRow(r as Record<string, unknown>);
        const { password_hash: _ph, organization_name: _on, ...rest } = mapped;
        return rest;
      });
    }
    const rows = sqlite
      .prepare(
        'SELECT id, organization_id, email, full_name, role, workspace_role, platform_role, status, email_verified, email_verified_at, is_active, last_login_at, created_at FROM users WHERE organization_id = ? ORDER BY created_at ASC'
      )
      .all(organizationId) as Array<Record<string, unknown>>;
    return rows.map((r) => {
      const mapped = mapUserRow(r);
      const { password_hash: _ph, organization_name: _on, ...rest } = mapped;
      return rest;
    });
  },

  async updateUserProfile(
    userId: string,
    patch: { full_name?: string; email?: string; email_verified?: boolean; email_verified_at?: string | null }
  ): Promise<(User & { organization_name: string }) | null> {
    const existing = await this.findUserById(userId);
    if (!existing) return null;
    const nextName = patch.full_name !== undefined ? patch.full_name.trim() : existing.full_name;
    const nextEmail = patch.email !== undefined ? patch.email.trim().toLowerCase() : existing.email;
    const nextVerified = patch.email_verified !== undefined ? patch.email_verified : existing.email_verified;
    const nextVerifiedAt =
      patch.email_verified_at !== undefined ? patch.email_verified_at : existing.email_verified_at;

    if (supabaseClient && activeDriver === 'supabase') {
      const { error } = await supabaseClient
        .from('users')
        .update({
          full_name: nextName,
          email: nextEmail,
          email_verified: nextVerified,
          email_verified_at: nextVerifiedAt,
        })
        .eq('id', userId);
      if (error) throw new Error(error.message);
    } else {
      sqlite
        .prepare('UPDATE users SET full_name = ?, email = ?, email_verified = ?, email_verified_at = ? WHERE id = ?')
        .run(nextName, nextEmail, nextVerified ? 1 : 0, nextVerifiedAt, userId);
    }
    return this.findUserById(userId);
  },

  async updateUserPassword(userId: string, passwordHash: string): Promise<void> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { error } = await supabaseClient.from('users').update({ password_hash: passwordHash }).eq('id', userId);
      if (error) throw new Error(error.message);
    } else {
      sqlite.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(passwordHash, userId);
    }
  },

  async revokeUserSessions(userId: string, exceptTokenHash?: string): Promise<void> {
    if (supabaseClient && activeDriver === 'supabase') {
      let query = supabaseClient.from('user_sessions').delete().eq('user_id', userId);
      if (exceptTokenHash) {
        query = query.neq('token_hash', exceptTokenHash);
      }
      await query;
    } else if (exceptTokenHash) {
      sqlite.prepare('DELETE FROM user_sessions WHERE user_id = ? AND token_hash <> ?').run(userId, exceptTokenHash);
    } else {
      sqlite.prepare('DELETE FROM user_sessions WHERE user_id = ?').run(userId);
    }
  },

  async deleteUserAccount(userId: string): Promise<void> {
    const user = await this.findUserById(userId);
    if (!user) return;
    const workspaces = await this.listUserWorkspaces(userId);

    if (supabaseClient && activeDriver === 'supabase') {
      await supabaseClient.from('user_sessions').delete().eq('user_id', userId);
      await supabaseClient.from('users').delete().eq('id', userId);
      for (const ws of workspaces) {
        const { count } = await supabaseClient
          .from('workspace_memberships')
          .select('id', { count: 'exact', head: true })
          .eq('workspace_id', ws.id);
        if ((count || 0) === 0) {
          await supabaseClient.from('organizations').delete().eq('id', ws.id);
        }
      }
    } else {
      sqlite.prepare('DELETE FROM user_sessions WHERE user_id = ?').run(userId);
      sqlite.prepare('DELETE FROM users WHERE id = ?').run(userId);
      for (const ws of workspaces) {
        const remaining = sqlite
          .prepare('SELECT COUNT(*) as c FROM workspace_memberships WHERE workspace_id = ?')
          .get(ws.id) as { c: number };
        if (remaining.c === 0) {
          sqlite.prepare('DELETE FROM organizations WHERE id = ?').run(ws.id);
        }
      }
    }
  },

  async createEmailVerificationToken(userId: string, email: string, tokenHash: string, expiresAt: string): Promise<void> {
    const now = nowIso();
    const id = newId();
    if (supabaseClient && activeDriver === 'supabase') {
      await supabaseClient
        .from('email_verification_tokens')
        .update({ used_at: now })
        .eq('user_id', userId)
        .is('used_at', null);
      await supabaseClient.from('email_verification_tokens').insert({
        id,
        user_id: userId,
        email: email.toLowerCase(),
        token_hash: tokenHash,
        expires_at: expiresAt,
        used_at: null,
        created_at: now,
      });
    } else {
      sqlite.prepare('UPDATE email_verification_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL').run(now, userId);
      sqlite
        .prepare('INSERT INTO email_verification_tokens (id, user_id, email, token_hash, expires_at, used_at, created_at) VALUES (?, ?, ?, ?, ?, NULL, ?)')
        .run(id, userId, email.toLowerCase(), tokenHash, expiresAt, now);
    }
  },

  async consumeEmailVerificationToken(tokenHash: string): Promise<{ ok: boolean; userId?: string; reason?: string }> {
    const now = nowIso();
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('email_verification_tokens')
        .select('*')
        .eq('token_hash', tokenHash)
        .maybeSingle();
      if (!data) return { ok: false, reason: 'Invalid verification token.' };
      if (data.used_at) return { ok: false, reason: 'Verification token has already been used.' };
      if (String(data.expires_at) <= now) return { ok: false, reason: 'Verification token has expired.' };

      await supabaseClient.from('email_verification_tokens').update({ used_at: now }).eq('id', data.id);
      await supabaseClient
        .from('users')
        .update({ email_verified: true, email_verified_at: now })
        .eq('id', data.user_id);
      return { ok: true, userId: String(data.user_id) };
    }
    const row = sqlite
      .prepare('SELECT * FROM email_verification_tokens WHERE token_hash = ?')
      .get(tokenHash) as { id: string; user_id: string; expires_at: string; used_at: string | null } | undefined;
    if (!row) return { ok: false, reason: 'Invalid verification token.' };
    if (row.used_at) return { ok: false, reason: 'Verification token has already been used.' };
    if (row.expires_at <= now) return { ok: false, reason: 'Verification token has expired.' };

    sqlite.prepare('UPDATE email_verification_tokens SET used_at = ? WHERE id = ?').run(now, row.id);
    sqlite.prepare('UPDATE users SET email_verified = 1, email_verified_at = ? WHERE id = ?').run(now, row.user_id);
    return { ok: true, userId: row.user_id };
  },

  async createPasswordResetToken(userId: string, email: string, tokenHash: string, expiresAt: string): Promise<void> {
    const now = nowIso();
    const id = newId();
    if (supabaseClient && activeDriver === 'supabase') {
      await supabaseClient
        .from('password_reset_tokens')
        .update({ used_at: now })
        .eq('user_id', userId)
        .is('used_at', null);
      await supabaseClient.from('password_reset_tokens').insert({
        id,
        user_id: userId,
        email: email.toLowerCase(),
        token_hash: tokenHash,
        expires_at: expiresAt,
        used_at: null,
        created_at: now,
      });
    } else {
      sqlite.prepare('UPDATE password_reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL').run(now, userId);
      sqlite
        .prepare('INSERT INTO password_reset_tokens (id, user_id, email, token_hash, expires_at, used_at, created_at) VALUES (?, ?, ?, ?, ?, NULL, ?)')
        .run(id, userId, email.toLowerCase(), tokenHash, expiresAt, now);
    }
  },

  async consumePasswordResetToken(tokenHash: string): Promise<{ ok: boolean; userId?: string; reason?: string }> {
    const now = nowIso();
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('password_reset_tokens')
        .select('*')
        .eq('token_hash', tokenHash)
        .maybeSingle();
      if (!data) return { ok: false, reason: 'Invalid password reset token.' };
      if (data.used_at) return { ok: false, reason: 'Password reset token has already been used.' };
      if (String(data.expires_at) <= now) return { ok: false, reason: 'Password reset token has expired.' };

      await supabaseClient.from('password_reset_tokens').update({ used_at: now }).eq('id', data.id);
      return { ok: true, userId: String(data.user_id) };
    }
    const row = sqlite
      .prepare('SELECT * FROM password_reset_tokens WHERE token_hash = ?')
      .get(tokenHash) as { id: string; user_id: string; expires_at: string; used_at: string | null } | undefined;
    if (!row) return { ok: false, reason: 'Invalid password reset token.' };
    if (row.used_at) return { ok: false, reason: 'Password reset token has already been used.' };
    if (row.expires_at <= now) return { ok: false, reason: 'Password reset token has expired.' };

    sqlite.prepare('UPDATE password_reset_tokens SET used_at = ? WHERE id = ?').run(now, row.id);
    return { ok: true, userId: row.user_id };
  },

  async createOAuthState(input: {
    stateHash: string;
    provider: 'google' | 'microsoft';
    organizationId: string;
    userId: string;
    redirectUri: string;
    expiresAt: string;
  }): Promise<void> {
    const id = newId();
    const now = nowIso();
    if (supabaseClient && activeDriver === 'supabase') {
      await supabaseClient.from('oauth_states').insert({
        id,
        state_hash: input.stateHash,
        provider: input.provider,
        organization_id: input.organizationId,
        user_id: input.userId,
        redirect_uri: input.redirectUri,
        expires_at: input.expiresAt,
        used_at: null,
        created_at: now,
      });
    } else {
      sqlite
        .prepare('INSERT INTO oauth_states (id, state_hash, provider, organization_id, user_id, redirect_uri, expires_at, used_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)')
        .run(id, input.stateHash, input.provider, input.organizationId, input.userId, input.redirectUri, input.expiresAt, now);
    }
  },

  async consumeOAuthState(
    stateHash: string,
    provider: 'google' | 'microsoft'
  ): Promise<{ organizationId: string; userId: string; redirectUri: string } | null> {
    const now = nowIso();
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('oauth_states')
        .select('*')
        .eq('state_hash', stateHash)
        .eq('provider', provider)
        .is('used_at', null)
        .gt('expires_at', now)
        .maybeSingle();
      if (!data) return null;
      await supabaseClient.from('oauth_states').update({ used_at: now }).eq('id', data.id);
      return {
        organizationId: String(data.organization_id),
        userId: String(data.user_id),
        redirectUri: String(data.redirect_uri),
      };
    }
    const row = sqlite
      .prepare('SELECT * FROM oauth_states WHERE state_hash = ? AND provider = ? AND used_at IS NULL AND expires_at > ?')
      .get(stateHash, provider, now) as
      | { id: string; organization_id: string; user_id: string; redirect_uri: string }
      | undefined;
    if (!row) return null;
    sqlite.prepare('UPDATE oauth_states SET used_at = ? WHERE id = ?').run(now, row.id);
    return {
      organizationId: row.organization_id,
      userId: row.user_id,
      redirectUri: row.redirect_uri,
    };
  },

  async createSession(userId: string, organizationId: string, tokenHash: string, expiresAt: string): Promise<void> {
    const id = newId();
    const now = nowIso();
    if (supabaseClient && activeDriver === 'supabase') {
      await supabaseClient.from('user_sessions').insert({
        id,
        user_id: userId,
        organization_id: organizationId,
        token_hash: tokenHash,
        expires_at: expiresAt,
        created_at: now,
      });
      await supabaseClient.from('users').update({ last_login_at: now }).eq('id', userId);
    } else {
      sqlite
        .prepare('INSERT INTO user_sessions (id, user_id, organization_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, userId, organizationId, tokenHash, expiresAt, now);
      sqlite.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(now, userId);
    }
  },

  async findSessionUser(tokenHash: string): Promise<(User & { organization_name: string }) | null> {
    const now = nowIso();
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('user_sessions')
        .select('organization_id, expires_at, users(*), organizations(name)')
        .eq('token_hash', tokenHash)
        .gt('expires_at', now)
        .maybeSingle();
      if (!data || !data.users) return null;
      const u = data.users as unknown as Record<string, unknown>;
      const org = data.organizations as { name?: string } | null;
      const sessionOrgId = String(data.organization_id || u.organization_id);
      const mapped = mapUserRow({ ...u, organization_id: sessionOrgId }, org?.name || 'GLIDE Workspace');
      if (!mapped.is_active || mapped.status === 'suspended') return null;
      const member = await this.getWorkspaceMembership(sessionOrgId, mapped.id);
      if (member) {
        mapped.workspace_role = member.role;
        mapped.role = member.role === 'workspace_owner' ? 'owner' : 'member';
      }
      return mapped;
    }
    const row = sqlite
      .prepare(
        `SELECT u.*, s.organization_id as session_org_id, o.name as organization_name, m.role as membership_role
         FROM user_sessions s
         JOIN users u ON u.id = s.user_id
         JOIN organizations o ON o.id = s.organization_id
         LEFT JOIN workspace_memberships m ON m.workspace_id = s.organization_id AND m.user_id = u.id
         WHERE s.token_hash = ? AND s.expires_at > ? AND u.is_active = 1 AND u.status = 'active'`
      )
      .get(tokenHash, now) as
      | (Record<string, unknown> & { organization_name: string; session_org_id: string; membership_role?: WorkspaceRole })
      | undefined;
    if (!row) return null;
    const mapped = mapUserRow({ ...row, organization_id: row.session_org_id }, String(row.organization_name));
    if (row.membership_role) {
      mapped.workspace_role = row.membership_role;
      mapped.role = row.membership_role === 'workspace_owner' ? 'owner' : 'member';
    }
    return mapped;
  },

  async deleteSession(tokenHash: string): Promise<void> {
    if (supabaseClient && activeDriver === 'supabase') {
      await supabaseClient.from('user_sessions').delete().eq('token_hash', tokenHash);
    } else {
      sqlite.prepare('DELETE FROM user_sessions WHERE token_hash = ?').run(tokenHash);
    }
  },

  async listOrganizationIds(): Promise<string[]> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient.from('organizations').select('id');
      return (data || []).map((r) => r.id);
    }
    const rows = sqlite.prepare('SELECT id FROM organizations').all() as Array<{ id: string }>;
    return rows.map((r) => r.id);
  },

  // ===== Settings =====
  async getSettings(organizationId: string): Promise<ApplicationSettings> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('application_settings')
        .select('*')
        .eq('organization_id', organizationId)
        .maybeSingle();
      if (data) return data as ApplicationSettings;
    } else {
      const row = sqlite
        .prepare('SELECT * FROM application_settings WHERE organization_id = ?')
        .get(organizationId) as ApplicationSettings | undefined;
      if (row) return row;
    }
    return this.upsertSettings(organizationId, {});
  },

  async upsertSettings(
    organizationId: string,
    patch: Partial<Omit<ApplicationSettings, 'id' | 'organization_id' | 'updated_at'>>
  ): Promise<ApplicationSettings> {
    const now = nowIso();
    if (supabaseClient && activeDriver === 'supabase') {
      const { data: existing } = await supabaseClient
        .from('application_settings')
        .select('*')
        .eq('organization_id', organizationId)
        .maybeSingle();
      if (!existing) {
        const record: ApplicationSettings = {
          id: newId(),
          organization_id: organizationId,
          firecrawl_key_enc: patch.firecrawl_key_enc ?? '',
          discord_webhook_enc: patch.discord_webhook_enc ?? '',
          default_timezone: patch.default_timezone ?? 'America/New_York',
          default_daily_limit: patch.default_daily_limit ?? 40,
          sending_window_start: patch.sending_window_start ?? '08:30',
          sending_window_end: patch.sending_window_end ?? '17:00',
          updated_at: now,
        };
        await supabaseClient.from('application_settings').insert(record);
        return record;
      }
      const { data: updated } = await supabaseClient
        .from('application_settings')
        .update({ ...patch, updated_at: now })
        .eq('organization_id', organizationId)
        .select('*')
        .single();
      return updated as ApplicationSettings;
    }

    const existing = sqlite
      .prepare('SELECT * FROM application_settings WHERE organization_id = ?')
      .get(organizationId) as ApplicationSettings | undefined;
    if (!existing) {
      const record: ApplicationSettings = {
        id: newId(),
        organization_id: organizationId,
        firecrawl_key_enc: patch.firecrawl_key_enc ?? '',
        discord_webhook_enc: patch.discord_webhook_enc ?? '',
        default_timezone: patch.default_timezone ?? 'America/New_York',
        default_daily_limit: patch.default_daily_limit ?? 40,
        sending_window_start: patch.sending_window_start ?? '08:30',
        sending_window_end: patch.sending_window_end ?? '17:00',
        updated_at: now,
      };
      sqlite
        .prepare(
          `INSERT INTO application_settings (id, organization_id, firecrawl_key_enc, discord_webhook_enc, default_timezone, default_daily_limit, sending_window_start, sending_window_end, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          record.id,
          record.organization_id,
          record.firecrawl_key_enc,
          record.discord_webhook_enc,
          record.default_timezone,
          record.default_daily_limit,
          record.sending_window_start,
          record.sending_window_end,
          record.updated_at
        );
      return record;
    }

    const next: ApplicationSettings = {
      ...existing,
      ...patch,
      updated_at: now,
    };
    sqlite
      .prepare(
        `UPDATE application_settings SET
          firecrawl_key_enc = ?,
          discord_webhook_enc = ?,
          default_timezone = ?,
          default_daily_limit = ?,
          sending_window_start = ?,
          sending_window_end = ?,
          updated_at = ?
         WHERE organization_id = ?`
      )
      .run(
        next.firecrawl_key_enc,
        next.discord_webhook_enc,
        next.default_timezone,
        next.default_daily_limit,
        next.sending_window_start,
        next.sending_window_end,
        next.updated_at,
        organizationId
      );
    return next;
  },

  // ===== Leads & Research =====
  async listLeads(organizationId: string): Promise<Lead[]> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('leads')
        .select('*')
        .eq('organization_id', organizationId)
        .order('created_at', { ascending: false });
      return (data || []).map((r) => mapLeadRow(r as Record<string, unknown>));
    }
    const rows = sqlite
      .prepare('SELECT * FROM leads WHERE organization_id = ? ORDER BY created_at DESC')
      .all(organizationId) as Array<Record<string, unknown>>;
    return rows.map(mapLeadRow);
  },

  async getLead(organizationId: string, leadId: string): Promise<Lead | null> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('leads')
        .select('*')
        .eq('organization_id', organizationId)
        .eq('id', leadId)
        .maybeSingle();
      return data ? mapLeadRow(data as Record<string, unknown>) : null;
    }
    const row = sqlite
      .prepare('SELECT * FROM leads WHERE organization_id = ? AND id = ?')
      .get(organizationId, leadId) as Record<string, unknown> | undefined;
    return row ? mapLeadRow(row) : null;
  },

  async findLeadByEmail(organizationId: string, email: string): Promise<Lead | null> {
    const norm = email.trim().toLowerCase();
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('leads')
        .select('*')
        .eq('organization_id', organizationId)
        .eq('email', norm)
        .maybeSingle();
      return data ? mapLeadRow(data as Record<string, unknown>) : null;
    }
    const row = sqlite
      .prepare('SELECT * FROM leads WHERE organization_id = ? AND email = ?')
      .get(organizationId, norm) as Record<string, unknown> | undefined;
    return row ? mapLeadRow(row) : null;
  },

  async createLead(
    organizationId: string,
    input: Partial<Lead> & { email: string }
  ): Promise<{ lead: Lead; duplicate: boolean }> {
    const normEmail = input.email.trim().toLowerCase();
    const existing = await this.findLeadByEmail(organizationId, normEmail);
    if (existing) {
      return { lead: existing, duplicate: true };
    }
    const now = nowIso();
    const lead: Lead = {
      id: newId(),
      organization_id: organizationId,
      first_name: (input.first_name || '').trim(),
      last_name: (input.last_name || '').trim(),
      email: normEmail,
      company_name: (input.company_name || '').trim(),
      website: (input.website || '').trim(),
      industry: (input.industry || '').trim(),
      location: (input.location || '').trim(),
      country: (input.country || 'US').trim(),
      timezone: (input.timezone || 'America/New_York').trim(),
      phone: (input.phone || '').trim(),
      custom_notes: (input.custom_notes || '').trim(),
      research_status: input.website ? 'pending' : 'skipped',
      outreach_status: 'new',
      created_at: now,
      updated_at: now,
    };

    if (supabaseClient && activeDriver === 'supabase') {
      const { error } = await supabaseClient.from('leads').insert(lead);
      if (error) throw new Error(error.message);
    } else {
      sqlite
        .prepare(
          `INSERT INTO leads (id, organization_id, first_name, last_name, email, company_name, website, industry, location, country, timezone, phone, custom_notes, research_status, outreach_status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          lead.id,
          lead.organization_id,
          lead.first_name,
          lead.last_name,
          lead.email,
          lead.company_name,
          lead.website,
          lead.industry,
          lead.location,
          lead.country,
          lead.timezone,
          lead.phone,
          lead.custom_notes,
          lead.research_status,
          lead.outreach_status,
          lead.created_at,
          lead.updated_at
        );
    }
    return { lead, duplicate: false };
  },

  async updateLead(organizationId: string, leadId: string, patch: Partial<Lead>): Promise<Lead | null> {
    const now = nowIso();
    const cleanPatch: Record<string, unknown> = { ...patch, updated_at: now };
    delete cleanPatch.id;
    delete cleanPatch.organization_id;
    delete cleanPatch.created_at;
    if (typeof cleanPatch.email === 'string') {
      cleanPatch.email = cleanPatch.email.trim().toLowerCase();
    }

    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('leads')
        .update(cleanPatch)
        .eq('organization_id', organizationId)
        .eq('id', leadId)
        .select('*')
        .maybeSingle();
      return data ? mapLeadRow(data as Record<string, unknown>) : null;
    }

    const existing = await this.getLead(organizationId, leadId);
    if (!existing) return null;
    const merged = { ...existing, ...cleanPatch } as Lead;
    sqlite
      .prepare(
        `UPDATE leads SET first_name=?, last_name=?, email=?, company_name=?, website=?, industry=?, location=?, country=?, timezone=?, phone=?, custom_notes=?, research_status=?, outreach_status=?, updated_at=?
         WHERE organization_id=? AND id=?`
      )
      .run(
        merged.first_name,
        merged.last_name,
        merged.email,
        merged.company_name,
        merged.website,
        merged.industry,
        merged.location,
        merged.country,
        merged.timezone,
        merged.phone,
        merged.custom_notes,
        merged.research_status,
        merged.outreach_status,
        now,
        organizationId,
        leadId
      );
    return merged;
  },

  async deleteLead(organizationId: string, leadId: string): Promise<boolean> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { error } = await supabaseClient
        .from('leads')
        .delete()
        .eq('organization_id', organizationId)
        .eq('id', leadId);
      return !error;
    }
    const info = sqlite
      .prepare('DELETE FROM leads WHERE organization_id = ? AND id = ?')
      .run(organizationId, leadId);
    return info.changes > 0;
  },

  async getLeadResearch(organizationId: string, leadId: string): Promise<LeadResearch | null> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('lead_research')
        .select('*')
        .eq('organization_id', organizationId)
        .eq('lead_id', leadId)
        .maybeSingle();
      return data ? mapResearchRow(data as Record<string, unknown>) : null;
    }
    const row = sqlite
      .prepare('SELECT * FROM lead_research WHERE organization_id = ? AND lead_id = ?')
      .get(organizationId, leadId) as Record<string, unknown> | undefined;
    return row ? mapResearchRow(row) : null;
  },

  async upsertLeadResearch(
    organizationId: string,
    leadId: string,
    report: Omit<LeadResearch, 'id' | 'organization_id' | 'lead_id' | 'created_at' | 'updated_at'>
  ): Promise<LeadResearch> {
    const now = nowIso();
    const existing = await this.getLeadResearch(organizationId, leadId);
    const id = existing?.id || newId();
    const createdAt = existing?.created_at || now;

    const full: LeadResearch = {
      id,
      organization_id: organizationId,
      lead_id: leadId,
      ...report,
      created_at: createdAt,
      updated_at: now,
    };

    if (supabaseClient && activeDriver === 'supabase') {
      const { error } = await supabaseClient.from('lead_research').upsert(full, { onConflict: 'lead_id' });
      if (error) throw new Error(error.message);
      return full;
    }

    sqlite
      .prepare(
        `INSERT INTO lead_research (
          id, organization_id, lead_id, company_overview, main_services, target_audience, business_positioning,
          website_observations, operational_challenges, bottleneck_hypotheses, opportunities, personalization_angles,
          recommended_framework, recommended_reason, verified_facts,
          unknown_fields, confidence_score, source_urls, raw_markdown, crawl_provider, content_hash, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(lead_id) DO UPDATE SET
          company_overview = excluded.company_overview,
          main_services = excluded.main_services,
          target_audience = excluded.target_audience,
          business_positioning = excluded.business_positioning,
          website_observations = excluded.website_observations,
          operational_challenges = excluded.operational_challenges,
          bottleneck_hypotheses = excluded.bottleneck_hypotheses,
          opportunities = excluded.opportunities,
          personalization_angles = excluded.personalization_angles,
          recommended_framework = excluded.recommended_framework,
          recommended_reason = excluded.recommended_reason,
          verified_facts = excluded.verified_facts,
          unknown_fields = excluded.unknown_fields,
          confidence_score = excluded.confidence_score,
          source_urls = excluded.source_urls,
          raw_markdown = excluded.raw_markdown,
          crawl_provider = excluded.crawl_provider,
          content_hash = excluded.content_hash,
          updated_at = excluded.updated_at`
      )
      .run(
        full.id,
        full.organization_id,
        full.lead_id,
        full.company_overview,
        JSON.stringify(full.main_services),
        full.target_audience,
        full.business_positioning,
        JSON.stringify(full.website_observations),
        JSON.stringify(full.operational_challenges),
        JSON.stringify(full.bottleneck_hypotheses),
        JSON.stringify(full.opportunities),
        JSON.stringify(full.personalization_angles),
        full.recommended_framework,
        full.recommended_reason,
        JSON.stringify(full.verified_facts),
        JSON.stringify(full.unknown_fields),
        full.confidence_score,
        JSON.stringify(full.source_urls),
        full.raw_markdown,
        full.crawl_provider || '',
        full.content_hash || '',
        full.created_at,
        full.updated_at
      );
    return full;
  },

  async findCachedLeadResearchByWebsite(
    organizationId: string,
    targetDomain: string,
    maxAgeHours = 72
  ): Promise<LeadResearch | null> {
    const cleanDomain = targetDomain.toLowerCase().replace(/^www\./, '').trim();
    if (!cleanDomain) return null;
    const cutoff = new Date(Date.now() - maxAgeHours * 3600_000).toISOString();

    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('lead_research')
        .select('*')
        .eq('organization_id', organizationId)
        .gte('updated_at', cutoff)
        .order('updated_at', { ascending: false })
        .limit(50);
      for (const row of data || []) {
        const mapped = mapResearchRow(row as Record<string, unknown>);
        const matchesUrl = mapped.source_urls.some((u) => {
          try {
            return new URL(u).hostname.toLowerCase().replace(/^www\./, '') === cleanDomain;
          } catch {
            return false;
          }
        });
        if (matchesUrl && mapped.company_overview.trim()) return mapped;
      }
      return null;
    }

    const rows = sqlite
      .prepare('SELECT * FROM lead_research WHERE organization_id = ? AND updated_at >= ? ORDER BY updated_at DESC LIMIT 50')
      .all(organizationId, cutoff) as Array<Record<string, unknown>>;
    for (const r of rows) {
      const mapped = mapResearchRow(r);
      const matchesUrl = mapped.source_urls.some((u) => {
        try {
          return new URL(u).hostname.toLowerCase().replace(/^www\./, '') === cleanDomain;
        } catch {
          return false;
        }
      });
      if (matchesUrl && mapped.company_overview.trim()) return mapped;
    }
    return null;
  },

  // ===== Mailboxes =====
  async listMailboxes(organizationId: string): Promise<Mailbox[]> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('mailboxes')
        .select('*')
        .eq('organization_id', organizationId)
        .order('created_at', { ascending: false });
      return (data || []).map((r) => mapMailboxRow(r as Record<string, unknown>));
    }
    const rows = sqlite
      .prepare('SELECT * FROM mailboxes WHERE organization_id = ? ORDER BY created_at DESC')
      .all(organizationId) as Array<Record<string, unknown>>;
    return rows.map(mapMailboxRow);
  },

  async getMailbox(organizationId: string, mailboxId: string): Promise<Mailbox | null> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('mailboxes')
        .select('*')
        .eq('organization_id', organizationId)
        .eq('id', mailboxId)
        .maybeSingle();
      return data ? mapMailboxRow(data as Record<string, unknown>) : null;
    }
    const row = sqlite
      .prepare('SELECT * FROM mailboxes WHERE organization_id = ? AND id = ?')
      .get(organizationId, mailboxId) as Record<string, unknown> | undefined;
    return row ? mapMailboxRow(row) : null;
  },

  async createMailbox(
    organizationId: string,
    input: Omit<
      Mailbox,
      | 'id'
      | 'organization_id'
      | 'sent_today'
      | 'total_sent'
      | 'replies_received'
      | 'last_reset_date'
      | 'last_sync_at'
      | 'created_at'
      | 'updated_at'
    > & {
      replies_received?: number;
      last_sync_at?: string | null;
    }
  ): Promise<Mailbox> {
    const now = nowIso();
    const today = now.slice(0, 10);
    const mb: Mailbox = {
      id: newId(),
      organization_id: organizationId,
      ...input,
      provider: input.provider || inferProviderFromHost(input.smtp_host, input.connection_type),
      connection_type: input.connection_type || 'smtp_imap',
      connection_status: input.connection_status || 'connected',
      smtp_encryption:
        input.smtp_encryption || (input.smtp_port === 465 ? 'ssl' : input.smtp_port === 587 ? 'starttls' : 'none'),
      imap_encryption: input.imap_encryption || (input.imap_port === 993 ? 'ssl' : 'starttls'),
      encrypted_access_token: input.encrypted_access_token || '',
      encrypted_refresh_token: input.encrypted_refresh_token || '',
      token_expires_at: input.token_expires_at ?? null,
      oauth_scopes: input.oauth_scopes || [],
      email: input.email.trim().toLowerCase(),
      sent_today: 0,
      total_sent: 0,
      replies_received: input.replies_received ?? 0,
      last_reset_date: today,
      last_sync_at: input.last_sync_at ?? null,
      created_at: now,
      updated_at: now,
    };
    if (supabaseClient && activeDriver === 'supabase') {
      const { error } = await supabaseClient.from('mailboxes').insert(mb);
      if (error) throw new Error(error.message);
      return mb;
    }
    sqlite
      .prepare(
        `INSERT INTO mailboxes (id, organization_id, email, display_name, provider, connection_type, connection_status, smtp_host, smtp_port, smtp_encryption, smtp_user, smtp_pass_enc, imap_host, imap_port, imap_encryption, imap_user, imap_pass_enc, encrypted_access_token, encrypted_refresh_token, token_expires_at, oauth_scopes, daily_limit, sent_today, total_sent, replies_received, last_reset_date, last_sync_at, is_enabled, health_status, last_checked_at, last_error, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        mb.id,
        mb.organization_id,
        mb.email,
        mb.display_name,
        mb.provider,
        mb.connection_type,
        mb.connection_status,
        mb.smtp_host,
        mb.smtp_port,
        mb.smtp_encryption,
        mb.smtp_user,
        mb.smtp_pass_enc,
        mb.imap_host,
        mb.imap_port,
        mb.imap_encryption,
        mb.imap_user,
        mb.imap_pass_enc,
        mb.encrypted_access_token,
        mb.encrypted_refresh_token,
        mb.token_expires_at,
        JSON.stringify(mb.oauth_scopes),
        mb.daily_limit,
        mb.replies_received,
        mb.last_reset_date,
        mb.last_sync_at,
        mb.is_enabled ? 1 : 0,
        mb.health_status,
        mb.last_checked_at,
        mb.last_error,
        mb.created_at,
        mb.updated_at
      );
    return mb;
  },

  async upsertOAuthMailbox(
    organizationId: string,
    input: {
      email: string;
      displayName: string;
      provider: 'google_oauth' | 'microsoft_oauth';
      encryptedAccessToken: string;
      encryptedRefreshToken: string;
      tokenExpiresAt: string | null;
      scopes: string[];
    }
  ): Promise<Mailbox> {
    const cleanEmail = input.email.trim().toLowerCase();
    const existingList = await this.listMailboxes(organizationId);
    const existing = existingList.find((m) => m.email === cleanEmail);
    const host = input.provider === 'google_oauth' ? 'gmail.googleapis.com' : 'graph.microsoft.com';
    const now = nowIso();

    if (existing) {
      const updated = await this.updateMailbox(organizationId, existing.id, {
        display_name: input.displayName || existing.display_name,
        provider: input.provider,
        connection_type: 'oauth2',
        connection_status: 'connected',
        smtp_host: host,
        smtp_port: 443,
        smtp_encryption: 'ssl',
        smtp_user: cleanEmail,
        imap_host: host,
        imap_port: 443,
        imap_encryption: 'ssl',
        imap_user: cleanEmail,
        encrypted_access_token: input.encryptedAccessToken,
        encrypted_refresh_token: input.encryptedRefreshToken || existing.encrypted_refresh_token,
        token_expires_at: input.tokenExpiresAt,
        oauth_scopes: input.scopes,
        is_enabled: true,
        health_status: 'healthy',
        last_checked_at: now,
        last_error: '',
      });
      if (!updated) throw new Error('Failed to update OAuth mailbox.');
      return updated;
    }

    return this.createMailbox(organizationId, {
      email: cleanEmail,
      display_name: input.displayName,
      provider: input.provider,
      connection_type: 'oauth2',
      connection_status: 'connected',
      smtp_host: host,
      smtp_port: 443,
      smtp_encryption: 'ssl',
      smtp_user: cleanEmail,
      smtp_pass_enc: '',
      imap_host: host,
      imap_port: 443,
      imap_encryption: 'ssl',
      imap_user: cleanEmail,
      imap_pass_enc: '',
      encrypted_access_token: input.encryptedAccessToken,
      encrypted_refresh_token: input.encryptedRefreshToken,
      token_expires_at: input.tokenExpiresAt,
      oauth_scopes: input.scopes,
      daily_limit: 25,
      is_enabled: true,
      health_status: 'healthy',
      last_checked_at: now,
      last_error: '',
    });
  },

  async updateMailbox(organizationId: string, mailboxId: string, patch: Partial<Mailbox>): Promise<Mailbox | null> {
    const existing = await this.getMailbox(organizationId, mailboxId);
    if (!existing) return null;
    const now = nowIso();
    const merged: Mailbox = { ...existing, ...patch, updated_at: now };

    if (supabaseClient && activeDriver === 'supabase') {
      const { data, error } = await supabaseClient
        .from('mailboxes')
        .update({ ...patch, updated_at: now })
        .eq('organization_id', organizationId)
        .eq('id', mailboxId)
        .select('*')
        .single();
      if (error) throw new Error(error.message);
      return mapMailboxRow(data as Record<string, unknown>);
    }

    sqlite
      .prepare(
        `UPDATE mailboxes SET email=?, display_name=?, provider=?, connection_type=?, connection_status=?, smtp_host=?, smtp_port=?, smtp_encryption=?, smtp_user=?, smtp_pass_enc=?, imap_host=?, imap_port=?, imap_encryption=?, imap_user=?, imap_pass_enc=?, encrypted_access_token=?, encrypted_refresh_token=?, token_expires_at=?, oauth_scopes=?, daily_limit=?, sent_today=?, total_sent=?, replies_received=?, last_reset_date=?, last_sync_at=?, is_enabled=?, health_status=?, last_checked_at=?, last_error=?, updated_at=?
         WHERE organization_id=? AND id=?`
      )
      .run(
        merged.email,
        merged.display_name,
        merged.provider,
        merged.connection_type,
        merged.connection_status,
        merged.smtp_host,
        merged.smtp_port,
        merged.smtp_encryption,
        merged.smtp_user,
        merged.smtp_pass_enc,
        merged.imap_host,
        merged.imap_port,
        merged.imap_encryption,
        merged.imap_user,
        merged.imap_pass_enc,
        merged.encrypted_access_token,
        merged.encrypted_refresh_token,
        merged.token_expires_at,
        JSON.stringify(merged.oauth_scopes || []),
        merged.daily_limit,
        merged.sent_today,
        merged.total_sent,
        merged.replies_received,
        merged.last_reset_date,
        merged.last_sync_at,
        merged.is_enabled ? 1 : 0,
        merged.health_status,
        merged.last_checked_at,
        merged.last_error,
        merged.updated_at,
        organizationId,
        mailboxId
      );
    return merged;
  },

  async deleteMailbox(organizationId: string, mailboxId: string): Promise<boolean> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { error } = await supabaseClient
        .from('mailboxes')
        .delete()
        .eq('organization_id', organizationId)
        .eq('id', mailboxId);
      return !error;
    }
    const info = sqlite
      .prepare('DELETE FROM mailboxes WHERE organization_id = ? AND id = ?')
      .run(organizationId, mailboxId);
    return info.changes > 0;
  },

  // ===== Campaigns & Sequences =====
  async listCampaigns(organizationId: string): Promise<Campaign[]> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('campaigns')
        .select('*')
        .eq('organization_id', organizationId)
        .order('created_at', { ascending: false });
      return (data || []).map((r) => mapCampaignRow(r as Record<string, unknown>));
    }
    const rows = sqlite
      .prepare('SELECT * FROM campaigns WHERE organization_id = ? ORDER BY created_at DESC')
      .all(organizationId) as Array<Record<string, unknown>>;
    return rows.map(mapCampaignRow);
  },

  async getCampaign(organizationId: string, campaignId: string): Promise<Campaign | null> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('campaigns')
        .select('*')
        .eq('organization_id', organizationId)
        .eq('id', campaignId)
        .maybeSingle();
      return data ? mapCampaignRow(data as Record<string, unknown>) : null;
    }
    const row = sqlite
      .prepare('SELECT * FROM campaigns WHERE organization_id = ? AND id = ?')
      .get(organizationId, campaignId) as Record<string, unknown> | undefined;
    return row ? mapCampaignRow(row) : null;
  },

  async createCampaign(
    organizationId: string,
    input: Partial<Campaign> & { name: string },
    sequences?: Array<{ step_number: number; delay_days: number; subject_guidance: string; angle_guidance: string }>
  ): Promise<Campaign> {
    const now = nowIso();
    const camp: Campaign = {
      id: newId(),
      organization_id: organizationId,
      name: input.name.trim(),
      status: input.status || 'draft',
      target_audience: input.target_audience || 'Local HVAC, Plumbing, Roofing, and Electrical owners',
      selected_services: input.selected_services || ['AI Receptionist', '24/7 AI Call Handling', 'Automated Appointment Booking'],
      daily_limit: Number(input.daily_limit || 50),
      sending_days: input.sending_days || ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
      start_time: input.start_time || '08:30',
      end_time: input.end_time || '17:00',
      timezone: input.timezone || 'America/New_York',
      mailbox_ids: input.mailbox_ids || [],
      track_opens: Boolean(input.track_opens),
      auto_reply_policy: input.auto_reply_policy || 'manual_approval',
      ab_testing_mode: input.ab_testing_mode || 'auto_ai_decide',
      created_at: now,
      updated_at: now,
    };

    if (supabaseClient && activeDriver === 'supabase') {
      const { error } = await supabaseClient.from('campaigns').insert(camp);
      if (error) throw new Error(error.message);
    } else {
      sqlite
        .prepare(
          `INSERT INTO campaigns (id, organization_id, name, status, target_audience, selected_services, daily_limit, sending_days, start_time, end_time, timezone, mailbox_ids, track_opens, auto_reply_policy, ab_testing_mode, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          camp.id,
          camp.organization_id,
          camp.name,
          camp.status,
          camp.target_audience,
          JSON.stringify(camp.selected_services),
          camp.daily_limit,
          JSON.stringify(camp.sending_days),
          camp.start_time,
          camp.end_time,
          camp.timezone,
          JSON.stringify(camp.mailbox_ids),
          camp.track_opens ? 1 : 0,
          camp.auto_reply_policy,
          camp.ab_testing_mode,
          camp.created_at,
          camp.updated_at
        );
    }

    const defaultSteps = sequences && sequences.length > 0
      ? sequences
      : [
          { step_number: 1, delay_days: 0, subject_guidance: 'Company/question-about-company or short lowercase open loop (30-50 chars, zero fake Re:)', angle_guidance: 'Understand business -> genuine operational/website problem -> why it matters -> natural help + quick text example or live test call number (no video, no AI jargon).' },
          { step_number: 2, delay_days: 3, subject_guidance: 'Re: previous subject', angle_guidance: 'Brief thread follow-up offering a live test call number or missed-call text-back example.' },
          { step_number: 3, delay_days: 5, subject_guidance: 'Re: previous subject', angle_guidance: 'Practical scenario: after-hours overflow capture during peak service season.' },
          { step_number: 4, delay_days: 7, subject_guidance: 'closing the loop', angle_guidance: 'Polite final check-in leaving the door open.' },
        ];
    await this.upsertCampaignSequences(organizationId, camp.id, defaultSteps);
    return camp;
  },

  async updateCampaign(organizationId: string, campaignId: string, patch: Partial<Campaign>): Promise<Campaign | null> {
    const existing = await this.getCampaign(organizationId, campaignId);
    if (!existing) return null;
    const now = nowIso();
    const merged: Campaign = { ...existing, ...patch, updated_at: now };
    if (supabaseClient && activeDriver === 'supabase') {
      const { data, error } = await supabaseClient
        .from('campaigns')
        .update({ ...patch, updated_at: now })
        .eq('organization_id', organizationId)
        .eq('id', campaignId)
        .select('*')
        .single();
      if (error) throw new Error(error.message);
      return mapCampaignRow(data as Record<string, unknown>);
    }
    sqlite
      .prepare(
        `UPDATE campaigns SET name=?, status=?, target_audience=?, selected_services=?, daily_limit=?, sending_days=?, start_time=?, end_time=?, timezone=?, mailbox_ids=?, track_opens=?, auto_reply_policy=?, ab_testing_mode=?, updated_at=?
         WHERE organization_id=? AND id=?`
      )
      .run(
        merged.name,
        merged.status,
        merged.target_audience,
        JSON.stringify(merged.selected_services),
        merged.daily_limit,
        JSON.stringify(merged.sending_days),
        merged.start_time,
        merged.end_time,
        merged.timezone,
        JSON.stringify(merged.mailbox_ids),
        merged.track_opens ? 1 : 0,
        merged.auto_reply_policy,
        merged.ab_testing_mode,
        merged.updated_at,
        organizationId,
        campaignId
      );
    return merged;
  },

  async deleteCampaign(organizationId: string, campaignId: string): Promise<boolean> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { error } = await supabaseClient
        .from('campaigns')
        .delete()
        .eq('organization_id', organizationId)
        .eq('id', campaignId);
      return !error;
    }
    const info = sqlite
      .prepare('DELETE FROM campaigns WHERE organization_id = ? AND id = ?')
      .run(organizationId, campaignId);
    return info.changes > 0;
  },

  async listCampaignSequences(organizationId: string, campaignId: string): Promise<EmailSequenceStep[]> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('email_sequences')
        .select('*')
        .eq('organization_id', organizationId)
        .eq('campaign_id', campaignId)
        .order('step_number', { ascending: true });
      return (data || []) as EmailSequenceStep[];
    }
    return sqlite
      .prepare('SELECT * FROM email_sequences WHERE organization_id = ? AND campaign_id = ? ORDER BY step_number ASC')
      .all(organizationId, campaignId) as EmailSequenceStep[];
  },

  async upsertCampaignSequences(
    organizationId: string,
    campaignId: string,
    steps: Array<{ step_number: number; delay_days: number; subject_guidance: string; angle_guidance: string }>
  ): Promise<EmailSequenceStep[]> {
    const out: EmailSequenceStep[] = [];
    for (const s of steps) {
      const rec: EmailSequenceStep = {
        id: newId(),
        organization_id: organizationId,
        campaign_id: campaignId,
        step_number: s.step_number,
        delay_days: s.delay_days,
        subject_guidance: s.subject_guidance,
        angle_guidance: s.angle_guidance,
      };
      if (supabaseClient && activeDriver === 'supabase') {
        await supabaseClient.from('email_sequences').upsert(rec, { onConflict: 'campaign_id,step_number' });
      } else {
        sqlite
          .prepare(
            `INSERT INTO email_sequences (id, organization_id, campaign_id, step_number, delay_days, subject_guidance, angle_guidance)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(campaign_id, step_number) DO UPDATE SET
               delay_days = excluded.delay_days,
               subject_guidance = excluded.subject_guidance,
               angle_guidance = excluded.angle_guidance`
          )
          .run(rec.id, rec.organization_id, rec.campaign_id, rec.step_number, rec.delay_days, rec.subject_guidance, rec.angle_guidance);
      }
      out.push(rec);
    }
    return this.listCampaignSequences(organizationId, campaignId);
  },

  // ===== Campaign Leads & Variations =====
  async listCampaignLeads(organizationId: string, campaignId: string): Promise<CampaignLead[]> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('campaign_leads')
        .select('*')
        .eq('organization_id', organizationId)
        .eq('campaign_id', campaignId)
        .order('created_at', { ascending: false });
      return (data || []) as CampaignLead[];
    }
    return sqlite
      .prepare('SELECT * FROM campaign_leads WHERE organization_id = ? AND campaign_id = ? ORDER BY created_at DESC')
      .all(organizationId, campaignId) as CampaignLead[];
  },

  async getCampaignLead(organizationId: string, campaignLeadId: string): Promise<CampaignLead | null> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('campaign_leads')
        .select('*')
        .eq('organization_id', organizationId)
        .eq('id', campaignLeadId)
        .maybeSingle();
      return (data as CampaignLead) || null;
    }
    const row = sqlite
      .prepare('SELECT * FROM campaign_leads WHERE organization_id = ? AND id = ?')
      .get(organizationId, campaignLeadId) as CampaignLead | undefined;
    return row || null;
  },

  async addLeadToCampaign(organizationId: string, campaignId: string, leadId: string): Promise<{ record: CampaignLead; created: boolean }> {
    const now = nowIso();
    if (supabaseClient && activeDriver === 'supabase') {
      const { data: existing } = await supabaseClient
        .from('campaign_leads')
        .select('*')
        .eq('campaign_id', campaignId)
        .eq('lead_id', leadId)
        .maybeSingle();
      if (existing) return { record: existing as CampaignLead, created: false };
      const rec: CampaignLead = {
        id: newId(),
        organization_id: organizationId,
        campaign_id: campaignId,
        lead_id: leadId,
        current_step: 1,
        status: 'queued',
        assigned_mailbox_id: null,
        next_send_at: null,
        last_sent_at: null,
        created_at: now,
        updated_at: now,
      };
      const { error } = await supabaseClient.from('campaign_leads').insert(rec);
      if (error) throw new Error(error.message);
      return { record: rec, created: true };
    }

    const existing = sqlite
      .prepare('SELECT * FROM campaign_leads WHERE campaign_id = ? AND lead_id = ?')
      .get(campaignId, leadId) as CampaignLead | undefined;
    if (existing) return { record: existing, created: false };
    const rec: CampaignLead = {
      id: newId(),
      organization_id: organizationId,
      campaign_id: campaignId,
      lead_id: leadId,
      current_step: 1,
      status: 'queued',
      assigned_mailbox_id: null,
      next_send_at: null,
      last_sent_at: null,
      created_at: now,
      updated_at: now,
    };
    sqlite
      .prepare(
        `INSERT INTO campaign_leads (id, organization_id, campaign_id, lead_id, current_step, status, assigned_mailbox_id, next_send_at, last_sent_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, 1, 'queued', NULL, NULL, NULL, ?, ?)`
      )
      .run(rec.id, rec.organization_id, rec.campaign_id, rec.lead_id, rec.created_at, rec.updated_at);
    return { record: rec, created: true };
  },

  async updateCampaignLead(organizationId: string, campaignLeadId: string, patch: Partial<CampaignLead>): Promise<void> {
    const now = nowIso();
    if (supabaseClient && activeDriver === 'supabase') {
      await supabaseClient
        .from('campaign_leads')
        .update({ ...patch, updated_at: now })
        .eq('organization_id', organizationId)
        .eq('id', campaignLeadId);
      return;
    }
    const existing = await this.getCampaignLead(organizationId, campaignLeadId);
    if (!existing) return;
    const merged = { ...existing, ...patch, updated_at: now };
    sqlite
      .prepare(
        `UPDATE campaign_leads SET current_step=?, status=?, assigned_mailbox_id=?, next_send_at=?, last_sent_at=?, updated_at=?
         WHERE organization_id=? AND id=?`
      )
      .run(
        merged.current_step,
        merged.status,
        merged.assigned_mailbox_id,
        merged.next_send_at,
        merged.last_sent_at,
        merged.updated_at,
        organizationId,
        campaignLeadId
      );
  },

  async markLeadCampaignsStatusByLead(organizationId: string, leadId: string, status: CampaignLead['status']): Promise<void> {
    const now = nowIso();
    if (supabaseClient && activeDriver === 'supabase') {
      await supabaseClient
        .from('campaign_leads')
        .update({ status, updated_at: now })
        .eq('organization_id', organizationId)
        .eq('lead_id', leadId)
        .in('status', ['queued', 'copy_generating', 'scheduled', 'in_sequence']);
      return;
    }
    sqlite
      .prepare(
        `UPDATE campaign_leads SET status=?, updated_at=?
         WHERE organization_id=? AND lead_id=? AND status IN ('queued','copy_generating','scheduled','in_sequence')`
      )
      .run(status, now, organizationId, leadId);
  },

  async saveEmailVariations(
    organizationId: string,
    campaignLeadId: string,
    stepNumber: number,
    variations: Array<{
      variation_index: number;
      variant_code?: VariantCode;
      angle_name: string;
      subject: string;
      body: string;
      score: number;
      evaluation_notes: string;
      is_selected: boolean;
    }>
  ): Promise<EmailVariation[]> {
    const now = nowIso();
    const saved: EmailVariation[] = [];
    for (const v of variations) {
      const code = normalizeVariantCode(v.variant_code, v.variation_index);
      const rec: EmailVariation = {
        id: newId(),
        organization_id: organizationId,
        campaign_lead_id: campaignLeadId,
        step_number: stepNumber,
        variation_index: v.variation_index,
        variant_code: code,
        angle_name: v.angle_name,
        subject: v.subject,
        body: v.body,
        score: v.score,
        evaluation_notes: v.evaluation_notes,
        is_selected: v.is_selected,
        created_at: now,
      };
      if (supabaseClient && activeDriver === 'supabase') {
        await supabaseClient
          .from('email_variations')
          .upsert(rec, { onConflict: 'campaign_lead_id,step_number,variation_index' });
      } else {
        sqlite
          .prepare(
            `INSERT INTO email_variations (id, organization_id, campaign_lead_id, step_number, variation_index, variant_code, angle_name, subject, body, score, evaluation_notes, is_selected, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(campaign_lead_id, step_number, variation_index) DO UPDATE SET
               variant_code = excluded.variant_code,
               angle_name = excluded.angle_name,
               subject = excluded.subject,
               body = excluded.body,
               score = excluded.score,
               evaluation_notes = excluded.evaluation_notes,
               is_selected = excluded.is_selected`
          )
          .run(
            rec.id,
            rec.organization_id,
            rec.campaign_lead_id,
            rec.step_number,
            rec.variation_index,
            rec.variant_code,
            rec.angle_name,
            rec.subject,
            rec.body,
            rec.score,
            rec.evaluation_notes,
            rec.is_selected ? 1 : 0,
            rec.created_at
          );
      }
      saved.push(rec);
    }
    return this.listEmailVariations(organizationId, campaignLeadId);
  },

  async listEmailVariations(organizationId: string, campaignLeadId: string): Promise<EmailVariation[]> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('email_variations')
        .select('*')
        .eq('organization_id', organizationId)
        .eq('campaign_lead_id', campaignLeadId)
        .order('step_number', { ascending: true })
        .order('variation_index', { ascending: true });
      return (data || []).map((r) => ({
        ...r,
        variant_code: normalizeVariantCode(r.variant_code, Number(r.variation_index || 1)),
        is_selected: Boolean(r.is_selected),
      })) as EmailVariation[];
    }
    const rows = sqlite
      .prepare(
        'SELECT * FROM email_variations WHERE organization_id = ? AND campaign_lead_id = ? ORDER BY step_number ASC, variation_index ASC'
      )
      .all(organizationId, campaignLeadId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      ...(r as unknown as EmailVariation),
      variant_code: normalizeVariantCode(r.variant_code, Number(r.variation_index || 1)),
      is_selected: Boolean(r.is_selected),
    }));
  },

  async selectVariation(organizationId: string, variationId: string, customSubject?: string, customBody?: string): Promise<EmailVariation | null> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { data: target } = await supabaseClient
        .from('email_variations')
        .select('*')
        .eq('organization_id', organizationId)
        .eq('id', variationId)
        .maybeSingle();
      if (!target) return null;
      await supabaseClient
        .from('email_variations')
        .update({ is_selected: false })
        .eq('campaign_lead_id', target.campaign_lead_id)
        .eq('step_number', target.step_number);
      const { data: updated } = await supabaseClient
        .from('email_variations')
        .update({
          is_selected: true,
          subject: customSubject ?? target.subject,
          body: customBody ?? target.body,
        })
        .eq('id', variationId)
        .select('*')
        .single();
      return updated as EmailVariation;
    }

    const target = sqlite
      .prepare('SELECT * FROM email_variations WHERE organization_id = ? AND id = ?')
      .get(organizationId, variationId) as Record<string, unknown> | undefined;
    if (!target) return null;
    sqlite
      .prepare('UPDATE email_variations SET is_selected = 0 WHERE campaign_lead_id = ? AND step_number = ?')
      .run(target.campaign_lead_id, target.step_number);
    sqlite
      .prepare('UPDATE email_variations SET is_selected = 1, subject = ?, body = ? WHERE id = ?')
      .run(customSubject ?? target.subject, customBody ?? target.body, variationId);
    const updated = sqlite.prepare('SELECT * FROM email_variations WHERE id = ?').get(variationId) as Record<string, unknown>;
    return { ...(updated as unknown as EmailVariation), is_selected: Boolean(updated.is_selected) };
  },

  // ===== Scheduled Emails & Events =====
  async listScheduledEmails(organizationId: string, campaignId?: string): Promise<ScheduledEmail[]> {
    if (supabaseClient && activeDriver === 'supabase') {
      let query = supabaseClient
        .from('scheduled_emails')
        .select('*')
        .eq('organization_id', organizationId);
      if (campaignId) query = query.eq('campaign_id', campaignId);
      const { data } = await query.order('scheduled_for_utc', { ascending: true });
      return (data || []) as ScheduledEmail[];
    }
    if (campaignId) {
      return sqlite
        .prepare('SELECT * FROM scheduled_emails WHERE organization_id = ? AND campaign_id = ? ORDER BY scheduled_for_utc ASC')
        .all(organizationId, campaignId) as ScheduledEmail[];
    }
    return sqlite
      .prepare('SELECT * FROM scheduled_emails WHERE organization_id = ? ORDER BY scheduled_for_utc ASC')
      .all(organizationId) as ScheduledEmail[];
  },

  async createScheduledEmail(input: Omit<ScheduledEmail, 'id' | 'created_at' | 'updated_at'>): Promise<ScheduledEmail | null> {
    const now = nowIso();
    const rec: ScheduledEmail = {
      id: newId(),
      ...input,
      variant_code: normalizeVariantCode(input.variant_code, 1),
      framework_name: input.framework_name || '',
      created_at: now,
      updated_at: now,
    };
    if (supabaseClient && activeDriver === 'supabase') {
      const { data: existing } = await supabaseClient
        .from('scheduled_emails')
        .select('id')
        .eq('idempotency_key', rec.idempotency_key)
        .maybeSingle();
      if (existing) return null;
      const { error } = await supabaseClient.from('scheduled_emails').insert(rec);
      if (error) return null;
      return rec;
    }
    const existing = sqlite
      .prepare('SELECT id FROM scheduled_emails WHERE idempotency_key = ?')
      .get(rec.idempotency_key);
    if (existing) return null;
    sqlite
      .prepare(
        `INSERT INTO scheduled_emails (id, organization_id, campaign_id, campaign_lead_id, lead_id, mailbox_id, step_number, variant_code, framework_name, subject, body, scheduled_for_utc, status, idempotency_key, unsubscribe_token, retry_count, next_retry_at, last_error, message_id, sent_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        rec.id,
        rec.organization_id,
        rec.campaign_id,
        rec.campaign_lead_id,
        rec.lead_id,
        rec.mailbox_id,
        rec.step_number,
        rec.variant_code,
        rec.framework_name,
        rec.subject,
        rec.body,
        rec.scheduled_for_utc,
        rec.status,
        rec.idempotency_key,
        rec.unsubscribe_token,
        rec.retry_count,
        rec.next_retry_at,
        rec.last_error,
        rec.message_id,
        rec.sent_at,
        rec.created_at,
        rec.updated_at
      );
    return rec;
  },

  async listDueScheduledEmails(nowUtc: string): Promise<ScheduledEmail[]> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('scheduled_emails')
        .select('*')
        .eq('status', 'pending')
        .lte('scheduled_for_utc', nowUtc)
        .order('scheduled_for_utc', { ascending: true })
        .limit(25);
      return (data || []) as ScheduledEmail[];
    }
    return sqlite
      .prepare(
        `SELECT * FROM scheduled_emails
         WHERE status = 'pending' AND scheduled_for_utc <= ?
         ORDER BY scheduled_for_utc ASC LIMIT 25`
      )
      .all(nowUtc) as ScheduledEmail[];
  },

  async claimScheduledEmail(id: string): Promise<boolean> {
    const now = nowIso();
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('scheduled_emails')
        .update({ status: 'processing', updated_at: now })
        .eq('id', id)
        .eq('status', 'pending')
        .select('id');
      return Array.isArray(data) && data.length > 0;
    }
    const info = sqlite
      .prepare("UPDATE scheduled_emails SET status = 'processing', updated_at = ? WHERE id = ? AND status = 'pending'")
      .run(now, id);
    return info.changes > 0;
  },

  async updateScheduledEmail(id: string, patch: Partial<ScheduledEmail>): Promise<void> {
    const now = nowIso();
    if (supabaseClient && activeDriver === 'supabase') {
      await supabaseClient.from('scheduled_emails').update({ ...patch, updated_at: now }).eq('id', id);
      return;
    }
    const existing = sqlite.prepare('SELECT * FROM scheduled_emails WHERE id = ?').get(id) as ScheduledEmail | undefined;
    if (!existing) return;
    const m = { ...existing, ...patch, updated_at: now };
    sqlite
      .prepare(
        `UPDATE scheduled_emails SET mailbox_id=?, subject=?, body=?, scheduled_for_utc=?, status=?, retry_count=?, next_retry_at=?, last_error=?, message_id=?, sent_at=?, updated_at=?
         WHERE id=?`
      )
      .run(
        m.mailbox_id,
        m.subject,
        m.body,
        m.scheduled_for_utc,
        m.status,
        m.retry_count,
        m.next_retry_at,
        m.last_error,
        m.message_id,
        m.sent_at,
        m.updated_at,
        id
      );
  },

  async cancelPendingEmailsForLead(organizationId: string, leadId: string, campaignId?: string): Promise<void> {
    const now = nowIso();
    if (supabaseClient && activeDriver === 'supabase') {
      let query = supabaseClient
        .from('scheduled_emails')
        .update({ status: 'cancelled', updated_at: now })
        .eq('organization_id', organizationId)
        .eq('lead_id', leadId)
        .eq('status', 'pending');
      if (campaignId) query = query.eq('campaign_id', campaignId);
      await query;
      return;
    }
    if (campaignId) {
      sqlite
        .prepare("UPDATE scheduled_emails SET status = 'cancelled', updated_at = ? WHERE organization_id = ? AND lead_id = ? AND campaign_id = ? AND status = 'pending'")
        .run(now, organizationId, leadId, campaignId);
    } else {
      sqlite
        .prepare("UPDATE scheduled_emails SET status = 'cancelled', updated_at = ? WHERE organization_id = ? AND lead_id = ? AND status = 'pending'")
        .run(now, organizationId, leadId);
    }
  },

  async cancelPendingEmailsForCampaign(organizationId: string, campaignId: string): Promise<void> {
    const now = nowIso();
    if (supabaseClient && activeDriver === 'supabase') {
      await supabaseClient
        .from('scheduled_emails')
        .update({ status: 'cancelled', updated_at: now })
        .eq('organization_id', organizationId)
        .eq('campaign_id', campaignId)
        .eq('status', 'pending');
      return;
    }
    sqlite
      .prepare("UPDATE scheduled_emails SET status = 'cancelled', updated_at = ? WHERE organization_id = ? AND campaign_id = ? AND status = 'pending'")
      .run(now, organizationId, campaignId);
  },

  async findScheduledEmailByUnsubscribeToken(token: string): Promise<ScheduledEmail | null> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('scheduled_emails')
        .select('*')
        .eq('unsubscribe_token', token)
        .maybeSingle();
      return (data as ScheduledEmail) || null;
    }
    const row = sqlite
      .prepare('SELECT * FROM scheduled_emails WHERE unsubscribe_token = ?')
      .get(token) as ScheduledEmail | undefined;
    return row || null;
  },

  async findScheduledEmailById(id: string): Promise<ScheduledEmail | null> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient.from('scheduled_emails').select('*').eq('id', id).maybeSingle();
      return (data as ScheduledEmail) || null;
    }
    const row = sqlite.prepare('SELECT * FROM scheduled_emails WHERE id = ?').get(id) as ScheduledEmail | undefined;
    return row || null;
  },

  async recordEmailEvent(input: Omit<EmailEvent, 'id' | 'created_at'>): Promise<EmailEvent> {
    const rec: EmailEvent = {
      id: newId(),
      ...input,
      created_at: nowIso(),
    };
    if (supabaseClient && activeDriver === 'supabase') {
      await supabaseClient.from('email_events').insert(rec);
      return rec;
    }
    sqlite
      .prepare(
        'INSERT INTO email_events (id, organization_id, scheduled_email_id, campaign_id, lead_id, mailbox_id, event_type, metadata, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .run(
        rec.id,
        rec.organization_id,
        rec.scheduled_email_id,
        rec.campaign_id,
        rec.lead_id,
        rec.mailbox_id,
        rec.event_type,
        JSON.stringify(rec.metadata || {}),
        rec.created_at
      );
    return rec;
  },

  async listEmailEvents(organizationId: string, limit = 500): Promise<EmailEvent[]> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('email_events')
        .select('*')
        .eq('organization_id', organizationId)
        .order('created_at', { ascending: false })
        .limit(limit);
      return (data || []) as EmailEvent[];
    }
    const rows = sqlite
      .prepare('SELECT * FROM email_events WHERE organization_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(organizationId, limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      organization_id: String(r.organization_id),
      scheduled_email_id: r.scheduled_email_id ? String(r.scheduled_email_id) : null,
      campaign_id: r.campaign_id ? String(r.campaign_id) : null,
      lead_id: r.lead_id ? String(r.lead_id) : null,
      mailbox_id: r.mailbox_id ? String(r.mailbox_id) : null,
      event_type: r.event_type as EmailEvent['event_type'],
      metadata: parseJson<Record<string, unknown>>(r.metadata, {}),
      created_at: String(r.created_at),
    }));
  },

  // ===== Suppression =====
  async isSuppressed(organizationId: string, email: string, campaignId?: string): Promise<boolean> {
    const norm = email.trim().toLowerCase();
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('suppression_records')
        .select('id, scope, campaign_id')
        .eq('organization_id', organizationId)
        .eq('email', norm);
      return (data || []).some(
        (r) => r.scope === 'global' || (campaignId && r.scope === 'campaign' && r.campaign_id === campaignId)
      );
    }
    const rows = sqlite
      .prepare('SELECT scope, campaign_id FROM suppression_records WHERE organization_id = ? AND email = ?')
      .all(organizationId, norm) as Array<{ scope: string; campaign_id: string | null }>;
    return rows.some(
      (r) => r.scope === 'global' || (campaignId && r.scope === 'campaign' && r.campaign_id === campaignId)
    );
  },

  async listSuppressionRecords(organizationId: string): Promise<SuppressionRecord[]> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('suppression_records')
        .select('*')
        .eq('organization_id', organizationId)
        .order('created_at', { ascending: false });
      return (data || []) as SuppressionRecord[];
    }
    return sqlite
      .prepare('SELECT * FROM suppression_records WHERE organization_id = ? ORDER BY created_at DESC')
      .all(organizationId) as SuppressionRecord[];
  },

  async addSuppressionRecord(
    organizationId: string,
    input: Omit<SuppressionRecord, 'id' | 'organization_id' | 'created_at'>
  ): Promise<SuppressionRecord> {
    const rec: SuppressionRecord = {
      id: newId(),
      organization_id: organizationId,
      ...input,
      email: input.email.trim().toLowerCase(),
      created_at: nowIso(),
    };
    if (supabaseClient && activeDriver === 'supabase') {
      await supabaseClient.from('suppression_records').insert(rec);
    } else {
      sqlite
        .prepare(
          'INSERT INTO suppression_records (id, organization_id, email, scope, campaign_id, reason, source, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run(
          rec.id,
          rec.organization_id,
          rec.email,
          rec.scope,
          rec.campaign_id,
          rec.reason,
          rec.source,
          rec.notes,
          rec.created_at
        );
    }
    return rec;
  },

  async deleteSuppressionRecord(organizationId: string, id: string): Promise<boolean> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { error } = await supabaseClient
        .from('suppression_records')
        .delete()
        .eq('organization_id', organizationId)
        .eq('id', id);
      return !error;
    }
    const info = sqlite
      .prepare('DELETE FROM suppression_records WHERE organization_id = ? AND id = ?')
      .run(organizationId, id);
    return info.changes > 0;
  },

  // ===== Conversations & Messages (Unified Inbox) =====
  async listConversations(organizationId: string): Promise<Conversation[]> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('conversations')
        .select('*')
        .eq('organization_id', organizationId)
        .order('last_message_at', { ascending: false });
      return (data || []).map((r) => ({
        ...(r as Conversation),
        is_read: Boolean(r.is_read),
        is_archived: Boolean(r.is_archived),
      }));
    }
    const rows = sqlite
      .prepare('SELECT * FROM conversations WHERE organization_id = ? ORDER BY last_message_at DESC')
      .all(organizationId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      ...(r as unknown as Conversation),
      is_read: Boolean(r.is_read),
      is_archived: Boolean(r.is_archived),
    }));
  },

  async getConversation(organizationId: string, id: string): Promise<Conversation | null> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('conversations')
        .select('*')
        .eq('organization_id', organizationId)
        .eq('id', id)
        .maybeSingle();
      return data ? ({ ...data, is_read: Boolean(data.is_read), is_archived: Boolean(data.is_archived) } as Conversation) : null;
    }
    const row = sqlite
      .prepare('SELECT * FROM conversations WHERE organization_id = ? AND id = ?')
      .get(organizationId, id) as Record<string, unknown> | undefined;
    return row ? ({ ...(row as unknown as Conversation), is_read: Boolean(row.is_read), is_archived: Boolean(row.is_archived) }) : null;
  },

  async findOrCreateConversation(
    organizationId: string,
    input: {
      prospect_email: string;
      prospect_name?: string;
      lead_id?: string | null;
      campaign_id?: string | null;
      mailbox_id?: string | null;
      subject: string;
    }
  ): Promise<Conversation> {
    const norm = input.prospect_email.trim().toLowerCase();
    if (supabaseClient && activeDriver === 'supabase') {
      const { data: existing } = await supabaseClient
        .from('conversations')
        .select('*')
        .eq('organization_id', organizationId)
        .eq('prospect_email', norm)
        .order('last_message_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (existing) return existing as Conversation;
    } else {
      const existing = sqlite
        .prepare('SELECT * FROM conversations WHERE organization_id = ? AND prospect_email = ? ORDER BY last_message_at DESC LIMIT 1')
        .get(organizationId, norm) as Record<string, unknown> | undefined;
      if (existing) {
        return { ...(existing as unknown as Conversation), is_read: Boolean(existing.is_read), is_archived: Boolean(existing.is_archived) };
      }
    }

    const now = nowIso();
    const conv: Conversation = {
      id: newId(),
      organization_id: organizationId,
      lead_id: input.lead_id ?? null,
      campaign_id: input.campaign_id ?? null,
      mailbox_id: input.mailbox_id ?? null,
      prospect_email: norm,
      prospect_name: input.prospect_name || norm,
      subject: input.subject || '(No Subject)',
      classification: 'Other',
      classification_confidence: 0,
      classification_reason: '',
      is_read: false,
      is_archived: false,
      last_message_at: now,
      created_at: now,
    };
    if (supabaseClient && activeDriver === 'supabase') {
      await supabaseClient.from('conversations').insert(conv);
    } else {
      sqlite
        .prepare(
          `INSERT INTO conversations (id, organization_id, lead_id, campaign_id, mailbox_id, prospect_email, prospect_name, subject, classification, classification_confidence, classification_reason, is_read, is_archived, last_message_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '', 0, 0, ?, ?)`
        )
        .run(
          conv.id,
          conv.organization_id,
          conv.lead_id,
          conv.campaign_id,
          conv.mailbox_id,
          conv.prospect_email,
          conv.prospect_name,
          conv.subject,
          conv.classification,
          conv.last_message_at,
          conv.created_at
        );
    }
    return conv;
  },

  async updateConversation(organizationId: string, id: string, patch: Partial<Conversation>): Promise<Conversation | null> {
    const existing = await this.getConversation(organizationId, id);
    if (!existing) return null;
    const merged = { ...existing, ...patch };
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('conversations')
        .update(patch)
        .eq('organization_id', organizationId)
        .eq('id', id)
        .select('*')
        .single();
      return data as Conversation;
    }
    sqlite
      .prepare(
        `UPDATE conversations SET lead_id=?, campaign_id=?, mailbox_id=?, classification=?, classification_confidence=?, classification_reason=?, is_read=?, is_archived=?, last_message_at=?
         WHERE organization_id=? AND id=?`
      )
      .run(
        merged.lead_id,
        merged.campaign_id,
        merged.mailbox_id,
        merged.classification,
        merged.classification_confidence,
        merged.classification_reason,
        merged.is_read ? 1 : 0,
        merged.is_archived ? 1 : 0,
        merged.last_message_at,
        organizationId,
        id
      );
    return merged;
  },

  async listMessages(organizationId: string, conversationId: string): Promise<Message[]> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('messages')
        .select('*')
        .eq('organization_id', organizationId)
        .eq('conversation_id', conversationId)
        .order('received_at', { ascending: true });
      return (data || []) as Message[];
    }
    return sqlite
      .prepare('SELECT * FROM messages WHERE organization_id = ? AND conversation_id = ? ORDER BY received_at ASC')
      .all(organizationId, conversationId) as Message[];
  },

  async addMessage(input: Omit<Message, 'id'>): Promise<{ message: Message; duplicate: boolean }> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { data: existing } = await supabaseClient
        .from('messages')
        .select('*')
        .eq('message_id', input.message_id)
        .maybeSingle();
      if (existing) return { message: existing as Message, duplicate: true };
      const msg: Message = { id: newId(), ...input };
      const { error } = await supabaseClient.from('messages').insert(msg);
      if (error) return { message: msg, duplicate: true };
      return { message: msg, duplicate: false };
    }

    const existing = sqlite.prepare('SELECT * FROM messages WHERE message_id = ?').get(input.message_id) as Message | undefined;
    if (existing) return { message: existing, duplicate: true };
    const msg: Message = { id: newId(), ...input };
    sqlite
      .prepare(
        `INSERT INTO messages (id, organization_id, conversation_id, direction, from_email, to_email, subject, body_text, body_html, message_id, in_reply_to, received_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        msg.id,
        msg.organization_id,
        msg.conversation_id,
        msg.direction,
        msg.from_email,
        msg.to_email,
        msg.subject,
        msg.body_text,
        msg.body_html,
        msg.message_id,
        msg.in_reply_to,
        msg.received_at
      );
    return { message: msg, duplicate: false };
  },

  // ===== Knowledge Base & Embeddings =====
  async listKnowledge(organizationId: string): Promise<KnowledgeEntry[]> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('knowledge_base')
        .select('*')
        .eq('organization_id', organizationId)
        .order('updated_at', { ascending: false });
      return (data || []) as KnowledgeEntry[];
    }
    return sqlite
      .prepare('SELECT * FROM knowledge_base WHERE organization_id = ? ORDER BY updated_at DESC')
      .all(organizationId) as KnowledgeEntry[];
  },

  async createKnowledgeEntry(
    input: Omit<KnowledgeEntry, 'id' | 'created_at' | 'updated_at'>
  ): Promise<KnowledgeEntry> {
    const now = nowIso();
    const entry: KnowledgeEntry = {
      id: newId(),
      ...input,
      created_at: now,
      updated_at: now,
    };
    if (supabaseClient && activeDriver === 'supabase') {
      await supabaseClient.from('knowledge_base').insert(entry);
    } else {
      sqlite
        .prepare(
          'INSERT INTO knowledge_base (id, organization_id, title, category, content, status, chunk_count, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run(
          entry.id,
          entry.organization_id,
          entry.title,
          entry.category,
          entry.content,
          entry.status,
          entry.chunk_count,
          entry.created_at,
          entry.updated_at
        );
    }
    return entry;
  },

  async updateKnowledgeEntry(organizationId: string, id: string, patch: Partial<KnowledgeEntry>): Promise<KnowledgeEntry | null> {
    const now = nowIso();
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('knowledge_base')
        .update({ ...patch, updated_at: now })
        .eq('organization_id', organizationId)
        .eq('id', id)
        .select('*')
        .maybeSingle();
      return (data as KnowledgeEntry) || null;
    }
    const existing = sqlite
      .prepare('SELECT * FROM knowledge_base WHERE organization_id = ? AND id = ?')
      .get(organizationId, id) as KnowledgeEntry | undefined;
    if (!existing) return null;
    const m = { ...existing, ...patch, updated_at: now };
    sqlite
      .prepare('UPDATE knowledge_base SET title=?, category=?, content=?, status=?, chunk_count=?, updated_at=? WHERE organization_id=? AND id=?')
      .run(m.title, m.category, m.content, m.status, m.chunk_count, m.updated_at, organizationId, id);
    return m;
  },

  async deleteKnowledgeEntry(organizationId: string, id: string): Promise<boolean> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { error } = await supabaseClient
        .from('knowledge_base')
        .delete()
        .eq('organization_id', organizationId)
        .eq('id', id);
      return !error;
    }
    const info = sqlite
      .prepare('DELETE FROM knowledge_base WHERE organization_id = ? AND id = ?')
      .run(organizationId, id);
    return info.changes > 0;
  },

  async replaceKnowledgeEmbeddings(
    organizationId: string,
    knowledgeId: string,
    chunks: Array<{ chunk_index: number; chunk_text: string; embedding: number[] }>
  ): Promise<void> {
    const now = nowIso();
    if (supabaseClient && activeDriver === 'supabase') {
      await supabaseClient.from('knowledge_embeddings').delete().eq('knowledge_id', knowledgeId);
      if (chunks.length > 0) {
        await supabaseClient.from('knowledge_embeddings').insert(
          chunks.map((c) => ({
            id: newId(),
            organization_id: organizationId,
            knowledge_id: knowledgeId,
            chunk_index: c.chunk_index,
            chunk_text: c.chunk_text,
            embedding: c.embedding.length === 768 ? c.embedding : null,
            created_at: now,
          }))
        );
      }
      return;
    }
    sqlite.prepare('DELETE FROM knowledge_embeddings WHERE knowledge_id = ?').run(knowledgeId);
    const stmt = sqlite.prepare(
      'INSERT INTO knowledge_embeddings (id, organization_id, knowledge_id, chunk_index, chunk_text, embedding, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    for (const c of chunks) {
      stmt.run(newId(), organizationId, knowledgeId, c.chunk_index, c.chunk_text, JSON.stringify(c.embedding), now);
    }
  },

  async listKnowledgeEmbeddings(organizationId: string): Promise<KnowledgeEmbedding[]> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('knowledge_embeddings')
        .select('*')
        .eq('organization_id', organizationId);
      return (data || []).map((r) => ({
        ...(r as unknown as KnowledgeEmbedding),
        embedding: parseJson<number[]>(r.embedding, []),
      }));
    }
    const rows = sqlite
      .prepare('SELECT * FROM knowledge_embeddings WHERE organization_id = ?')
      .all(organizationId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      organization_id: String(r.organization_id),
      knowledge_id: String(r.knowledge_id),
      chunk_index: Number(r.chunk_index),
      chunk_text: String(r.chunk_text),
      embedding: parseJson<number[]>(r.embedding, []),
      created_at: String(r.created_at),
    }));
  },

  // ===== AI Agents & Prompt Versioning =====
  async listAgentsWithConfigs(
    organizationId: string
  ): Promise<Array<AIAgent & { config: AgentConfiguration; versions: PromptVersion[] }>> {
    const mapCfg = (raw: Record<string, unknown>): AgentConfiguration => ({
      id: String(raw.id),
      organization_id: String(raw.organization_id),
      agent_id: String(raw.agent_id),
      model: String(raw.model || 'gemini-4-hydrogen'),
      fallback_model: raw.fallback_model !== undefined && raw.fallback_model !== null ? String(raw.fallback_model) : 'gemini-3.1-flash-lite',
      key_pool_mode: (raw.key_pool_mode === 'specific_keys' ? 'specific_keys' : 'all_eligible') as AgentKeyPoolMode,
      assigned_key_ids: parseJson<string[]>(raw.assigned_key_ids, []),
      max_retries: Number(raw.max_retries ?? 2),
      retry_backoff_ms: Number(raw.retry_backoff_ms ?? 1200),
      last_model_check_status: String(raw.last_model_check_status || 'unverified'),
      last_model_checked_at: raw.last_model_checked_at ? String(raw.last_model_checked_at) : null,
      system_instructions: String(raw.system_instructions || ''),
      temperature: Number(raw.temperature ?? 0.4),
      thinking_level: (raw.thinking_level as AgentConfiguration['thinking_level']) || 'LOW',
      active_version: Number(raw.active_version ?? 1),
      updated_at: String(raw.updated_at || nowIso()),
    });

    if (supabaseClient && activeDriver === 'supabase') {
      const { data: agents } = await supabaseClient
        .from('ai_agents')
        .select('*')
        .eq('organization_id', organizationId)
        .order('created_at', { ascending: true });
      const { data: configs } = await supabaseClient
        .from('agent_configurations')
        .select('*')
        .eq('organization_id', organizationId);
      const { data: versions } = await supabaseClient
        .from('prompt_versions')
        .select('*')
        .eq('organization_id', organizationId)
        .order('version_number', { ascending: false });
      return (agents || []).map((a) => {
        const rawCfg = (configs || []).find((c) => c.agent_id === a.id) as Record<string, unknown>;
        return {
          ...(a as AIAgent),
          is_enabled: Boolean(a.is_enabled),
          config: mapCfg(rawCfg || {}),
          versions: (versions || []).filter((v) => v.agent_id === a.id) as PromptVersion[],
        };
      });
    }

    const agents = sqlite
      .prepare('SELECT * FROM ai_agents WHERE organization_id = ? ORDER BY created_at ASC')
      .all(organizationId) as Array<Record<string, unknown>>;
    const configs = sqlite
      .prepare('SELECT * FROM agent_configurations WHERE organization_id = ?')
      .all(organizationId) as Array<Record<string, unknown>>;
    const versions = sqlite
      .prepare('SELECT * FROM prompt_versions WHERE organization_id = ? ORDER BY version_number DESC')
      .all(organizationId) as PromptVersion[];

    return agents.map((a) => {
      const rawCfg = configs.find((c) => String(c.agent_id) === String(a.id)) || {};
      return {
        id: String(a.id),
        organization_id: String(a.organization_id),
        slug: a.slug as AgentSlug,
        name: String(a.name),
        description: String(a.description),
        is_enabled: Boolean(a.is_enabled),
        created_at: String(a.created_at),
        config: mapCfg(rawCfg),
        versions: versions.filter((v) => v.agent_id === String(a.id)),
      };
    });
  },

  async getAgentConfigBySlug(
    organizationId: string,
    slug: AgentSlug
  ): Promise<{ agent: AIAgent; config: AgentConfiguration } | null> {
    const all = await this.listAgentsWithConfigs(organizationId);
    const found = all.find((a) => a.slug === slug);
    if (!found || !found.config) return null;
    return { agent: found, config: found.config };
  },

  async updateAgentConfig(
    organizationId: string,
    agentId: string,
    input: {
      is_enabled?: boolean;
      model?: string;
      fallback_model?: string;
      key_pool_mode?: AgentKeyPoolMode;
      assigned_key_ids?: string[];
      max_retries?: number;
      retry_backoff_ms?: number;
      last_model_check_status?: string;
      last_model_checked_at?: string | null;
      system_instructions?: string;
      temperature?: number;
      thinking_level?: 'LOW' | 'MEDIUM' | 'HIGH';
      change_note?: string;
      updated_by: string;
    }
  ): Promise<void> {
    const now = nowIso();
    const agents = await this.listAgentsWithConfigs(organizationId);
    const target = agents.find((a) => a.id === agentId);
    if (!target || !target.config) throw new Error('Agent not found.');

    const nextVersion = target.config.active_version + 1;
    const nextModel = input.model ?? target.config.model;
    const nextFallbackModel = input.fallback_model !== undefined ? input.fallback_model : target.config.fallback_model;
    const nextPoolMode = input.key_pool_mode ?? target.config.key_pool_mode;
    const nextAssignedKeyIds = input.assigned_key_ids ?? target.config.assigned_key_ids;
    const nextMaxRetries =
      input.max_retries !== undefined ? Math.min(5, Math.max(0, Number(input.max_retries))) : target.config.max_retries;
    const nextRetryBackoff =
      input.retry_backoff_ms !== undefined
        ? Math.min(10000, Math.max(250, Number(input.retry_backoff_ms)))
        : target.config.retry_backoff_ms;
    const nextModelCheckStatus = input.last_model_check_status ?? target.config.last_model_check_status;
    const nextModelCheckedAt =
      input.last_model_checked_at !== undefined ? input.last_model_checked_at : target.config.last_model_checked_at;
    const nextInstructions = input.system_instructions ?? target.config.system_instructions;
    const nextTemp = input.temperature ?? target.config.temperature;
    const nextThinking = input.thinking_level ?? target.config.thinking_level;
    const nextEnabled = input.is_enabled ?? target.is_enabled;

    const promptChanged =
      nextModel !== target.config.model ||
      nextInstructions !== target.config.system_instructions ||
      nextTemp !== target.config.temperature;

    if (supabaseClient && activeDriver === 'supabase') {
      await supabaseClient.from('ai_agents').update({ is_enabled: nextEnabled }).eq('id', agentId);
      await supabaseClient
        .from('agent_configurations')
        .update({
          model: nextModel,
          fallback_model: nextFallbackModel,
          key_pool_mode: nextPoolMode,
          assigned_key_ids: nextAssignedKeyIds,
          max_retries: nextMaxRetries,
          retry_backoff_ms: nextRetryBackoff,
          last_model_check_status: nextModelCheckStatus,
          last_model_checked_at: nextModelCheckedAt,
          system_instructions: nextInstructions,
          temperature: nextTemp,
          thinking_level: nextThinking,
          active_version: promptChanged ? nextVersion : target.config.active_version,
          updated_at: now,
        })
        .eq('agent_id', agentId);
      if (promptChanged) {
        await supabaseClient.from('prompt_versions').insert({
          id: newId(),
          organization_id: organizationId,
          agent_id: agentId,
          version_number: nextVersion,
          model: nextModel,
          system_instructions: nextInstructions,
          temperature: nextTemp,
          change_note: input.change_note || 'Updated from AI Agent Studio',
          created_by: input.updated_by,
          created_at: now,
        });
      }
      return;
    }

    sqlite.prepare('UPDATE ai_agents SET is_enabled = ? WHERE id = ?').run(nextEnabled ? 1 : 0, agentId);
    sqlite
      .prepare(
        `UPDATE agent_configurations
         SET model=?, fallback_model=?, key_pool_mode=?, assigned_key_ids=?, max_retries=?, retry_backoff_ms=?, last_model_check_status=?, last_model_checked_at=?, system_instructions=?, temperature=?, thinking_level=?, active_version=?, updated_at=?
         WHERE agent_id=?`
      )
      .run(
        nextModel,
        nextFallbackModel,
        nextPoolMode,
        JSON.stringify(nextAssignedKeyIds),
        nextMaxRetries,
        nextRetryBackoff,
        nextModelCheckStatus,
        nextModelCheckedAt,
        nextInstructions,
        nextTemp,
        nextThinking,
        promptChanged ? nextVersion : target.config.active_version,
        now,
        agentId
      );
    if (promptChanged) {
      sqlite
        .prepare(
          'INSERT INTO prompt_versions (id, organization_id, agent_id, version_number, model, system_instructions, temperature, change_note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run(
          newId(),
          organizationId,
          agentId,
          nextVersion,
          nextModel,
          nextInstructions,
          nextTemp,
          input.change_note || 'Updated from AI Agent Studio',
          input.updated_by,
          now
        );
    }
  },

  // ===== Background Jobs =====
  async enqueueJob(
    organizationId: string,
    jobType: BackgroundJob['job_type'],
    payload: Record<string, unknown>,
    runAt?: string
  ): Promise<BackgroundJob> {
    const now = nowIso();
    const job: BackgroundJob = {
      id: newId(),
      organization_id: organizationId,
      job_type: jobType,
      payload,
      status: 'pending',
      attempts: 0,
      max_attempts: 3,
      run_at: runAt || now,
      locked_at: null,
      last_error: '',
      created_at: now,
      updated_at: now,
    };
    if (supabaseClient && activeDriver === 'supabase') {
      await supabaseClient.from('background_jobs').insert(job);
    } else {
      sqlite
        .prepare(
          'INSERT INTO background_jobs (id, organization_id, job_type, payload, status, attempts, max_attempts, run_at, locked_at, last_error, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, 3, ?, NULL, ?, ?, ?)'
        )
        .run(
          job.id,
          job.organization_id,
          job.job_type,
          JSON.stringify(job.payload),
          job.status,
          job.run_at,
          job.last_error,
          job.created_at,
          job.updated_at
        );
    }
    return job;
  },

  async listDueJobs(nowUtc: string, limit = 15): Promise<BackgroundJob[]> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('background_jobs')
        .select('*')
        .eq('status', 'pending')
        .lte('run_at', nowUtc)
        .order('run_at', { ascending: true })
        .limit(limit);
      return (data || []) as BackgroundJob[];
    }
    const rows = sqlite
      .prepare("SELECT * FROM background_jobs WHERE status = 'pending' AND run_at <= ? ORDER BY run_at ASC LIMIT ?")
      .all(nowUtc, limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      ...(r as unknown as BackgroundJob),
      payload: parseJson<Record<string, unknown>>(r.payload, {}),
    }));
  },

  async claimBackgroundJob(id: string): Promise<boolean> {
    const now = nowIso();
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('background_jobs')
        .update({ status: 'running', locked_at: now, updated_at: now })
        .eq('id', id)
        .eq('status', 'pending')
        .select('id');
      return Array.isArray(data) && data.length > 0;
    }
    const info = sqlite
      .prepare("UPDATE background_jobs SET status = 'running', locked_at = ?, updated_at = ? WHERE id = ? AND status = 'pending'")
      .run(now, now, id);
    return info.changes > 0;
  },

  async updateJob(id: string, patch: Partial<BackgroundJob>): Promise<void> {
    const now = nowIso();
    if (supabaseClient && activeDriver === 'supabase') {
      await supabaseClient.from('background_jobs').update({ ...patch, updated_at: now }).eq('id', id);
      return;
    }
    const existing = sqlite.prepare('SELECT * FROM background_jobs WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) return;
    const m = {
      status: patch.status ?? String(existing.status),
      attempts: patch.attempts ?? Number(existing.attempts),
      run_at: patch.run_at ?? String(existing.run_at),
      locked_at: patch.locked_at !== undefined ? patch.locked_at : (existing.locked_at ? String(existing.locked_at) : null),
      last_error: patch.last_error ?? String(existing.last_error || ''),
    };
    sqlite
      .prepare('UPDATE background_jobs SET status=?, attempts=?, run_at=?, locked_at=?, last_error=?, updated_at=? WHERE id=?')
      .run(m.status, m.attempts, m.run_at, m.locked_at, m.last_error, now, id);
  },

  async listRecentJobs(organizationId: string, limit = 30): Promise<BackgroundJob[]> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('background_jobs')
        .select('*')
        .eq('organization_id', organizationId)
        .order('created_at', { ascending: false })
        .limit(limit);
      return (data || []) as BackgroundJob[];
    }
    const rows = sqlite
      .prepare('SELECT * FROM background_jobs WHERE organization_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(organizationId, limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      ...(r as unknown as BackgroundJob),
      payload: parseJson<Record<string, unknown>>(r.payload, {}),
    }));
  },

  async resetStaleRunningJobs(): Promise<void> {
    const now = nowIso();
    if (supabaseClient && activeDriver === 'supabase') {
      await supabaseClient
        .from('background_jobs')
        .update({ status: 'pending', locked_at: null, updated_at: now })
        .eq('status', 'running');
      await supabaseClient
        .from('scheduled_emails')
        .update({ status: 'pending', updated_at: now })
        .eq('status', 'processing');
      return;
    }
    sqlite.prepare("UPDATE background_jobs SET status = 'pending', locked_at = NULL, updated_at = ? WHERE status = 'running'").run(now);
    sqlite.prepare("UPDATE scheduled_emails SET status = 'pending', updated_at = ? WHERE status = 'processing'").run(now);
  },

  // ===== Activity Logs & Notifications =====
  async logActivity(input: Omit<ActivityLog, 'id' | 'created_at'>): Promise<ActivityLog> {
    const rec: ActivityLog = {
      id: newId(),
      ...input,
      created_at: nowIso(),
    };
    if (supabaseClient && activeDriver === 'supabase') {
      await supabaseClient.from('activity_logs').insert(rec);
    } else {
      sqlite
        .prepare(
          'INSERT INTO activity_logs (id, organization_id, actor_id, entity_type, entity_id, action, summary, level, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run(
          rec.id,
          rec.organization_id,
          rec.actor_id,
          rec.entity_type,
          rec.entity_id,
          rec.action,
          rec.summary,
          rec.level,
          rec.created_at
        );
    }
    return rec;
  },

  async listActivityLogs(organizationId: string, limit = 50): Promise<ActivityLog[]> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('activity_logs')
        .select('*')
        .eq('organization_id', organizationId)
        .order('created_at', { ascending: false })
        .limit(limit);
      return (data || []) as ActivityLog[];
    }
    return sqlite
      .prepare('SELECT * FROM activity_logs WHERE organization_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(organizationId, limit) as ActivityLog[];
  },

  async createNotification(input: Omit<NotificationRecord, 'id' | 'created_at'>): Promise<NotificationRecord> {
    const rec: NotificationRecord = {
      id: newId(),
      ...input,
      created_at: nowIso(),
    };
    if (supabaseClient && activeDriver === 'supabase') {
      await supabaseClient.from('notifications').insert(rec);
    } else {
      sqlite
        .prepare(
          'INSERT INTO notifications (id, organization_id, type, title, message, is_read, sent_to_discord, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run(
          rec.id,
          rec.organization_id,
          rec.type,
          rec.title,
          rec.message,
          rec.is_read ? 1 : 0,
          rec.sent_to_discord ? 1 : 0,
          rec.created_at
        );
    }
    return rec;
  },

  async listNotifications(organizationId: string, limit = 30): Promise<NotificationRecord[]> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('notifications')
        .select('*')
        .eq('organization_id', organizationId)
        .order('created_at', { ascending: false })
        .limit(limit);
      return (data || []) as NotificationRecord[];
    }
    const rows = sqlite
      .prepare('SELECT * FROM notifications WHERE organization_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(organizationId, limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      ...(r as unknown as NotificationRecord),
      is_read: Boolean(r.is_read),
      sent_to_discord: Boolean(r.sent_to_discord),
    }));
  },

  // ===== Auto-Learning Insights & A/B Variant Performance =====
  async listLearningInsights(organizationId: string, activeOnly = false): Promise<LearningInsight[]> {
    if (supabaseClient && activeDriver === 'supabase') {
      let query = supabaseClient
        .from('learning_insights')
        .select('*')
        .eq('organization_id', organizationId);
      if (activeOnly) query = query.eq('is_active', true);
      const { data } = await query.order('created_at', { ascending: false });
      return (data || []).map((r) => ({
        ...(r as LearningInsight),
        is_active: Boolean(r.is_active),
      }));
    }
    const rows = (activeOnly
      ? sqlite
          .prepare('SELECT * FROM learning_insights WHERE organization_id = ? AND is_active = 1 ORDER BY created_at DESC')
          .all(organizationId)
      : sqlite
          .prepare('SELECT * FROM learning_insights WHERE organization_id = ? ORDER BY created_at DESC')
          .all(organizationId)) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      ...(r as unknown as LearningInsight),
      is_active: Boolean(r.is_active),
    }));
  },

  async createLearningInsight(
    organizationId: string,
    input: Omit<LearningInsight, 'id' | 'organization_id' | 'created_at' | 'updated_at'>
  ): Promise<LearningInsight> {
    const now = nowIso();
    const rec: LearningInsight = {
      id: newId(),
      organization_id: organizationId,
      ...input,
      created_at: now,
      updated_at: now,
    };
    if (supabaseClient && activeDriver === 'supabase') {
      await supabaseClient.from('learning_insights').insert(rec);
      return rec;
    }
    sqlite
      .prepare(
        `INSERT INTO learning_insights (id, organization_id, insight_type, framework_code, title, rule_text, evidence_summary, confidence, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        rec.id,
        rec.organization_id,
        rec.insight_type,
        rec.framework_code,
        rec.title,
        rec.rule_text,
        rec.evidence_summary,
        rec.confidence,
        rec.is_active ? 1 : 0,
        rec.created_at,
        rec.updated_at
      );
    return rec;
  },

  async updateLearningInsight(
    organizationId: string,
    id: string,
    patch: Partial<Pick<LearningInsight, 'title' | 'rule_text' | 'is_active' | 'confidence'>>
  ): Promise<LearningInsight | null> {
    const now = nowIso();
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('learning_insights')
        .update({ ...patch, updated_at: now })
        .eq('organization_id', organizationId)
        .eq('id', id)
        .select('*')
        .maybeSingle();
      return data ? ({ ...data, is_active: Boolean(data.is_active) } as LearningInsight) : null;
    }
    const existing = sqlite
      .prepare('SELECT * FROM learning_insights WHERE organization_id = ? AND id = ?')
      .get(organizationId, id) as Record<string, unknown> | undefined;
    if (!existing) return null;
    const next: LearningInsight = {
      ...(existing as unknown as LearningInsight),
      ...patch,
      is_active: patch.is_active !== undefined ? Boolean(patch.is_active) : Boolean(existing.is_active),
      updated_at: now,
    };
    sqlite
      .prepare(
        'UPDATE learning_insights SET title=?, rule_text=?, is_active=?, confidence=?, updated_at=? WHERE organization_id=? AND id=?'
      )
      .run(next.title, next.rule_text, next.is_active ? 1 : 0, next.confidence, now, organizationId, id);
    return next;
  },

  async deleteLearningInsight(organizationId: string, id: string): Promise<boolean> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { error } = await supabaseClient
        .from('learning_insights')
        .delete()
        .eq('organization_id', organizationId)
        .eq('id', id);
      return !error;
    }
    const info = sqlite
      .prepare('DELETE FROM learning_insights WHERE organization_id = ? AND id = ?')
      .run(organizationId, id);
    return info.changes > 0;
  },

  async getVariantPerformance(organizationId: string): Promise<VariantPerformance[]> {
    const [scheduled, events, conversations] = await Promise.all([
      this.listScheduledEmails(organizationId),
      this.listEmailEvents(organizationId, 3000),
      this.listConversations(organizationId),
    ]);

    const variantLabels: Record<VariantCode, string> = {
      A: 'Hormozi Bottleneck + Free Audit',
      B: 'PAS / Copyhackers Direct Observation',
      C: 'Ultra-Short AIDA / Spear Trigger',
    };

    const scheduledMap = new Map(scheduled.map((s) => [s.id, s]));
    const leadLatestVariant = new Map<string, VariantCode>();
    for (const s of scheduled) {
      if (s.status === 'sent') {
        leadLatestVariant.set(s.lead_id, normalizeVariantCode(s.variant_code, 1));
      }
    }

    const stats: Record<VariantCode, { sent: number; opens: Set<string>; replies: Set<string>; positive: Set<string>; bounces: Set<string> }> = {
      A: { sent: 0, opens: new Set(), replies: new Set(), positive: new Set(), bounces: new Set() },
      B: { sent: 0, opens: new Set(), replies: new Set(), positive: new Set(), bounces: new Set() },
      C: { sent: 0, opens: new Set(), replies: new Set(), positive: new Set(), bounces: new Set() },
    };

    for (const s of scheduled) {
      if (s.status === 'sent') {
        const v = normalizeVariantCode(s.variant_code, 1);
        stats[v].sent += 1;
      }
    }

    for (const ev of events) {
      const sched = ev.scheduled_email_id ? scheduledMap.get(ev.scheduled_email_id) : undefined;
      const metaCode = ev.metadata && typeof ev.metadata.variant_code === 'string' ? ev.metadata.variant_code : undefined;
      const v = normalizeVariantCode(
        sched?.variant_code || metaCode || (ev.lead_id ? leadLatestVariant.get(ev.lead_id) : undefined),
        1
      );
      const key = ev.scheduled_email_id || ev.lead_id || ev.id;
      if (ev.event_type === 'opened') stats[v].opens.add(key);
      if (ev.event_type === 'bounced' && ev.lead_id) stats[v].bounces.add(ev.lead_id);
      if (ev.event_type === 'replied' && ev.lead_id) stats[v].replies.add(ev.lead_id);
    }

    for (const c of conversations) {
      if (['Bounce', 'Out of office'].includes(c.classification)) continue;
      if (!c.lead_id) continue;
      const v = leadLatestVariant.get(c.lead_id);
      if (!v) continue;
      stats[v].replies.add(c.lead_id);
      if (['Interested', 'Positive', 'Meeting request'].includes(c.classification)) {
        stats[v].positive.add(c.lead_id);
      }
    }

    return (['A', 'B', 'C'] as VariantCode[]).map((code) => {
      const st = stats[code];
      const delivered = Math.max(0, st.sent - st.bounces.size);
      const replyRate = delivered > 0 ? Number(((st.replies.size / delivered) * 100).toFixed(1)) : 0;
      const positiveRate = delivered > 0 ? Number(((st.positive.size / delivered) * 100).toFixed(1)) : 0;
      return {
        variant_code: code,
        framework_name: variantLabels[code],
        sent: st.sent,
        opens: st.opens.size,
        replies: st.replies.size,
        positive_replies: st.positive.size,
        bounces: st.bounces.size,
        reply_rate: replyRate,
        positive_rate: positiveRate,
      };
    });
  },

  // ===== Multi-Gemini API Key Management, Rate Limits & Usage Telemetry =====
  async listGeminiKeys(organizationId: string): Promise<GeminiApiKey[]> {
    const mapRow = (r: Record<string, unknown>): GeminiApiKey => ({
      id: String(r.id),
      organization_id: String(r.organization_id),
      name: String(r.name),
      key_enc: String(r.key_enc),
      key_fingerprint: String(r.key_fingerprint),
      key_hint: String(r.key_hint),
      google_cloud_project: String(r.google_cloud_project || ''),
      is_enabled: Boolean(r.is_enabled),
      status: (r.status as GeminiKeyStatus) || 'untested',
      supported_models: parseJson<string[]>(r.supported_models, []),
      last_error: String(r.last_error || ''),
      last_tested_at: r.last_tested_at ? String(r.last_tested_at) : null,
      request_count: Number(r.request_count || 0),
      success_count: Number(r.success_count || 0),
      error_count: Number(r.error_count || 0),
      rate_limit_count: Number(r.rate_limit_count || 0),
      created_at: String(r.created_at),
      updated_at: String(r.updated_at),
    });

    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('gemini_api_keys')
        .select('*')
        .eq('organization_id', organizationId)
        .order('created_at', { ascending: true });
      return (data || []).map((r) => mapRow(r as Record<string, unknown>));
    }

    const rows = sqlite
      .prepare('SELECT * FROM gemini_api_keys WHERE organization_id = ? ORDER BY created_at ASC')
      .all(organizationId) as Array<Record<string, unknown>>;
    return rows.map(mapRow);
  },

  async getGeminiKey(organizationId: string, id: string): Promise<GeminiApiKey | null> {
    const all = await this.listGeminiKeys(organizationId);
    return all.find((k) => k.id === id) || null;
  },

  async createGeminiKey(
    organizationId: string,
    input: {
      name: string;
      key_enc: string;
      key_fingerprint: string;
      key_hint: string;
      google_cloud_project?: string;
      is_enabled?: boolean;
    }
  ): Promise<GeminiApiKey> {
    const now = nowIso();
    const existing = await this.listGeminiKeys(organizationId);
    if (existing.some((k) => k.key_fingerprint === input.key_fingerprint)) {
      throw new Error('This Gemini API key is already registered in this workspace.');
    }

    const rec: GeminiApiKey = {
      id: newId(),
      organization_id: organizationId,
      name: input.name.trim(),
      key_enc: input.key_enc,
      key_fingerprint: input.key_fingerprint,
      key_hint: input.key_hint,
      google_cloud_project: (input.google_cloud_project || '').trim(),
      is_enabled: input.is_enabled !== false,
      status: input.is_enabled === false ? 'disabled' : 'untested',
      supported_models: [],
      last_error: '',
      last_tested_at: null,
      request_count: 0,
      success_count: 0,
      error_count: 0,
      rate_limit_count: 0,
      created_at: now,
      updated_at: now,
    };

    if (supabaseClient && activeDriver === 'supabase') {
      const { error } = await supabaseClient.from('gemini_api_keys').insert(rec);
      if (error) throw new Error(error.message);
      return rec;
    }

    sqlite
      .prepare(
        `INSERT INTO gemini_api_keys
         (id, organization_id, name, key_enc, key_fingerprint, key_hint, google_cloud_project, is_enabled, status, supported_models, last_error, last_tested_at, request_count, success_count, error_count, rate_limit_count, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, ?, ?)`
      )
      .run(
        rec.id,
        rec.organization_id,
        rec.name,
        rec.key_enc,
        rec.key_fingerprint,
        rec.key_hint,
        rec.google_cloud_project,
        rec.is_enabled ? 1 : 0,
        rec.status,
        JSON.stringify(rec.supported_models),
        rec.last_error,
        rec.last_tested_at,
        rec.created_at,
        rec.updated_at
      );
    return rec;
  },

  async updateGeminiKey(
    organizationId: string,
    id: string,
    patch: Partial<
      Pick<
        GeminiApiKey,
        | 'name'
        | 'key_enc'
        | 'key_fingerprint'
        | 'key_hint'
        | 'google_cloud_project'
        | 'is_enabled'
        | 'status'
        | 'supported_models'
        | 'last_error'
        | 'last_tested_at'
      >
    >
  ): Promise<GeminiApiKey | null> {
    const existing = await this.getGeminiKey(organizationId, id);
    if (!existing) return null;
    const now = nowIso();
    const next: GeminiApiKey = {
      ...existing,
      ...patch,
      updated_at: now,
    };

    if (supabaseClient && activeDriver === 'supabase') {
      const { error } = await supabaseClient
        .from('gemini_api_keys')
        .update({
          name: next.name,
          key_enc: next.key_enc,
          key_fingerprint: next.key_fingerprint,
          key_hint: next.key_hint,
          google_cloud_project: next.google_cloud_project,
          is_enabled: next.is_enabled,
          status: next.status,
          supported_models: next.supported_models,
          last_error: next.last_error,
          last_tested_at: next.last_tested_at,
          updated_at: now,
        })
        .eq('organization_id', organizationId)
        .eq('id', id);
      if (error) throw new Error(error.message);
      return next;
    }

    sqlite
      .prepare(
        `UPDATE gemini_api_keys
         SET name=?, key_enc=?, key_fingerprint=?, key_hint=?, google_cloud_project=?, is_enabled=?, status=?, supported_models=?, last_error=?, last_tested_at=?, updated_at=?
         WHERE organization_id=? AND id=?`
      )
      .run(
        next.name,
        next.key_enc,
        next.key_fingerprint,
        next.key_hint,
        next.google_cloud_project,
        next.is_enabled ? 1 : 0,
        next.status,
        JSON.stringify(next.supported_models),
        next.last_error,
        next.last_tested_at,
        now,
        organizationId,
        id
      );
    return next;
  },

  async deleteGeminiKey(organizationId: string, id: string): Promise<boolean> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { error } = await supabaseClient
        .from('gemini_api_keys')
        .delete()
        .eq('organization_id', organizationId)
        .eq('id', id);
      return !error;
    }
    const info = sqlite
      .prepare('DELETE FROM gemini_api_keys WHERE organization_id = ? AND id = ?')
      .run(organizationId, id);
    return info.changes > 0;
  },

  async incrementGeminiKeyStats(
    organizationId: string,
    id: string,
    outcome: 'success' | 'rate_limited' | 'unavailable' | 'error',
    errorMsg = ''
  ): Promise<void> {
    const existing = await this.getGeminiKey(organizationId, id);
    if (!existing) return;
    const now = nowIso();
    const reqCount = existing.request_count + 1;
    const succCount = existing.success_count + (outcome === 'success' ? 1 : 0);
    const errCount = existing.error_count + (outcome !== 'success' ? 1 : 0);
    const rlCount = existing.rate_limit_count + (outcome === 'rate_limited' ? 1 : 0);
    const nextStatus: GeminiKeyStatus = !existing.is_enabled
      ? 'disabled'
      : outcome === 'success'
      ? 'active'
      : outcome === 'rate_limited'
      ? 'rate_limited'
      : outcome === 'unavailable'
      ? existing.status === 'untested'
        ? 'active'
        : existing.status
      : 'error';
    const nextErr = outcome === 'success' ? '' : errorMsg.slice(0, 500);

    if (supabaseClient && activeDriver === 'supabase') {
      await supabaseClient
        .from('gemini_api_keys')
        .update({
          request_count: reqCount,
          success_count: succCount,
          error_count: errCount,
          rate_limit_count: rlCount,
          status: nextStatus,
          last_error: nextErr,
          updated_at: now,
        })
        .eq('organization_id', organizationId)
        .eq('id', id);
      return;
    }

    sqlite
      .prepare(
        `UPDATE gemini_api_keys
         SET request_count=?, success_count=?, error_count=?, rate_limit_count=?, status=?, last_error=?, updated_at=?
         WHERE organization_id=? AND id=?`
      )
      .run(reqCount, succCount, errCount, rlCount, nextStatus, nextErr, now, organizationId, id);
  },

  async listRateLimits(organizationId: string): Promise<GeminiRateLimit[]> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('gemini_rate_limits')
        .select('*')
        .eq('organization_id', organizationId);
      return (data || []) as GeminiRateLimit[];
    }
    return sqlite
      .prepare('SELECT * FROM gemini_rate_limits WHERE organization_id = ?')
      .all(organizationId) as GeminiRateLimit[];
  },

  async upsertRateLimit(input: {
    organization_id: string;
    project_scope: string;
    model: string;
    cooldown_until: string | null;
    consecutive_errors: number;
    last_status_code: number | null;
    last_error: string;
  }): Promise<void> {
    const id = `${input.organization_id}:${input.project_scope}:${input.model}`;
    const now = nowIso();
    if (supabaseClient && activeDriver === 'supabase') {
      await supabaseClient.from('gemini_rate_limits').upsert({
        id,
        organization_id: input.organization_id,
        project_scope: input.project_scope,
        model: input.model,
        cooldown_until: input.cooldown_until,
        consecutive_errors: input.consecutive_errors,
        last_status_code: input.last_status_code,
        last_error: input.last_error.slice(0, 500),
        updated_at: now,
      });
      return;
    }
    sqlite
      .prepare(
        `INSERT INTO gemini_rate_limits (id, organization_id, project_scope, model, cooldown_until, consecutive_errors, last_status_code, last_error, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           cooldown_until = excluded.cooldown_until,
           consecutive_errors = excluded.consecutive_errors,
           last_status_code = excluded.last_status_code,
           last_error = excluded.last_error,
           updated_at = excluded.updated_at`
      )
      .run(
        id,
        input.organization_id,
        input.project_scope,
        input.model,
        input.cooldown_until,
        input.consecutive_errors,
        input.last_status_code,
        input.last_error.slice(0, 500),
        now
      );
  },

  async clearRateLimit(organizationId: string, projectScope: string, model: string): Promise<void> {
    const id = `${organizationId}:${projectScope}:${model}`;
    if (supabaseClient && activeDriver === 'supabase') {
      await supabaseClient.from('gemini_rate_limits').delete().eq('id', id);
      return;
    }
    sqlite.prepare('DELETE FROM gemini_rate_limits WHERE id = ?').run(id);
  },

  async logGeminiUsage(input: Omit<GeminiUsageLog, 'id' | 'created_at'>): Promise<GeminiUsageLog> {
    const rec: GeminiUsageLog = {
      id: newId(),
      ...input,
      error_message: (input.error_message || '').slice(0, 500),
      created_at: nowIso(),
    };
    if (supabaseClient && activeDriver === 'supabase') {
      await supabaseClient.from('gemini_usage_logs').insert(rec);
      return rec;
    }
    sqlite
      .prepare(
        `INSERT INTO gemini_usage_logs
         (id, organization_id, key_id, key_name, google_cloud_project, agent_slug, model, operation, status, http_status, latency_ms, error_message, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        rec.id,
        rec.organization_id,
        rec.key_id,
        rec.key_name,
        rec.google_cloud_project,
        rec.agent_slug,
        rec.model,
        rec.operation,
        rec.status,
        rec.http_status,
        rec.latency_ms,
        rec.error_message,
        rec.created_at
      );
    return rec;
  },

  async listGeminiUsageLogs(
    organizationId: string,
    sinceIso?: string,
    limit = 2000
  ): Promise<GeminiUsageLog[]> {
    if (supabaseClient && activeDriver === 'supabase') {
      let query = supabaseClient
        .from('gemini_usage_logs')
        .select('*')
        .eq('organization_id', organizationId);
      if (sinceIso) query = query.gte('created_at', sinceIso);
      const { data } = await query.order('created_at', { ascending: false }).limit(limit);
      return (data || []) as GeminiUsageLog[];
    }
    if (sinceIso) {
      return sqlite
        .prepare(
          'SELECT * FROM gemini_usage_logs WHERE organization_id = ? AND created_at >= ? ORDER BY created_at DESC LIMIT ?'
        )
        .all(organizationId, sinceIso, limit) as GeminiUsageLog[];
    }
    return sqlite
      .prepare('SELECT * FROM gemini_usage_logs WHERE organization_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(organizationId, limit) as GeminiUsageLog[];
  },

  // ===== Subscriptions, Support Tickets & Super Admin Governance =====
  async getSubscription(organizationId: string): Promise<SubscriptionRecord> {
    const now = nowIso();
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('subscriptions')
        .select('*')
        .eq('organization_id', organizationId)
        .maybeSingle();
      if (data) return data as SubscriptionRecord;
      const rec: SubscriptionRecord = {
        id: newId(),
        organization_id: organizationId,
        plan_tier: 'byok_preview',
        status: 'active',
        monthly_price_cents: 0,
        lead_limit: 10000,
        mailbox_limit: 25,
        daily_email_limit: 1000,
        created_at: now,
        updated_at: now,
      };
      await supabaseClient.from('subscriptions').insert(rec);
      return rec;
    }

    const row = sqlite
      .prepare('SELECT * FROM subscriptions WHERE organization_id = ?')
      .get(organizationId) as SubscriptionRecord | undefined;
    if (row) return row;

    const rec: SubscriptionRecord = {
      id: newId(),
      organization_id: organizationId,
      plan_tier: 'byok_preview',
      status: 'active',
      monthly_price_cents: 0,
      lead_limit: 10000,
      mailbox_limit: 25,
      daily_email_limit: 1000,
      created_at: now,
      updated_at: now,
    };
    sqlite
      .prepare(
        `INSERT INTO subscriptions (id, organization_id, plan_tier, status, monthly_price_cents, lead_limit, mailbox_limit, daily_email_limit, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        rec.id,
        rec.organization_id,
        rec.plan_tier,
        rec.status,
        rec.monthly_price_cents,
        rec.lead_limit,
        rec.mailbox_limit,
        rec.daily_email_limit,
        rec.created_at,
        rec.updated_at
      );
    return rec;
  },

  async updateSubscription(
    organizationId: string,
    patch: Partial<Pick<SubscriptionRecord, 'plan_tier' | 'status' | 'monthly_price_cents' | 'lead_limit' | 'mailbox_limit' | 'daily_email_limit'>>
  ): Promise<SubscriptionRecord> {
    const existing = await this.getSubscription(organizationId);
    const now = nowIso();
    const next: SubscriptionRecord = {
      ...existing,
      ...patch,
      updated_at: now,
    };

    if (supabaseClient && activeDriver === 'supabase') {
      const { data, error } = await supabaseClient
        .from('subscriptions')
        .update({
          plan_tier: next.plan_tier,
          status: next.status,
          monthly_price_cents: next.monthly_price_cents,
          lead_limit: next.lead_limit,
          mailbox_limit: next.mailbox_limit,
          daily_email_limit: next.daily_email_limit,
          updated_at: now,
        })
        .eq('organization_id', organizationId)
        .select('*')
        .single();
      if (error) throw new Error(error.message);
      return data as SubscriptionRecord;
    }

    sqlite
      .prepare(
        `UPDATE subscriptions
         SET plan_tier=?, status=?, monthly_price_cents=?, lead_limit=?, mailbox_limit=?, daily_email_limit=?, updated_at=?
         WHERE organization_id=?`
      )
      .run(
        next.plan_tier,
        next.status,
        next.monthly_price_cents,
        next.lead_limit,
        next.mailbox_limit,
        next.daily_email_limit,
        now,
        organizationId
      );
    return next;
  },

  async createSupportTicket(input: {
    organization_id?: string | null;
    user_id?: string | null;
    name: string;
    email: string;
    company?: string;
    subject?: string;
    message: string;
  }): Promise<SupportTicket> {
    const now = nowIso();
    const rec: SupportTicket = {
      id: newId(),
      organization_id: input.organization_id || null,
      user_id: input.user_id || null,
      ticket_code: `GLD-${Date.now().toString(36).toUpperCase()}`,
      name: input.name.trim(),
      email: input.email.trim().toLowerCase(),
      company: (input.company || '').trim(),
      subject: (input.subject || 'General Inquiry').trim(),
      message: input.message.trim(),
      status: 'open',
      admin_note: '',
      created_at: now,
      updated_at: now,
    };

    if (supabaseClient && activeDriver === 'supabase') {
      const { error } = await supabaseClient.from('support_tickets').insert(rec);
      if (error) throw new Error(error.message);
      return rec;
    }

    sqlite
      .prepare(
        `INSERT INTO support_tickets (id, organization_id, user_id, ticket_code, name, email, company, subject, message, status, admin_note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        rec.id,
        rec.organization_id,
        rec.user_id,
        rec.ticket_code,
        rec.name,
        rec.email,
        rec.company,
        rec.subject,
        rec.message,
        rec.status,
        rec.admin_note,
        rec.created_at,
        rec.updated_at
      );
    return rec;
  },

  async listSupportTickets(organizationId?: string): Promise<SupportTicket[]> {
    if (supabaseClient && activeDriver === 'supabase') {
      let q = supabaseClient.from('support_tickets').select('*').order('created_at', { ascending: false }).limit(100);
      if (organizationId) q = q.eq('organization_id', organizationId);
      const { data } = await q;
      return (data || []) as SupportTicket[];
    }
    if (organizationId) {
      return sqlite
        .prepare('SELECT * FROM support_tickets WHERE organization_id = ? ORDER BY created_at DESC LIMIT 100')
        .all(organizationId) as SupportTicket[];
    }
    return sqlite.prepare('SELECT * FROM support_tickets ORDER BY created_at DESC LIMIT 100').all() as SupportTicket[];
  },

  async updateSupportTicket(
    id: string,
    patch: Partial<Pick<SupportTicket, 'status' | 'admin_note'>>
  ): Promise<SupportTicket | null> {
    const now = nowIso();
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('support_tickets')
        .update({ ...patch, updated_at: now })
        .eq('id', id)
        .select('*')
        .maybeSingle();
      return (data as SupportTicket) || null;
    }
    const existing = sqlite.prepare('SELECT * FROM support_tickets WHERE id = ?').get(id) as SupportTicket | undefined;
    if (!existing) return null;
    const next: SupportTicket = {
      ...existing,
      status: patch.status || existing.status,
      admin_note: patch.admin_note !== undefined ? patch.admin_note : existing.admin_note,
      updated_at: now,
    };
    sqlite
      .prepare('UPDATE support_tickets SET status = ?, admin_note = ?, updated_at = ? WHERE id = ?')
      .run(next.status, next.admin_note, now, id);
    return next;
  },

  async updateUserAdminStatus(
    userId: string,
    patch: { status?: UserAccountStatus; is_active?: boolean }
  ): Promise<(User & { organization_name: string }) | null> {
    const existing = await this.findUserById(userId);
    if (!existing) return null;
    const nextStatus: UserAccountStatus =
      patch.status || (patch.is_active === false ? 'suspended' : patch.is_active === true ? 'active' : existing.status);
    const nextActive = nextStatus === 'active';

    if (supabaseClient && activeDriver === 'supabase') {
      const { error } = await supabaseClient
        .from('users')
        .update({ status: nextStatus, is_active: nextActive })
        .eq('id', userId);
      if (error) throw new Error(error.message);
    } else {
      sqlite
        .prepare('UPDATE users SET status = ?, is_active = ? WHERE id = ?')
        .run(nextStatus, nextActive ? 1 : 0, userId);
    }
    if (!nextActive) {
      await this.revokeUserSessions(userId);
    }
    return this.findUserById(userId);
  },

  async getPlatformAdminOverview(): Promise<{
    summary: {
      totalOrganizations: number;
      totalUsers: number;
      activeUsers: number;
      suspendedUsers: number;
      verifiedUsers: number;
      totalLeads: number;
      totalCampaigns: number;
      activeCampaigns: number;
      totalMailboxes: number;
      emailsSentTotal: number;
      geminiRequests7d: number;
      geminiErrors7d: number;
      pendingJobs: number;
      failedJobs: number;
      openSupportTickets: number;
      monthlyRecurringRevenueCents: number;
    };
    organizations: Array<{
      id: string;
      name: string;
      slug: string;
      created_at: string;
      users_count: number;
      leads_count: number;
      campaigns_count: number;
      mailboxes_count: number;
      emails_sent: number;
      plan_tier: string;
      subscription_status: string;
      monthly_price_cents: number;
    }>;
    users: Array<{
      id: string;
      organization_id: string;
      organization_name: string;
      email: string;
      full_name: string;
      role: string;
      workspace_role: WorkspaceRole;
      platform_role: PlatformRole;
      status: UserAccountStatus;
      email_verified: boolean;
      is_active: boolean;
      last_login_at: string | null;
      created_at: string;
    }>;
    subscriptions: SubscriptionRecord[];
    supportTickets: SupportTicket[];
    recentJobs: BackgroundJob[];
    recentUsageLogs: GeminiUsageLog[];
    recentAuditLogs: ActivityLog[];
  }> {
    const sevenDaysAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();

    if (supabaseClient && activeDriver === 'supabase') {
      const [orgsRes, usersRes, leadsRes, campsRes, mbsRes, sentRes, jobsRes, logsRes, subsRes, ticketsRes, actRes] =
        await Promise.all([
          supabaseClient.from('organizations').select('*').order('created_at', { ascending: false }),
          supabaseClient
            .from('users')
            .select(
              'id, organization_id, email, full_name, role, workspace_role, platform_role, status, email_verified, is_active, last_login_at, created_at'
            )
            .order('created_at', { ascending: false }),
          supabaseClient.from('leads').select('id, organization_id'),
          supabaseClient.from('campaigns').select('id, organization_id, status'),
          supabaseClient.from('mailboxes').select('id, organization_id'),
          supabaseClient.from('email_events').select('id, organization_id').eq('event_type', 'sent'),
          supabaseClient.from('background_jobs').select('*').order('created_at', { ascending: false }).limit(25),
          supabaseClient
            .from('gemini_usage_logs')
            .select('*')
            .gte('created_at', sevenDaysAgo)
            .order('created_at', { ascending: false })
            .limit(1000),
          supabaseClient.from('subscriptions').select('*'),
          supabaseClient.from('support_tickets').select('*').order('created_at', { ascending: false }).limit(50),
          supabaseClient.from('activity_logs').select('*').order('created_at', { ascending: false }).limit(30),
        ]);

      const orgs = (orgsRes.data || []) as Organization[];
      const users = (usersRes.data || []).map((r) => mapUserRow(r as Record<string, unknown>));
      const leads = (leadsRes.data || []) as Array<{ id: string; organization_id: string }>;
      const camps = (campsRes.data || []) as Array<{ id: string; organization_id: string; status: string }>;
      const mbs = (mbsRes.data || []) as Array<{ id: string; organization_id: string }>;
      const sent = (sentRes.data || []) as Array<{ id: string; organization_id: string }>;
      const jobs = (jobsRes.data || []) as BackgroundJob[];
      const logs = (logsRes.data || []) as GeminiUsageLog[];
      const subs = (subsRes.data || []) as SubscriptionRecord[];
      const tickets = (ticketsRes.data || []) as SupportTicket[];
      const auditLogs = (actRes.data || []) as ActivityLog[];
      const orgNameMap = new Map(orgs.map((o) => [o.id, o.name]));
      const subMap = new Map(subs.map((s) => [s.organization_id, s]));

      return {
        summary: {
          totalOrganizations: orgs.length,
          totalUsers: users.length,
          activeUsers: users.filter((u) => u.is_active && u.status === 'active').length,
          suspendedUsers: users.filter((u) => !u.is_active || u.status === 'suspended').length,
          verifiedUsers: users.filter((u) => u.email_verified).length,
          totalLeads: leads.length,
          totalCampaigns: camps.length,
          activeCampaigns: camps.filter((c) => c.status === 'active').length,
          totalMailboxes: mbs.length,
          emailsSentTotal: sent.length,
          geminiRequests7d: logs.length,
          geminiErrors7d: logs.filter((l) => l.status !== 'success').length,
          pendingJobs: jobs.filter((j) => j.status === 'pending' || j.status === 'running').length,
          failedJobs: jobs.filter((j) => j.status === 'failed').length,
          openSupportTickets: tickets.filter((t) => t.status !== 'resolved').length,
          monthlyRecurringRevenueCents: subs
            .filter((s) => s.status === 'active')
            .reduce((acc, s) => acc + Number(s.monthly_price_cents || 0), 0),
        },
        organizations: orgs.map((o) => {
          const sub = subMap.get(o.id);
          return {
            id: o.id,
            name: o.name,
            slug: o.slug,
            created_at: o.created_at,
            users_count: users.filter((u) => u.organization_id === o.id).length,
            leads_count: leads.filter((l) => l.organization_id === o.id).length,
            campaigns_count: camps.filter((c) => c.organization_id === o.id).length,
            mailboxes_count: mbs.filter((m) => m.organization_id === o.id).length,
            emails_sent: sent.filter((s) => s.organization_id === o.id).length,
            plan_tier: sub?.plan_tier || 'byok_preview',
            subscription_status: sub?.status || 'active',
            monthly_price_cents: Number(sub?.monthly_price_cents || 0),
          };
        }),
        users: users.map((u) => ({
          id: u.id,
          organization_id: u.organization_id,
          organization_name: orgNameMap.get(u.organization_id) || 'Workspace',
          email: u.email,
          full_name: u.full_name,
          role: u.role,
          workspace_role: u.workspace_role,
          platform_role: u.platform_role,
          status: u.status,
          email_verified: u.email_verified,
          is_active: u.is_active,
          last_login_at: u.last_login_at,
          created_at: u.created_at,
        })),
        subscriptions: subs,
        supportTickets: tickets,
        recentJobs: jobs,
        recentUsageLogs: logs.slice(0, 30),
        recentAuditLogs: auditLogs,
      };
    }

    const orgs = sqlite.prepare('SELECT * FROM organizations ORDER BY created_at DESC').all() as Organization[];
    const users = sqlite
      .prepare(
        `SELECT u.id, u.organization_id, o.name as organization_name, u.email, u.full_name, u.role, u.workspace_role, u.platform_role, u.status, u.email_verified, u.is_active, u.last_login_at, u.created_at
         FROM users u
         JOIN organizations o ON o.id = u.organization_id
         ORDER BY u.created_at DESC`
      )
      .all() as Array<Record<string, unknown>>;
    const mappedUsers = users.map((r) => mapUserRow(r));
    const leadsCountByOrg = sqlite
      .prepare('SELECT organization_id, COUNT(*) as c FROM leads GROUP BY organization_id')
      .all() as Array<{ organization_id: string; c: number }>;
    const campsRows = sqlite
      .prepare('SELECT organization_id, status FROM campaigns')
      .all() as Array<{ organization_id: string; status: string }>;
    const mbCountByOrg = sqlite
      .prepare('SELECT organization_id, COUNT(*) as c FROM mailboxes GROUP BY organization_id')
      .all() as Array<{ organization_id: string; c: number }>;
    const sentCountByOrg = sqlite
      .prepare("SELECT organization_id, COUNT(*) as c FROM email_events WHERE event_type = 'sent' GROUP BY organization_id")
      .all() as Array<{ organization_id: string; c: number }>;
    const recentJobs = sqlite
      .prepare('SELECT * FROM background_jobs ORDER BY created_at DESC LIMIT 25')
      .all() as Array<Record<string, unknown>>;
    const recentUsageLogs = sqlite
      .prepare('SELECT * FROM gemini_usage_logs WHERE created_at >= ? ORDER BY created_at DESC LIMIT 1000')
      .all(sevenDaysAgo) as GeminiUsageLog[];
    const subs = sqlite.prepare('SELECT * FROM subscriptions ORDER BY created_at DESC').all() as SubscriptionRecord[];
    const tickets = sqlite.prepare('SELECT * FROM support_tickets ORDER BY created_at DESC LIMIT 100').all() as SupportTicket[];
    const auditLogs = sqlite.prepare('SELECT * FROM activity_logs ORDER BY created_at DESC LIMIT 30').all() as ActivityLog[];

    const leadsMap = new Map(leadsCountByOrg.map((r) => [r.organization_id, Number(r.c)]));
    const mbMap = new Map(mbCountByOrg.map((r) => [r.organization_id, Number(r.c)]));
    const sentMap = new Map(sentCountByOrg.map((r) => [r.organization_id, Number(r.c)]));
    const subMap = new Map(subs.map((s) => [s.organization_id, s]));

    return {
      summary: {
        totalOrganizations: orgs.length,
        totalUsers: mappedUsers.length,
        activeUsers: mappedUsers.filter((u) => u.is_active && u.status === 'active').length,
        suspendedUsers: mappedUsers.filter((u) => !u.is_active || u.status === 'suspended').length,
        verifiedUsers: mappedUsers.filter((u) => u.email_verified).length,
        totalLeads: leadsCountByOrg.reduce((a, b) => a + Number(b.c), 0),
        totalCampaigns: campsRows.length,
        activeCampaigns: campsRows.filter((c) => c.status === 'active').length,
        totalMailboxes: mbCountByOrg.reduce((a, b) => a + Number(b.c), 0),
        emailsSentTotal: sentCountByOrg.reduce((a, b) => a + Number(b.c), 0),
        geminiRequests7d: recentUsageLogs.length,
        geminiErrors7d: recentUsageLogs.filter((l) => l.status !== 'success').length,
        pendingJobs: recentJobs.filter((j) => j.status === 'pending' || j.status === 'running').length,
        failedJobs: recentJobs.filter((j) => j.status === 'failed').length,
        openSupportTickets: tickets.filter((t) => t.status !== 'resolved').length,
        monthlyRecurringRevenueCents: subs
          .filter((s) => s.status === 'active')
          .reduce((acc, s) => acc + Number(s.monthly_price_cents || 0), 0),
      },
      organizations: orgs.map((o) => {
        const sub = subMap.get(o.id);
        return {
          id: o.id,
          name: o.name,
          slug: o.slug,
          created_at: o.created_at,
          users_count: mappedUsers.filter((u) => u.organization_id === o.id).length,
          leads_count: leadsMap.get(o.id) || 0,
          campaigns_count: campsRows.filter((c) => c.organization_id === o.id).length,
          mailboxes_count: mbMap.get(o.id) || 0,
          emails_sent: sentMap.get(o.id) || 0,
          plan_tier: sub?.plan_tier || 'byok_preview',
          subscription_status: sub?.status || 'active',
          monthly_price_cents: Number(sub?.monthly_price_cents || 0),
        };
      }),
      users: mappedUsers.map((u) => ({
        id: u.id,
        organization_id: u.organization_id,
        organization_name: u.organization_name || 'Workspace',
        email: u.email,
        full_name: u.full_name,
        role: u.role,
        workspace_role: u.workspace_role,
        platform_role: u.platform_role,
        status: u.status,
        email_verified: u.email_verified,
        is_active: u.is_active,
        last_login_at: u.last_login_at,
        created_at: u.created_at,
      })),
      subscriptions: subs,
      supportTickets: tickets,
      recentJobs: recentJobs.map((j) => ({
        id: String(j.id),
        organization_id: String(j.organization_id),
        job_type: j.job_type as BackgroundJob['job_type'],
        payload: parseJson<Record<string, unknown>>(j.payload, {}),
        status: j.status as BackgroundJob['status'],
        attempts: Number(j.attempts || 0),
        max_attempts: Number(j.max_attempts || 3),
        run_at: String(j.run_at),
        locked_at: j.locked_at ? String(j.locked_at) : null,
        last_error: String(j.last_error || ''),
        created_at: String(j.created_at),
        updated_at: String(j.updated_at),
      })),
      recentUsageLogs: recentUsageLogs.slice(0, 30),
      recentAuditLogs: auditLogs,
    };
  },

  // ===== Batch 3: Hybrid AI Engine, Atomic Credits & Usage Ledger =====
  async getPlatformAiConfig(): Promise<PlatformAiConfig> {
    const defaultCosts: Record<AiOperationType, number> = {
      quick_email: 1,
      three_variations: 2,
      followup_sequence: 2,
      deep_research: 3,
      reply_analysis: 1,
      knowledge_embedding: 1,
      optimizer: 1,
      assistant: 1,
    };

    const mapConfig = (r: Record<string, unknown>): PlatformAiConfig => ({
      id: 'default',
      managed_ai_enabled: r.managed_ai_enabled === undefined ? true : Boolean(r.managed_ai_enabled),
      default_model: String(r.default_model || 'gemini-4-hydrogen'),
      default_monthly_credits: Number(r.default_monthly_credits ?? 150),
      default_daily_credit_limit: Number(r.default_daily_credit_limit ?? 50),
      global_daily_usd_cap_cents: Number(r.global_daily_usd_cap_cents ?? 300),
      global_monthly_usd_cap_cents: Number(r.global_monthly_usd_cap_cents ?? 1500),
      max_output_tokens: Number(r.max_output_tokens ?? 2048),
      max_input_chars: Number(r.max_input_chars ?? 32000),
      request_timeout_ms: Number(r.request_timeout_ms ?? 28000),
      max_retries: Number(r.max_retries ?? 2),
      credit_costs: { ...defaultCosts, ...parseJson<Partial<Record<AiOperationType, number>>>(r.credit_costs, {}) },
      updated_at: String(r.updated_at || nowIso()),
    });

    const initialSeed: PlatformAiConfig = {
      id: 'default',
      managed_ai_enabled: (process.env.MANAGED_AI_ENABLED || 'true').trim().toLowerCase() !== 'false',
      default_model: 'gemini-4-hydrogen',
      default_monthly_credits: Math.max(0, Number(process.env.MANAGED_AI_MONTHLY_CREDITS || 150)),
      default_daily_credit_limit: Math.max(1, Number(process.env.MANAGED_AI_DAILY_CREDIT_LIMIT || 50)),
      global_daily_usd_cap_cents: Math.max(50, Math.round(Number(process.env.MANAGED_AI_DAILY_USD_CAP || 3) * 100)),
      global_monthly_usd_cap_cents: Math.max(100, Math.round(Number(process.env.MANAGED_AI_MONTHLY_USD_CAP || 15) * 100)),
      max_output_tokens: Math.max(256, Number(process.env.AI_MAX_OUTPUT_TOKENS || 2048)),
      max_input_chars: Math.max(4000, Number(process.env.AI_MAX_INPUT_CHARS || 32000)),
      request_timeout_ms: Math.max(5000, Number(process.env.AI_REQUEST_TIMEOUT_MS || 28000)),
      max_retries: 2,
      credit_costs: defaultCosts,
      updated_at: nowIso(),
    };

    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient.from('platform_ai_config').select('*').eq('id', 'default').maybeSingle();
      if (data) return mapConfig(data as Record<string, unknown>);
      await supabaseClient.from('platform_ai_config').upsert(initialSeed);
      return initialSeed;
    }

    const row = sqlite.prepare('SELECT * FROM platform_ai_config WHERE id = ?').get('default') as Record<string, unknown> | undefined;
    if (row) return mapConfig(row);

    sqlite
      .prepare(
        `INSERT INTO platform_ai_config (id, managed_ai_enabled, default_model, default_monthly_credits, default_daily_credit_limit, global_daily_usd_cap_cents, global_monthly_usd_cap_cents, max_output_tokens, max_input_chars, request_timeout_ms, max_retries, credit_costs, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        'default',
        initialSeed.managed_ai_enabled ? 1 : 0,
        initialSeed.default_model,
        initialSeed.default_monthly_credits,
        initialSeed.default_daily_credit_limit,
        initialSeed.global_daily_usd_cap_cents,
        initialSeed.global_monthly_usd_cap_cents,
        initialSeed.max_output_tokens,
        initialSeed.max_input_chars,
        initialSeed.request_timeout_ms,
        initialSeed.max_retries,
        JSON.stringify(initialSeed.credit_costs),
        initialSeed.updated_at
      );
    return initialSeed;
  },

  async updatePlatformAiConfig(patch: Partial<Omit<PlatformAiConfig, 'id' | 'updated_at'>>): Promise<PlatformAiConfig> {
    const current = await this.getPlatformAiConfig();
    const next: PlatformAiConfig = {
      ...current,
      ...patch,
      credit_costs: patch.credit_costs ? { ...current.credit_costs, ...patch.credit_costs } : current.credit_costs,
      updated_at: nowIso(),
    };

    if (supabaseClient && activeDriver === 'supabase') {
      const { error } = await supabaseClient.from('platform_ai_config').upsert(next);
      if (error) throw new Error(error.message);
      return next;
    }

    sqlite
      .prepare(
        `UPDATE platform_ai_config
         SET managed_ai_enabled=?, default_model=?, default_monthly_credits=?, default_daily_credit_limit=?, global_daily_usd_cap_cents=?, global_monthly_usd_cap_cents=?, max_output_tokens=?, max_input_chars=?, request_timeout_ms=?, max_retries=?, credit_costs=?, updated_at=?
         WHERE id='default'`
      )
      .run(
        next.managed_ai_enabled ? 1 : 0,
        next.default_model,
        next.default_monthly_credits,
        next.default_daily_credit_limit,
        next.global_daily_usd_cap_cents,
        next.global_monthly_usd_cap_cents,
        next.max_output_tokens,
        next.max_input_chars,
        next.request_timeout_ms,
        next.max_retries,
        JSON.stringify(next.credit_costs),
        next.updated_at
      );
    return next;
  },

  async getWorkspaceAiSettings(organizationId: string): Promise<WorkspaceAiSettings> {
    const mapRow = (r: Record<string, unknown>): WorkspaceAiSettings => ({
      id: String(r.id),
      organization_id: String(r.organization_id),
      ai_mode: r.ai_mode === 'byok' ? 'byok' : 'managed',
      preferred_model: String(r.preferred_model || 'gemini-4-hydrogen'),
      monthly_credit_limit: Number(r.monthly_credit_limit ?? 150),
      daily_credit_limit: Number(r.daily_credit_limit ?? 50),
      monthly_usd_cap_cents: Number(r.monthly_usd_cap_cents ?? 1500),
      daily_usd_cap_cents: Number(r.daily_usd_cap_cents ?? 300),
      ai_restricted: Boolean(r.ai_restricted),
      restriction_reason: String(r.restriction_reason || ''),
      updated_at: String(r.updated_at || nowIso()),
    });

    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('workspace_ai_settings')
        .select('*')
        .eq('organization_id', organizationId)
        .maybeSingle();
      if (data) return mapRow(data as Record<string, unknown>);
    } else {
      const row = sqlite
        .prepare('SELECT * FROM workspace_ai_settings WHERE organization_id = ?')
        .get(organizationId) as Record<string, unknown> | undefined;
      if (row) return mapRow(row);
    }

    // Provision defaults: if workspace already has enabled BYOK keys, preserve 'byok', else 'managed' (if enabled)
    const [platformCfg, keys] = await Promise.all([this.getPlatformAiConfig(), this.listGeminiKeys(organizationId)]);
    const hasOwnKeys = keys.some((k) => k.is_enabled);
    const defaultMode: AiUsageMode = hasOwnKeys || !platformCfg.managed_ai_enabled ? 'byok' : 'managed';

    const rec: WorkspaceAiSettings = {
      id: newId(),
      organization_id: organizationId,
      ai_mode: defaultMode,
      preferred_model: platformCfg.default_model,
      monthly_credit_limit: platformCfg.default_monthly_credits,
      daily_credit_limit: platformCfg.default_daily_credit_limit,
      monthly_usd_cap_cents: platformCfg.global_monthly_usd_cap_cents,
      daily_usd_cap_cents: platformCfg.global_daily_usd_cap_cents,
      ai_restricted: false,
      restriction_reason: '',
      updated_at: nowIso(),
    };

    if (supabaseClient && activeDriver === 'supabase') {
      await supabaseClient.from('workspace_ai_settings').upsert(rec, { onConflict: 'organization_id' });
      return rec;
    }

    sqlite
      .prepare(
        `INSERT OR IGNORE INTO workspace_ai_settings
         (id, organization_id, ai_mode, preferred_model, monthly_credit_limit, daily_credit_limit, monthly_usd_cap_cents, daily_usd_cap_cents, ai_restricted, restriction_reason, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, '', ?)`
      )
      .run(
        rec.id,
        rec.organization_id,
        rec.ai_mode,
        rec.preferred_model,
        rec.monthly_credit_limit,
        rec.daily_credit_limit,
        rec.monthly_usd_cap_cents,
        rec.daily_usd_cap_cents,
        rec.updated_at
      );
    const created = sqlite
      .prepare('SELECT * FROM workspace_ai_settings WHERE organization_id = ?')
      .get(organizationId) as Record<string, unknown> | undefined;
    return created ? mapRow(created) : rec;
  },

  async updateWorkspaceAiSettings(
    organizationId: string,
    patch: Partial<
      Pick<
        WorkspaceAiSettings,
        | 'ai_mode'
        | 'preferred_model'
        | 'monthly_credit_limit'
        | 'daily_credit_limit'
        | 'monthly_usd_cap_cents'
        | 'daily_usd_cap_cents'
        | 'ai_restricted'
        | 'restriction_reason'
      >
    >
  ): Promise<WorkspaceAiSettings> {
    const current = await this.getWorkspaceAiSettings(organizationId);
    const next: WorkspaceAiSettings = {
      ...current,
      ...patch,
      updated_at: nowIso(),
    };

    if (supabaseClient && activeDriver === 'supabase') {
      const { error } = await supabaseClient
        .from('workspace_ai_settings')
        .update({
          ai_mode: next.ai_mode,
          preferred_model: next.preferred_model,
          monthly_credit_limit: next.monthly_credit_limit,
          daily_credit_limit: next.daily_credit_limit,
          monthly_usd_cap_cents: next.monthly_usd_cap_cents,
          daily_usd_cap_cents: next.daily_usd_cap_cents,
          ai_restricted: next.ai_restricted,
          restriction_reason: next.restriction_reason,
          updated_at: next.updated_at,
        })
        .eq('organization_id', organizationId);
      if (error) throw new Error(error.message);
      return next;
    }

    sqlite
      .prepare(
        `UPDATE workspace_ai_settings
         SET ai_mode=?, preferred_model=?, monthly_credit_limit=?, daily_credit_limit=?, monthly_usd_cap_cents=?, daily_usd_cap_cents=?, ai_restricted=?, restriction_reason=?, updated_at=?
         WHERE organization_id=?`
      )
      .run(
        next.ai_mode,
        next.preferred_model,
        next.monthly_credit_limit,
        next.daily_credit_limit,
        next.monthly_usd_cap_cents,
        next.daily_usd_cap_cents,
        next.ai_restricted ? 1 : 0,
        next.restriction_reason,
        next.updated_at,
        organizationId
      );
    return next;
  },

  async getOrCreateCreditBalance(organizationId: string, periodMonth?: string): Promise<WorkspaceCreditBalance> {
    const period = periodMonth || nowIso().slice(0, 7);
    const mapBal = (r: Record<string, unknown>): WorkspaceCreditBalance => {
      const allocated = Number(r.allocated_credits ?? 0);
      const bonus = Number(r.bonus_credits ?? 0);
      const used = Number(r.used_credits ?? 0);
      const refunded = Number(r.refunded_credits ?? 0);
      return {
        id: String(r.id),
        organization_id: String(r.organization_id),
        period_month: String(r.period_month),
        allocated_credits: allocated,
        bonus_credits: bonus,
        used_credits: used,
        refunded_credits: refunded,
        remaining_credits: Math.max(0, allocated + bonus - used),
        updated_at: String(r.updated_at || nowIso()),
      };
    };

    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('workspace_credit_balances')
        .select('*')
        .eq('organization_id', organizationId)
        .eq('period_month', period)
        .maybeSingle();
      if (data) return mapBal(data as Record<string, unknown>);

      const ws = await this.getWorkspaceAiSettings(organizationId);
      const rec = {
        id: newId(),
        organization_id: organizationId,
        period_month: period,
        allocated_credits: ws.monthly_credit_limit,
        bonus_credits: 0,
        used_credits: 0,
        refunded_credits: 0,
        updated_at: nowIso(),
      };
      await supabaseClient.from('workspace_credit_balances').upsert(rec, { onConflict: 'organization_id,period_month' });
      return { ...rec, remaining_credits: rec.allocated_credits };
    }

    const row = sqlite
      .prepare('SELECT * FROM workspace_credit_balances WHERE organization_id = ? AND period_month = ?')
      .get(organizationId, period) as Record<string, unknown> | undefined;
    if (row) return mapBal(row);

    const ws = await this.getWorkspaceAiSettings(organizationId);
    const now = nowIso();
    const id = newId();
    sqlite
      .prepare(
        `INSERT OR IGNORE INTO workspace_credit_balances
         (id, organization_id, period_month, allocated_credits, bonus_credits, used_credits, refunded_credits, updated_at)
         VALUES (?, ?, ?, ?, 0, 0, 0, ?)`
      )
      .run(id, organizationId, period, ws.monthly_credit_limit, now);
    const created = sqlite
      .prepare('SELECT * FROM workspace_credit_balances WHERE organization_id = ? AND period_month = ?')
      .get(organizationId, period) as Record<string, unknown>;
    return mapBal(created);
  },

  async adjustWorkspaceCreditBalance(
    organizationId: string,
    input: {
      allocated_credits?: number;
      bonus_credits?: number;
      used_credits?: number;
      reason?: string;
      userId?: string | null;
    }
  ): Promise<WorkspaceCreditBalance> {
    const current = await this.getOrCreateCreditBalance(organizationId);
    const nextAllocated = input.allocated_credits !== undefined ? Math.max(0, Math.floor(input.allocated_credits)) : current.allocated_credits;
    const nextBonus = input.bonus_credits !== undefined ? Math.max(0, Math.floor(input.bonus_credits)) : current.bonus_credits;
    const nextUsed = input.used_credits !== undefined ? Math.max(0, Math.floor(input.used_credits)) : current.used_credits;
    const delta = nextAllocated + nextBonus - nextUsed - current.remaining_credits;
    const nextRemaining = Math.max(0, nextAllocated + nextBonus - nextUsed);
    const now = nowIso();

    if (supabaseClient && activeDriver === 'supabase') {
      const { error } = await supabaseClient
        .from('workspace_credit_balances')
        .update({
          allocated_credits: nextAllocated,
          bonus_credits: nextBonus,
          used_credits: nextUsed,
          updated_at: now,
        })
        .eq('organization_id', organizationId)
        .eq('period_month', current.period_month);
      if (error) throw new Error(error.message);

      if (delta !== 0) {
        await supabaseClient.from('credit_transactions').insert({
          id: newId(),
          organization_id: organizationId,
          user_id: input.userId || null,
          period_month: current.period_month,
          tx_type: 'adjustment',
          credits_delta: delta,
          balance_after: nextRemaining,
          operation: 'admin_adjustment',
          reference_id: '',
          reason: input.reason || 'Super Admin credit adjustment',
          created_at: now,
        });
      }
      return this.getOrCreateCreditBalance(organizationId, current.period_month);
    }

    const tx = sqlite.transaction(() => {
      sqlite
        .prepare(
          `UPDATE workspace_credit_balances
           SET allocated_credits = ?, bonus_credits = ?, used_credits = ?, updated_at = ?
           WHERE organization_id = ? AND period_month = ?`
        )
        .run(nextAllocated, nextBonus, nextUsed, now, organizationId, current.period_month);

      if (delta !== 0) {
        sqlite
          .prepare(
            `INSERT INTO credit_transactions (id, organization_id, user_id, period_month, tx_type, credits_delta, balance_after, operation, reference_id, reason, created_at)
             VALUES (?, ?, ?, ?, 'adjustment', ?, ?, 'admin_adjustment', '', ?, ?)`
          )
          .run(
            newId(),
            organizationId,
            input.userId || null,
            current.period_month,
            delta,
            nextRemaining,
            input.reason || 'Super Admin credit adjustment',
            now
          );
      }
    });
    tx();
    return this.getOrCreateCreditBalance(organizationId, current.period_month);
  },

  async reserveManagedAiCredits(input: {
    organizationId: string;
    userId?: string | null;
    operation: string;
    creditsRequired: number;
  }): Promise<{
    transactionId: string;
    periodMonth: string;
    creditsReserved: number;
    balanceAfter: number;
    usedCredits: number;
    totalLimitCredits: number;
  }> {
    const creditsRequired = Math.max(1, Math.floor(input.creditsRequired));
    const platformCfg = await this.getPlatformAiConfig();
    if (!platformCfg.managed_ai_enabled) {
      const err = new Error('GLIDE Managed AI is currently disabled by platform administration.');
      (err as Error & { statusCode?: number }).statusCode = 403;
      throw err;
    }

    const ws = await this.getWorkspaceAiSettings(input.organizationId);
    if (ws.ai_restricted) {
      const err = new Error(ws.restriction_reason || 'AI access is restricted for this workspace.');
      (err as Error & { statusCode?: number }).statusCode = 403;
      throw err;
    }

    const periodMonth = nowIso().slice(0, 7);
    const todayPrefix = nowIso().slice(0, 10);
    await this.getOrCreateCreditBalance(input.organizationId, periodMonth);

    if (supabaseClient && activeDriver === 'supabase') {
      const todayIso = `${todayPrefix}T00:00:00.000Z`;
      const monthIso = `${periodMonth}-01T00:00:00.000Z`;
      const [bal, txTodayRes, wsCostRes, globalCostRes] = await Promise.all([
        this.getOrCreateCreditBalance(input.organizationId, periodMonth),
        supabaseClient
          .from('credit_transactions')
          .select('tx_type, credits_delta')
          .eq('organization_id', input.organizationId)
          .gte('created_at', todayIso),
        supabaseClient
          .from('ai_usage_ledger')
          .select('estimated_cost_cents, created_at')
          .eq('organization_id', input.organizationId)
          .eq('ai_mode', 'managed')
          .gte('created_at', monthIso),
        supabaseClient
          .from('ai_usage_ledger')
          .select('estimated_cost_cents, created_at')
          .eq('ai_mode', 'managed')
          .gte('created_at', monthIso),
      ]);

      const dailyNetCredits = (txTodayRes.data || []).reduce((acc, row) => {
        const d = Number((row as { credits_delta: number }).credits_delta || 0);
        const t = String((row as { tx_type: string }).tx_type);
        if (t === 'deduction') return acc + Math.abs(d);
        if (t === 'refund') return acc - Math.abs(d);
        return acc;
      }, 0);

      if (dailyNetCredits + creditsRequired > ws.daily_credit_limit) {
        const err = new Error(`Daily Managed AI credit limit (${ws.daily_credit_limit}) reached. Try again tomorrow or switch to BYOK.`);
        (err as Error & { statusCode?: number }).statusCode = 429;
        throw err;
      }
      if (bal.used_credits + creditsRequired > ws.monthly_credit_limit + bal.bonus_credits) {
        const err = new Error(`Monthly Managed AI credit limit (${ws.monthly_credit_limit}) reached. Upgrade plan or switch to BYOK.`);
        (err as Error & { statusCode?: number }).statusCode = 402;
        throw err;
      }
      if (bal.remaining_credits < creditsRequired) {
        const err = new Error(`Insufficient Managed AI credits (${bal.remaining_credits} remaining, ${creditsRequired} required).`);
        (err as Error & { statusCode?: number }).statusCode = 402;
        throw err;
      }

      const wsMonthCost = (wsCostRes.data || []).reduce((a, r) => a + Number((r as { estimated_cost_cents: number }).estimated_cost_cents || 0), 0);
      const wsTodayCost = (wsCostRes.data || [])
        .filter((r) => String((r as { created_at: string }).created_at).startsWith(todayPrefix))
        .reduce((a, r) => a + Number((r as { estimated_cost_cents: number }).estimated_cost_cents || 0), 0);
      if (wsTodayCost >= ws.daily_usd_cap_cents || wsMonthCost >= ws.monthly_usd_cap_cents) {
        const err = new Error('Workspace Managed AI spending cap reached for this period.');
        (err as Error & { statusCode?: number }).statusCode = 402;
        throw err;
      }

      const globalMonthCost = (globalCostRes.data || []).reduce((a, r) => a + Number((r as { estimated_cost_cents: number }).estimated_cost_cents || 0), 0);
      const globalTodayCost = (globalCostRes.data || [])
        .filter((r) => String((r as { created_at: string }).created_at).startsWith(todayPrefix))
        .reduce((a, r) => a + Number((r as { estimated_cost_cents: number }).estimated_cost_cents || 0), 0);
      if (globalTodayCost >= platformCfg.global_daily_usd_cap_cents || globalMonthCost >= platformCfg.global_monthly_usd_cap_cents) {
        const err = new Error('Platform Managed AI spending cap reached temporarily. Switch to BYOK or try later.');
        (err as Error & { statusCode?: number }).statusCode = 429;
        throw err;
      }

      const now = nowIso();
      const txId = newId();
      const nextUsed = bal.used_credits + creditsRequired;
      const balanceAfter = Math.max(0, bal.allocated_credits + bal.bonus_credits - nextUsed);

      const { data: updatedRows, error: updErr } = await supabaseClient
        .from('workspace_credit_balances')
        .update({ used_credits: nextUsed, updated_at: now })
        .eq('organization_id', input.organizationId)
        .eq('period_month', periodMonth)
        .eq('used_credits', bal.used_credits)
        .select('id');
      if (updErr || !updatedRows || updatedRows.length === 0) {
        const err = new Error('Concurrent credit balance update detected; please retry.');
        (err as Error & { statusCode?: number }).statusCode = 409;
        throw err;
      }

      await supabaseClient.from('credit_transactions').insert({
        id: txId,
        organization_id: input.organizationId,
        user_id: input.userId || null,
        period_month: periodMonth,
        tx_type: 'deduction',
        credits_delta: -creditsRequired,
        balance_after: balanceAfter,
        operation: input.operation,
        reference_id: '',
        reason: `Managed AI: ${input.operation}`,
        created_at: now,
      });

      return {
        transactionId: txId,
        periodMonth,
        creditsReserved: creditsRequired,
        balanceAfter,
        usedCredits: nextUsed,
        totalLimitCredits: bal.allocated_credits + bal.bonus_credits,
      };
    }

    const atomicReserve = sqlite.transaction(() => {
      const balRow = sqlite
        .prepare('SELECT * FROM workspace_credit_balances WHERE organization_id = ? AND period_month = ?')
        .get(input.organizationId, periodMonth) as {
          allocated_credits: number;
          bonus_credits: number;
          used_credits: number;
        };

      const totalAvailablePool = Number(balRow.allocated_credits) + Number(balRow.bonus_credits);
      const currentUsed = Number(balRow.used_credits);
      const remaining = Math.max(0, totalAvailablePool - currentUsed);

      const dailyRow = sqlite
        .prepare(
          `SELECT
             COALESCE(SUM(CASE WHEN tx_type = 'deduction' THEN ABS(credits_delta) WHEN tx_type = 'refund' THEN -ABS(credits_delta) ELSE 0 END), 0) as net_today
           FROM credit_transactions
           WHERE organization_id = ? AND created_at LIKE ?`
        )
        .get(input.organizationId, `${todayPrefix}%`) as { net_today: number };

      const dailyNetCredits = Math.max(0, Number(dailyRow?.net_today || 0));
      if (dailyNetCredits + creditsRequired > ws.daily_credit_limit) {
        const err = new Error(
          `Daily Managed AI credit limit (${ws.daily_credit_limit}) reached (${dailyNetCredits} used today). Try again tomorrow or switch to BYOK.`
        );
        (err as Error & { statusCode?: number }).statusCode = 429;
        throw err;
      }

      if (currentUsed + creditsRequired > ws.monthly_credit_limit + Number(balRow.bonus_credits)) {
        const err = new Error(
          `Monthly Managed AI credit limit (${ws.monthly_credit_limit}) reached. Upgrade your plan or switch to BYOK.`
        );
        (err as Error & { statusCode?: number }).statusCode = 402;
        throw err;
      }

      const wsCostRow = sqlite
        .prepare(
          `SELECT
             COALESCE(SUM(estimated_cost_cents), 0) as month_cost,
             COALESCE(SUM(CASE WHEN created_at LIKE ? THEN estimated_cost_cents ELSE 0 END), 0) as day_cost
           FROM ai_usage_ledger
           WHERE organization_id = ? AND ai_mode = 'managed' AND created_at LIKE ?`
        )
        .get(`${todayPrefix}%`, input.organizationId, `${periodMonth}%`) as { month_cost: number; day_cost: number };

      if (Number(wsCostRow?.day_cost || 0) >= ws.daily_usd_cap_cents || Number(wsCostRow?.month_cost || 0) >= ws.monthly_usd_cap_cents) {
        const err = new Error('Workspace Managed AI spending cap reached for this billing period.');
        (err as Error & { statusCode?: number }).statusCode = 402;
        throw err;
      }

      const globalCostRow = sqlite
        .prepare(
          `SELECT
             COALESCE(SUM(estimated_cost_cents), 0) as month_cost,
             COALESCE(SUM(CASE WHEN created_at LIKE ? THEN estimated_cost_cents ELSE 0 END), 0) as day_cost
           FROM ai_usage_ledger
           WHERE ai_mode = 'managed' AND created_at LIKE ?`
        )
        .get(`${todayPrefix}%`, `${periodMonth}%`) as { month_cost: number; day_cost: number };

      if (
        Number(globalCostRow?.day_cost || 0) >= platformCfg.global_daily_usd_cap_cents ||
        Number(globalCostRow?.month_cost || 0) >= platformCfg.global_monthly_usd_cap_cents
      ) {
        const err = new Error('Platform Managed AI spending cap reached temporarily. Switch to BYOK or try later.');
        (err as Error & { statusCode?: number }).statusCode = 429;
        throw err;
      }

      const now = nowIso();
      const upd = sqlite
        .prepare(
          `UPDATE workspace_credit_balances
           SET used_credits = used_credits + ?, updated_at = ?
           WHERE organization_id = ? AND period_month = ? AND (allocated_credits + bonus_credits - used_credits) >= ?`
        )
        .run(creditsRequired, now, input.organizationId, periodMonth, creditsRequired);

      if (upd.changes === 0) {
        const err = new Error(
          `Insufficient Managed AI credits (${remaining} remaining, ${creditsRequired} required). Add credits or switch to BYOK.`
        );
        (err as Error & { statusCode?: number }).statusCode = 402;
        throw err;
      }

      const txId = newId();
      const nextUsed = currentUsed + creditsRequired;
      const balanceAfter = Math.max(0, totalAvailablePool - nextUsed);

      sqlite
        .prepare(
          `INSERT INTO credit_transactions (id, organization_id, user_id, period_month, tx_type, credits_delta, balance_after, operation, reference_id, reason, created_at)
           VALUES (?, ?, ?, ?, 'deduction', ?, ?, ?, '', ?, ?)`
        )
        .run(
          txId,
          input.organizationId,
          input.userId || null,
          periodMonth,
          -creditsRequired,
          balanceAfter,
          input.operation,
          `Managed AI: ${input.operation}`,
          now
        );

      return {
        transactionId: txId,
        periodMonth,
        creditsReserved: creditsRequired,
        balanceAfter,
        usedCredits: nextUsed,
        totalLimitCredits: totalAvailablePool,
      };
    });

    return atomicReserve();
  },

  async refundManagedAiCredits(input: {
    organizationId: string;
    userId?: string | null;
    periodMonth: string;
    operation: string;
    creditsToRefund: number;
    referenceTxId: string;
    reason: string;
  }): Promise<{ balanceAfter: number }> {
    const credits = Math.max(1, Math.floor(input.creditsToRefund));
    const now = nowIso();

    if (supabaseClient && activeDriver === 'supabase') {
      const bal = await this.getOrCreateCreditBalance(input.organizationId, input.periodMonth);
      const nextUsed = Math.max(0, bal.used_credits - credits);
      const nextRefunded = bal.refunded_credits + credits;
      const balanceAfter = Math.max(0, bal.allocated_credits + bal.bonus_credits - nextUsed);
      await supabaseClient
        .from('workspace_credit_balances')
        .update({ used_credits: nextUsed, refunded_credits: nextRefunded, updated_at: now })
        .eq('organization_id', input.organizationId)
        .eq('period_month', input.periodMonth);

      await supabaseClient.from('credit_transactions').insert({
        id: newId(),
        organization_id: input.organizationId,
        user_id: input.userId || null,
        period_month: input.periodMonth,
        tx_type: 'refund',
        credits_delta: credits,
        balance_after: balanceAfter,
        operation: input.operation,
        reference_id: input.referenceTxId,
        reason: input.reason.slice(0, 300),
        created_at: now,
      });
      return { balanceAfter };
    }

    const tx = sqlite.transaction(() => {
      sqlite
        .prepare(
          `UPDATE workspace_credit_balances
           SET used_credits = MAX(0, used_credits - ?),
               refunded_credits = refunded_credits + ?,
               updated_at = ?
           WHERE organization_id = ? AND period_month = ?`
        )
        .run(credits, credits, now, input.organizationId, input.periodMonth);

      const bal = sqlite
        .prepare('SELECT allocated_credits, bonus_credits, used_credits FROM workspace_credit_balances WHERE organization_id = ? AND period_month = ?')
        .get(input.organizationId, input.periodMonth) as { allocated_credits: number; bonus_credits: number; used_credits: number } | undefined;

      const balanceAfter = bal ? Math.max(0, Number(bal.allocated_credits) + Number(bal.bonus_credits) - Number(bal.used_credits)) : 0;

      sqlite
        .prepare(
          `INSERT INTO credit_transactions (id, organization_id, user_id, period_month, tx_type, credits_delta, balance_after, operation, reference_id, reason, created_at)
           VALUES (?, ?, ?, ?, 'refund', ?, ?, ?, ?, ?, ?)`
        )
        .run(
          newId(),
          input.organizationId,
          input.userId || null,
          input.periodMonth,
          credits,
          balanceAfter,
          input.operation,
          input.referenceTxId,
          input.reason.slice(0, 300),
          now
        );
      return { balanceAfter };
    });

    return tx();
  },

  async logAiUsageLedger(entry: Omit<AiUsageLedgerRecord, 'id' | 'created_at'>): Promise<AiUsageLedgerRecord> {
    const rec: AiUsageLedgerRecord = {
      id: newId(),
      ...entry,
      error_message: (entry.error_message || '').slice(0, 500),
      created_at: nowIso(),
    };

    if (supabaseClient && activeDriver === 'supabase') {
      await supabaseClient.from('ai_usage_ledger').insert(rec);
      return rec;
    }

    sqlite
      .prepare(
        `INSERT INTO ai_usage_ledger
         (id, organization_id, user_id, ai_provider, ai_mode, agent_slug, model, operation, input_tokens, output_tokens, total_tokens, credits_consumed, estimated_cost_cents, status, error_message, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        rec.id,
        rec.organization_id,
        rec.user_id,
        rec.ai_provider,
        rec.ai_mode,
        rec.agent_slug,
        rec.model,
        rec.operation,
        rec.input_tokens,
        rec.output_tokens,
        rec.total_tokens,
        rec.credits_consumed,
        rec.estimated_cost_cents,
        rec.status,
        rec.error_message,
        rec.created_at
      );
    return rec;
  },

  async listCreditTransactions(organizationId: string, limit = 30): Promise<CreditTransaction[]> {
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('credit_transactions')
        .select('*')
        .eq('organization_id', organizationId)
        .order('created_at', { ascending: false })
        .limit(limit);
      return (data || []) as CreditTransaction[];
    }
    return sqlite
      .prepare('SELECT * FROM credit_transactions WHERE organization_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(organizationId, limit) as CreditTransaction[];
  },

  async listAiUsageLedger(organizationId: string, days = 30, limit = 100): Promise<AiUsageLedgerRecord[]> {
    const since = new Date(Date.now() - days * 86_400_000).toISOString();
    if (supabaseClient && activeDriver === 'supabase') {
      const { data } = await supabaseClient
        .from('ai_usage_ledger')
        .select('*')
        .eq('organization_id', organizationId)
        .gte('created_at', since)
        .order('created_at', { ascending: false })
        .limit(limit);
      return (data || []) as AiUsageLedgerRecord[];
    }
    return sqlite
      .prepare('SELECT * FROM ai_usage_ledger WHERE organization_id = ? AND created_at >= ? ORDER BY created_at DESC LIMIT ?')
      .all(organizationId, since, limit) as AiUsageLedgerRecord[];
  },

  async getWorkspaceAiUsageSummary(organizationId: string) {
    const todayPrefix = nowIso().slice(0, 10);
    const monthPrefix = nowIso().slice(0, 7);
    const ledger = await this.listAiUsageLedger(organizationId, 31, 1000);
    const monthRows = ledger.filter((r) => r.created_at.startsWith(monthPrefix));
    const todayRows = monthRows.filter((r) => r.created_at.startsWith(todayPrefix));
    return {
      usageToday: {
        creditsUsed: todayRows.reduce((a, r) => a + Number(r.credits_consumed || 0), 0),
        requests: todayRows.length,
        tokens: todayRows.reduce((a, r) => a + Number(r.total_tokens || 0), 0),
        estimatedCostCents: Number(todayRows.reduce((a, r) => a + Number(r.estimated_cost_cents || 0), 0).toFixed(4)),
      },
      usageMonth: {
        creditsUsed: monthRows.reduce((a, r) => a + Number(r.credits_consumed || 0), 0),
        requests: monthRows.length,
        tokens: monthRows.reduce((a, r) => a + Number(r.total_tokens || 0), 0),
        estimatedCostCents: Number(monthRows.reduce((a, r) => a + Number(r.estimated_cost_cents || 0), 0).toFixed(4)),
      },
      recentUsage: ledger.slice(0, 25),
    };
  },

  async getPlatformAiOverview() {
    const config = await this.getPlatformAiConfig();
    const since30d = new Date(Date.now() - 30 * 86_400_000).toISOString();
    const todayPrefix = nowIso().slice(0, 10);
    const currentMonth = nowIso().slice(0, 7);

    let orgs: Organization[] = [];
    let ledger: AiUsageLedgerRecord[] = [];
    let wsSettingsList: WorkspaceAiSettings[] = [];
    let balances: WorkspaceCreditBalance[] = [];

    if (supabaseClient && activeDriver === 'supabase') {
      const [oRes, lRes, wRes, bRes] = await Promise.all([
        supabaseClient.from('organizations').select('*').order('created_at', { ascending: false }),
        supabaseClient.from('ai_usage_ledger').select('*').gte('created_at', since30d).order('created_at', { ascending: false }).limit(3000),
        supabaseClient.from('workspace_ai_settings').select('*'),
        supabaseClient.from('workspace_credit_balances').select('*').eq('period_month', currentMonth),
      ]);
      orgs = (oRes.data || []) as Organization[];
      ledger = (lRes.data || []) as AiUsageLedgerRecord[];
      wsSettingsList = (wRes.data || []) as WorkspaceAiSettings[];
      balances = (bRes.data || []) as WorkspaceCreditBalance[];
    } else {
      orgs = sqlite.prepare('SELECT * FROM organizations ORDER BY created_at DESC').all() as Organization[];
      ledger = sqlite
        .prepare('SELECT * FROM ai_usage_ledger WHERE created_at >= ? ORDER BY created_at DESC LIMIT 3000')
        .all(since30d) as AiUsageLedgerRecord[];
      wsSettingsList = (sqlite.prepare('SELECT * FROM workspace_ai_settings').all() as Array<Record<string, unknown>>).map((r) => ({
        id: String(r.id),
        organization_id: String(r.organization_id),
        ai_mode: r.ai_mode === 'byok' ? 'byok' : 'managed',
        preferred_model: String(r.preferred_model || 'gemini-4-hydrogen'),
        monthly_credit_limit: Number(r.monthly_credit_limit ?? 150),
        daily_credit_limit: Number(r.daily_credit_limit ?? 50),
        monthly_usd_cap_cents: Number(r.monthly_usd_cap_cents ?? 1500),
        daily_usd_cap_cents: Number(r.daily_usd_cap_cents ?? 300),
        ai_restricted: Boolean(r.ai_restricted),
        restriction_reason: String(r.restriction_reason || ''),
        updated_at: String(r.updated_at || nowIso()),
      }));
      balances = (
        sqlite.prepare('SELECT * FROM workspace_credit_balances WHERE period_month = ?').all(currentMonth) as Array<Record<string, unknown>>
      ).map((r) => {
        const allocated = Number(r.allocated_credits ?? 0);
        const bonus = Number(r.bonus_credits ?? 0);
        const used = Number(r.used_credits ?? 0);
        return {
          id: String(r.id),
          organization_id: String(r.organization_id),
          period_month: String(r.period_month),
          allocated_credits: allocated,
          bonus_credits: bonus,
          used_credits: used,
          refunded_credits: Number(r.refunded_credits ?? 0),
          remaining_credits: Math.max(0, allocated + bonus - used),
          updated_at: String(r.updated_at || nowIso()),
        };
      });
    }

    const opMap = new Map<string, { operation: string; requests: number; credits: number; tokens: number; cost_cents: number; failed: number }>();
    for (const row of ledger) {
      const e = opMap.get(row.operation) || { operation: row.operation, requests: 0, credits: 0, tokens: 0, cost_cents: 0, failed: 0 };
      e.requests += 1;
      e.credits += Number(row.credits_consumed || 0);
      e.tokens += Number(row.total_tokens || 0);
      e.cost_cents += Number(row.estimated_cost_cents || 0);
      if (row.status !== 'success') e.failed += 1;
      opMap.set(row.operation, e);
    }

    const wsMap = new Map(wsSettingsList.map((w) => [w.organization_id, w]));
    const balMap = new Map(balances.map((b) => [b.organization_id, b]));

    const byWorkspace = await Promise.all(
      orgs.map(async (o) => {
        const ws = wsMap.get(o.id) || (await this.getWorkspaceAiSettings(o.id));
        const bal = balMap.get(o.id) || (await this.getOrCreateCreditBalance(o.id, currentMonth));
        const wsRows = ledger.filter((l) => l.organization_id === o.id);
        return {
          organization_id: o.id,
          organization_name: o.name,
          ai_mode: ws.ai_mode,
          preferred_model: ws.preferred_model,
          ai_restricted: ws.ai_restricted,
          monthly_credit_limit: ws.monthly_credit_limit,
          daily_credit_limit: ws.daily_credit_limit,
          allocated_credits: bal.allocated_credits,
          bonus_credits: bal.bonus_credits,
          used_credits: bal.used_credits,
          remaining_credits: Math.max(0, bal.allocated_credits + bal.bonus_credits - bal.used_credits),
          requests_30d: wsRows.length,
          tokens_30d: wsRows.reduce((a, r) => a + Number(r.total_tokens || 0), 0),
          cost_cents_30d: Number(wsRows.reduce((a, r) => a + Number(r.estimated_cost_cents || 0), 0).toFixed(4)),
        };
      })
    );

    const activeWorkspaceIds = new Set(ledger.map((l) => l.organization_id));

    return {
      config,
      summary: {
        totalRequests30d: ledger.length,
        managedRequests30d: ledger.filter((l) => l.ai_mode === 'managed').length,
        byokRequests30d: ledger.filter((l) => l.ai_mode === 'byok').length,
        failedRequests30d: ledger.filter((l) => l.status === 'failed').length,
        refundedRequests30d: ledger.filter((l) => l.status === 'refunded').length,
        totalTokens30d: ledger.reduce((a, l) => a + Number(l.total_tokens || 0), 0),
        totalEstimatedCostCents30d: Number(ledger.reduce((a, l) => a + Number(l.estimated_cost_cents || 0), 0).toFixed(4)),
        todayEstimatedCostCents: Number(
          ledger
            .filter((l) => l.created_at.startsWith(todayPrefix))
            .reduce((a, l) => a + Number(l.estimated_cost_cents || 0), 0)
            .toFixed(4)
        ),
        totalCreditsConsumed30d: ledger.reduce((a, l) => a + Number(l.credits_consumed || 0), 0),
        activeAiWorkspaces: activeWorkspaceIds.size,
      },
      byOperation: Array.from(opMap.values()).sort((a, b) => b.requests - a.requests),
      byWorkspace,
      recentLedger: ledger.slice(0, 40),
    };
  },
};
