-- GLIDE — Production PostgreSQL + pgvector Multi-Tenant Schema for Supabase
-- Run this script in your Supabase SQL Editor to provision all relational tables,
-- indexes, vector similarity RPC, and tenant-scoped Row Level Security policies.
--
-- SECURITY NOTE:
-- 1. Supabase connections using the server-side `service_role` / `SUPABASE_SECRET_KEY`
--    bypass Row Level Security by design in PostgreSQL. Therefore, GLIDE enforces strict
--    application-layer tenant scoping (`organization_id` + verified `workspace_memberships`)
--    on every query in `server/db.ts`.
-- 2. The RLS policies below enforce strict workspace isolation for any authenticated
--    PostgREST / client / JWT role (`authenticated`) using `auth.jwt()` / request claims.

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS vector;

-- 1. Organizations / Workspaces (Multi-tenant root)
CREATE TABLE IF NOT EXISTS organizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Users (with platform_role separated from customer workspace role)
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'admin', 'member')),
  workspace_role TEXT NOT NULL DEFAULT 'workspace_owner' CHECK (workspace_role IN ('workspace_owner', 'workspace_member')),
  platform_role TEXT NOT NULL DEFAULT 'user' CHECK (platform_role IN ('super_admin', 'user')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  email_verified_at TIMESTAMPTZ,
  password_hash TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2b. Workspace Memberships (Strict multi-workspace user ownership & membership)
CREATE TABLE IF NOT EXISTS workspace_memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'workspace_owner' CHECK (role IN ('workspace_owner', 'workspace_member')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (workspace_id, user_id)
);

-- 3. Persistent Sessions
CREATE TABLE IF NOT EXISTS user_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3b. Email Verification Tokens (Single-use SHA-256 hash, expiring)
CREATE TABLE IF NOT EXISTS email_verification_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3c. Password Reset Tokens (Short-lived single-use SHA-256 hash)
CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3d. OAuth CSRF State Store (Short-lived single-use nonce)
CREATE TABLE IF NOT EXISTS oauth_states (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  state_hash TEXT NOT NULL UNIQUE,
  provider TEXT NOT NULL CHECK (provider IN ('google', 'microsoft')),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  redirect_uri TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3e. Workspace Subscriptions & Plan Limits
CREATE TABLE IF NOT EXISTS subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL UNIQUE REFERENCES organizations(id) ON DELETE CASCADE,
  plan_tier TEXT NOT NULL DEFAULT 'byok_preview' CHECK (plan_tier IN ('starter', 'growth', 'agency', 'byok_preview')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'trialing', 'past_due', 'suspended', 'cancelled')),
  monthly_price_cents INTEGER NOT NULL DEFAULT 0,
  lead_limit INTEGER NOT NULL DEFAULT 10000,
  mailbox_limit INTEGER NOT NULL DEFAULT 25,
  daily_email_limit INTEGER NOT NULL DEFAULT 1000,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3f. Support Tickets
CREATE TABLE IF NOT EXISTS support_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES organizations(id) ON DELETE SET NULL,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  ticket_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  company TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT 'General Inquiry',
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved')),
  admin_note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Leads
CREATE TABLE IF NOT EXISTS leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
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
  research_status TEXT NOT NULL DEFAULT 'pending' CHECK (research_status IN ('pending', 'researching', 'completed', 'failed', 'skipped')),
  outreach_status TEXT NOT NULL DEFAULT 'new' CHECK (outreach_status IN ('new', 'queued', 'in_sequence', 'replied', 'interested', 'bounced', 'unsubscribed', 'suppressed', 'completed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, email)
);

-- 5. Lead Research Reports
CREATE TABLE IF NOT EXISTS lead_research (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  lead_id UUID NOT NULL UNIQUE REFERENCES leads(id) ON DELETE CASCADE,
  company_overview TEXT NOT NULL DEFAULT '',
  main_services JSONB NOT NULL DEFAULT '[]'::jsonb,
  target_audience TEXT NOT NULL DEFAULT '',
  business_positioning TEXT NOT NULL DEFAULT '',
  website_observations JSONB NOT NULL DEFAULT '[]'::jsonb,
  operational_challenges JSONB NOT NULL DEFAULT '[]'::jsonb,
  bottleneck_hypotheses JSONB NOT NULL DEFAULT '[]'::jsonb,
  opportunities JSONB NOT NULL DEFAULT '[]'::jsonb,
  personalization_angles JSONB NOT NULL DEFAULT '[]'::jsonb,
  recommended_framework TEXT NOT NULL DEFAULT 'A',
  recommended_reason TEXT NOT NULL DEFAULT '',
  verified_facts JSONB NOT NULL DEFAULT '[]'::jsonb,
  unknown_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
  confidence_score INTEGER NOT NULL DEFAULT 0 CHECK (confidence_score >= 0 AND confidence_score <= 100),
  source_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
  raw_markdown TEXT NOT NULL DEFAULT '',
  crawl_provider TEXT NOT NULL DEFAULT '',
  content_hash TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE lead_research ADD COLUMN IF NOT EXISTS crawl_provider TEXT NOT NULL DEFAULT '';
ALTER TABLE lead_research ADD COLUMN IF NOT EXISTS content_hash TEXT NOT NULL DEFAULT '';

-- 6. Mailboxes (Universal OAuth 2.0 & SMTP/IMAP with AES-256-GCM encrypted credentials)
CREATE TABLE IF NOT EXISTS mailboxes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  provider TEXT NOT NULL DEFAULT 'spacemail',
  connection_type TEXT NOT NULL DEFAULT 'smtp_imap' CHECK (connection_type IN ('oauth2', 'smtp_imap')),
  connection_status TEXT NOT NULL DEFAULT 'connected' CHECK (connection_status IN ('connected', 'disconnected', 'error', 'token_expired')),
  smtp_host TEXT NOT NULL DEFAULT 'mail.spacemail.com',
  smtp_port INTEGER NOT NULL DEFAULT 465,
  smtp_encryption TEXT NOT NULL DEFAULT 'ssl' CHECK (smtp_encryption IN ('ssl', 'starttls', 'none')),
  smtp_user TEXT NOT NULL DEFAULT '',
  smtp_pass_enc TEXT NOT NULL DEFAULT '',
  imap_host TEXT NOT NULL DEFAULT 'mail.spacemail.com',
  imap_port INTEGER NOT NULL DEFAULT 993,
  imap_encryption TEXT NOT NULL DEFAULT 'ssl' CHECK (imap_encryption IN ('ssl', 'starttls', 'none')),
  imap_user TEXT NOT NULL DEFAULT '',
  imap_pass_enc TEXT NOT NULL DEFAULT '',
  encrypted_access_token TEXT NOT NULL DEFAULT '',
  encrypted_refresh_token TEXT NOT NULL DEFAULT '',
  token_expires_at TIMESTAMPTZ,
  oauth_scopes JSONB NOT NULL DEFAULT '[]'::jsonb,
  daily_limit INTEGER NOT NULL DEFAULT 30,
  sent_today INTEGER NOT NULL DEFAULT 0,
  total_sent INTEGER NOT NULL DEFAULT 0,
  replies_received INTEGER NOT NULL DEFAULT 0,
  last_reset_date DATE NOT NULL DEFAULT CURRENT_DATE,
  last_sync_at TIMESTAMPTZ,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  health_status TEXT NOT NULL DEFAULT 'unverified' CHECK (health_status IN ('healthy', 'unverified', 'error', 'disabled')),
  last_checked_at TIMESTAMPTZ,
  last_error TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, email)
);

-- 7. Campaigns
CREATE TABLE IF NOT EXISTS campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'paused', 'completed', 'stopped')),
  target_audience TEXT NOT NULL DEFAULT '',
  selected_services JSONB NOT NULL DEFAULT '[]'::jsonb,
  daily_limit INTEGER NOT NULL DEFAULT 50,
  sending_days JSONB NOT NULL DEFAULT '["Mon","Tue","Wed","Thu","Fri"]'::jsonb,
  start_time TEXT NOT NULL DEFAULT '08:30',
  end_time TEXT NOT NULL DEFAULT '17:00',
  timezone TEXT NOT NULL DEFAULT 'America/New_York',
  mailbox_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  track_opens BOOLEAN NOT NULL DEFAULT FALSE,
  auto_reply_policy TEXT NOT NULL DEFAULT 'manual_approval' CHECK (auto_reply_policy IN ('manual_approval', 'notify_only')),
  ab_testing_mode TEXT NOT NULL DEFAULT 'auto_ai_decide' CHECK (ab_testing_mode IN ('auto_ai_decide', 'ab_split_rotate')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Email Sequences (4 steps per campaign)
CREATE TABLE IF NOT EXISTS email_sequences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  campaign_id UUID NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  step_number INTEGER NOT NULL CHECK (step_number >= 1 AND step_number <= 4),
  delay_days INTEGER NOT NULL DEFAULT 0,
  subject_guidance TEXT NOT NULL DEFAULT '',
  angle_guidance TEXT NOT NULL DEFAULT '',
  UNIQUE (campaign_id, step_number)
);

-- 9. Campaign Leads
CREATE TABLE IF NOT EXISTS campaign_leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  campaign_id UUID NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  lead_id UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  current_step INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'copy_generating', 'scheduled', 'in_sequence', 'replied', 'completed', 'bounced', 'unsubscribed', 'suppressed', 'paused')),
  assigned_mailbox_id UUID REFERENCES mailboxes(id) ON DELETE SET NULL,
  next_send_at TIMESTAMPTZ,
  last_sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (campaign_id, lead_id)
);

-- 10. Email Variations (3 AI-generated A/B/C variations + QC scoring per step)
CREATE TABLE IF NOT EXISTS email_variations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  campaign_lead_id UUID NOT NULL REFERENCES campaign_leads(id) ON DELETE CASCADE,
  step_number INTEGER NOT NULL CHECK (step_number >= 1 AND step_number <= 4),
  variation_index INTEGER NOT NULL CHECK (variation_index >= 1 AND variation_index <= 3),
  variant_code TEXT NOT NULL DEFAULT 'A' CHECK (variant_code IN ('A', 'B', 'C')),
  angle_name TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  score INTEGER NOT NULL DEFAULT 0,
  evaluation_notes TEXT NOT NULL DEFAULT '',
  is_selected BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (campaign_lead_id, step_number, variation_index)
);

-- 11. Scheduled Emails
CREATE TABLE IF NOT EXISTS scheduled_emails (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  campaign_id UUID NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  campaign_lead_id UUID NOT NULL REFERENCES campaign_leads(id) ON DELETE CASCADE,
  lead_id UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  mailbox_id UUID REFERENCES mailboxes(id) ON DELETE SET NULL,
  step_number INTEGER NOT NULL,
  variant_code TEXT NOT NULL DEFAULT 'A',
  framework_name TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  scheduled_for_utc TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'sent', 'failed', 'cancelled')),
  idempotency_key TEXT NOT NULL UNIQUE,
  unsubscribe_token TEXT NOT NULL UNIQUE,
  retry_count INTEGER NOT NULL DEFAULT 0,
  next_retry_at TIMESTAMPTZ,
  last_error TEXT NOT NULL DEFAULT '',
  message_id TEXT NOT NULL DEFAULT '',
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. Email Events
CREATE TABLE IF NOT EXISTS email_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  scheduled_email_id UUID REFERENCES scheduled_emails(id) ON DELETE SET NULL,
  campaign_id UUID REFERENCES campaigns(id) ON DELETE SET NULL,
  lead_id UUID REFERENCES leads(id) ON DELETE SET NULL,
  mailbox_id UUID REFERENCES mailboxes(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('sent', 'delivered', 'opened', 'clicked', 'replied', 'bounced', 'unsubscribed', 'failed')),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 13. Conversations
CREATE TABLE IF NOT EXISTS conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  lead_id UUID REFERENCES leads(id) ON DELETE SET NULL,
  campaign_id UUID REFERENCES campaigns(id) ON DELETE SET NULL,
  mailbox_id UUID REFERENCES mailboxes(id) ON DELETE SET NULL,
  prospect_email TEXT NOT NULL,
  prospect_name TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT '',
  classification TEXT NOT NULL DEFAULT 'Other' CHECK (classification IN ('Interested', 'Positive', 'Meeting request', 'Question', 'Not interested', 'Objection', 'Out of office', 'Unsubscribe', 'Bounce', 'Other')),
  classification_confidence INTEGER NOT NULL DEFAULT 0,
  classification_reason TEXT NOT NULL DEFAULT '',
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 14. Messages
CREATE TABLE IF NOT EXISTS messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK (direction IN ('outbound', 'inbound')),
  from_email TEXT NOT NULL,
  to_email TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '',
  body_text TEXT NOT NULL DEFAULT '',
  body_html TEXT NOT NULL DEFAULT '',
  message_id TEXT NOT NULL UNIQUE,
  in_reply_to TEXT NOT NULL DEFAULT '',
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 15. Suppression Records
CREATE TABLE IF NOT EXISTS suppression_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'global' CHECK (scope IN ('global', 'campaign')),
  campaign_id UUID REFERENCES campaigns(id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK (reason IN ('unsubscribe', 'bounce', 'do_not_contact', 'manual')),
  source TEXT NOT NULL DEFAULT 'system',
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 16. Knowledge Base
CREATE TABLE IF NOT EXISTS knowledge_base (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'services',
  content TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'indexed' CHECK (status IN ('pending', 'indexed', 'error')),
  chunk_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 17. Knowledge Embeddings (pgvector 768 dims)
CREATE TABLE IF NOT EXISTS knowledge_embeddings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  knowledge_id UUID NOT NULL REFERENCES knowledge_base(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL DEFAULT 0,
  chunk_text TEXT NOT NULL,
  embedding VECTOR(768),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 18. AI Agents
CREATE TABLE IF NOT EXISTS ai_agents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  slug TEXT NOT NULL CHECK (slug IN ('research', 'copywriter', 'quality_control', 'reply_classifier', 'optimizer')),
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, slug)
);

-- 19. Agent Configurations
CREATE TABLE IF NOT EXISTS agent_configurations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  agent_id UUID NOT NULL UNIQUE REFERENCES ai_agents(id) ON DELETE CASCADE,
  model TEXT NOT NULL DEFAULT 'gemini-4-hydrogen',
  fallback_model TEXT NOT NULL DEFAULT 'gemini-3.1-flash-lite',
  key_pool_mode TEXT NOT NULL DEFAULT 'all_eligible' CHECK (key_pool_mode IN ('all_eligible', 'specific_keys')),
  assigned_key_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  max_retries INTEGER NOT NULL DEFAULT 2,
  retry_backoff_ms INTEGER NOT NULL DEFAULT 1200,
  last_model_check_status TEXT NOT NULL DEFAULT 'unverified',
  last_model_checked_at TIMESTAMPTZ,
  system_instructions TEXT NOT NULL,
  temperature REAL NOT NULL DEFAULT 0.4,
  thinking_level TEXT NOT NULL DEFAULT 'LOW',
  active_version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 20. Prompt Versions
CREATE TABLE IF NOT EXISTS prompt_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  agent_id UUID NOT NULL REFERENCES ai_agents(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  model TEXT NOT NULL,
  system_instructions TEXT NOT NULL,
  temperature REAL NOT NULL DEFAULT 0.4,
  change_note TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL DEFAULT 'system',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (agent_id, version_number)
);

-- 21. Background Jobs
CREATE TABLE IF NOT EXISTS background_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  job_type TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'completed', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  run_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  locked_at TIMESTAMPTZ,
  last_error TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 22. Activity Logs & Audit Trail
CREATE TABLE IF NOT EXISTS activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  summary TEXT NOT NULL,
  level TEXT NOT NULL DEFAULT 'info' CHECK (level IN ('info', 'warning', 'error')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 23. Notifications & Application Settings
CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  sent_to_discord BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS application_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL UNIQUE REFERENCES organizations(id) ON DELETE CASCADE,
  firecrawl_key_enc TEXT NOT NULL DEFAULT '',
  discord_webhook_enc TEXT NOT NULL DEFAULT '',
  default_timezone TEXT NOT NULL DEFAULT 'America/New_York',
  default_daily_limit INTEGER NOT NULL DEFAULT 40,
  sending_window_start TEXT NOT NULL DEFAULT '08:30',
  sending_window_end TEXT NOT NULL DEFAULT '17:00',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 24. Auto-Learning Insights
CREATE TABLE IF NOT EXISTS learning_insights (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  insight_type TEXT NOT NULL CHECK (insight_type IN ('winning_pattern', 'mistake_to_avoid', 'subject_rule', 'cta_rule')),
  framework_code TEXT NOT NULL DEFAULT 'ALL',
  title TEXT NOT NULL,
  rule_text TEXT NOT NULL,
  evidence_summary TEXT NOT NULL DEFAULT '',
  confidence INTEGER NOT NULL DEFAULT 75,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 25. Multi-Gemini API Keys (AES-256-GCM encrypted at rest)
CREATE TABLE IF NOT EXISTS gemini_api_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  key_enc TEXT NOT NULL,
  key_fingerprint TEXT NOT NULL,
  key_hint TEXT NOT NULL,
  google_cloud_project TEXT NOT NULL DEFAULT '',
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  status TEXT NOT NULL DEFAULT 'untested' CHECK (status IN ('untested', 'active', 'rate_limited', 'error', 'disabled')),
  supported_models JSONB NOT NULL DEFAULT '[]'::jsonb,
  last_error TEXT NOT NULL DEFAULT '',
  last_tested_at TIMESTAMPTZ,
  request_count INTEGER NOT NULL DEFAULT 0,
  success_count INTEGER NOT NULL DEFAULT 0,
  error_count INTEGER NOT NULL DEFAULT 0,
  rate_limit_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, key_fingerprint)
);

-- 26. Gemini Rate-Limit & Cooldown Tracker
CREATE TABLE IF NOT EXISTS gemini_rate_limits (
  id TEXT PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  project_scope TEXT NOT NULL,
  model TEXT NOT NULL,
  cooldown_until TIMESTAMPTZ,
  consecutive_errors INTEGER NOT NULL DEFAULT 0,
  last_status_code INTEGER,
  last_error TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, project_scope, model)
);

-- 27. Gemini API Usage Telemetry Logs
CREATE TABLE IF NOT EXISTS gemini_usage_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  key_id TEXT,
  key_name TEXT NOT NULL,
  google_cloud_project TEXT NOT NULL DEFAULT '',
  agent_slug TEXT NOT NULL,
  model TEXT NOT NULL,
  operation TEXT NOT NULL DEFAULT 'generateContent',
  status TEXT NOT NULL CHECK (status IN ('success', 'rate_limited', 'unavailable', 'error')),
  http_status INTEGER,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  error_message TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 28. Platform AI Control & Credit Cost Config (Super Admin Global)
CREATE TABLE IF NOT EXISTS platform_ai_config (
  id TEXT PRIMARY KEY DEFAULT 'default',
  managed_ai_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  default_model TEXT NOT NULL DEFAULT 'gemini-4-hydrogen',
  default_monthly_credits INTEGER NOT NULL DEFAULT 150,
  default_daily_credit_limit INTEGER NOT NULL DEFAULT 50,
  global_daily_usd_cap_cents INTEGER NOT NULL DEFAULT 300,
  global_monthly_usd_cap_cents INTEGER NOT NULL DEFAULT 1500,
  max_output_tokens INTEGER NOT NULL DEFAULT 2048,
  max_input_chars INTEGER NOT NULL DEFAULT 32000,
  request_timeout_ms INTEGER NOT NULL DEFAULT 28000,
  max_retries INTEGER NOT NULL DEFAULT 2,
  credit_costs JSONB NOT NULL DEFAULT '{"quick_email":1,"three_variations":2,"followup_sequence":2,"deep_research":3,"reply_analysis":1,"knowledge_embedding":1,"optimizer":1,"assistant":1}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 29. Workspace AI Settings (BYOK vs Managed Mode & Per-Workspace Caps)
CREATE TABLE IF NOT EXISTS workspace_ai_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL UNIQUE REFERENCES organizations(id) ON DELETE CASCADE,
  ai_mode TEXT NOT NULL DEFAULT 'managed' CHECK (ai_mode IN ('byok', 'managed')),
  preferred_model TEXT NOT NULL DEFAULT 'gemini-4-hydrogen',
  monthly_credit_limit INTEGER NOT NULL DEFAULT 150,
  daily_credit_limit INTEGER NOT NULL DEFAULT 50,
  monthly_usd_cap_cents INTEGER NOT NULL DEFAULT 1500,
  daily_usd_cap_cents INTEGER NOT NULL DEFAULT 300,
  ai_restricted BOOLEAN NOT NULL DEFAULT FALSE,
  restriction_reason TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 30. Workspace Monthly Credit Balances
CREATE TABLE IF NOT EXISTS workspace_credit_balances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  period_month TEXT NOT NULL,
  allocated_credits INTEGER NOT NULL DEFAULT 150,
  bonus_credits INTEGER NOT NULL DEFAULT 0,
  used_credits INTEGER NOT NULL DEFAULT 0,
  refunded_credits INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, period_month)
);

-- 31. Credit Transactions Ledger
CREATE TABLE IF NOT EXISTS credit_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  period_month TEXT NOT NULL,
  tx_type TEXT NOT NULL CHECK (tx_type IN ('allocation', 'deduction', 'refund', 'adjustment')),
  credits_delta INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  operation TEXT NOT NULL DEFAULT '',
  reference_id TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 32. AI Usage & Cost Ledger (Tokens, Credits, Cost Cents)
CREATE TABLE IF NOT EXISTS ai_usage_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  ai_provider TEXT NOT NULL CHECK (ai_provider IN ('gemini_byok', 'gemini_managed')),
  ai_mode TEXT NOT NULL CHECK (ai_mode IN ('byok', 'managed')),
  agent_slug TEXT NOT NULL,
  model TEXT NOT NULL,
  operation TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  total_tokens INTEGER NOT NULL DEFAULT 0,
  credits_consumed INTEGER NOT NULL DEFAULT 0,
  estimated_cost_cents DOUBLE PRECISION NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('success', 'failed', 'refunded')),
  error_message TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_memberships_user ON workspace_memberships (user_id, workspace_id);
CREATE INDEX IF NOT EXISTS idx_leads_org_status ON leads (organization_id, outreach_status, research_status);
CREATE INDEX IF NOT EXISTS idx_scheduled_emails_due ON scheduled_emails (status, scheduled_for_utc);
CREATE INDEX IF NOT EXISTS idx_email_events_org_type ON email_events (organization_id, event_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_conversations_org_last ON conversations (organization_id, last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_suppression_org_email ON suppression_records (organization_id, email);
CREATE INDEX IF NOT EXISTS idx_background_jobs_pending ON background_jobs (status, run_at);
CREATE INDEX IF NOT EXISTS idx_activity_logs_org ON activity_logs (organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_learning_insights_org ON learning_insights (organization_id, is_active);
CREATE INDEX IF NOT EXISTS idx_gemini_keys_org ON gemini_api_keys (organization_id, is_enabled);
CREATE INDEX IF NOT EXISTS idx_gemini_rate_limits_org ON gemini_rate_limits (organization_id, project_scope, model);
CREATE INDEX IF NOT EXISTS idx_gemini_usage_logs_org_created ON gemini_usage_logs (organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_credit_tx_org_created ON credit_transactions (organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_usage_ledger_org_created ON ai_usage_ledger (organization_id, created_at DESC);

-- Vector similarity search helper for pgvector
CREATE OR REPLACE FUNCTION match_knowledge_embeddings (
  query_embedding VECTOR(768),
  match_organization_id UUID,
  match_count INT DEFAULT 5
) RETURNS TABLE (
  id UUID,
  knowledge_id UUID,
  chunk_text TEXT,
  similarity FLOAT
) LANGUAGE SQL STABLE AS $$
  SELECT
    ke.id,
    ke.knowledge_id,
    ke.chunk_text,
    1 - (ke.embedding <=> query_embedding) AS similarity
  FROM knowledge_embeddings ke
  WHERE ke.organization_id = match_organization_id
    AND ke.embedding IS NOT NULL
  ORDER BY ke.embedding <=> query_embedding
  LIMIT match_count;
$$;

-- Helper returning verified tenant organization_id / user_id from JWT claims or app context
CREATE OR REPLACE FUNCTION public.glide_current_org_id() RETURNS UUID
LANGUAGE SQL STABLE AS $$
  SELECT COALESCE(
    NULLIF(current_setting('app.current_organization_id', true), '')::UUID,
    NULLIF((current_setting('request.jwt.claims', true)::jsonb ->> 'organization_id'), '')::UUID
  );
$$;

CREATE OR REPLACE FUNCTION public.glide_current_user_id() RETURNS UUID
LANGUAGE SQL STABLE AS $$
  SELECT COALESCE(
    NULLIF(current_setting('app.current_user_id', true), '')::UUID,
    auth.uid()
  );
$$;

-- Enable Row Level Security across all tenant tables
ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_verification_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE password_reset_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE oauth_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE lead_research ENABLE ROW LEVEL SECURITY;
ALTER TABLE mailboxes ENABLE ROW LEVEL SECURITY;
ALTER TABLE campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_sequences ENABLE ROW LEVEL SECURITY;
ALTER TABLE campaign_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_variations ENABLE ROW LEVEL SECURITY;
ALTER TABLE scheduled_emails ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE suppression_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE knowledge_base ENABLE ROW LEVEL SECURITY;
ALTER TABLE knowledge_embeddings ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_agents ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_configurations ENABLE ROW LEVEL SECURITY;
ALTER TABLE prompt_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE background_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE application_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE learning_insights ENABLE ROW LEVEL SECURITY;
ALTER TABLE gemini_api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE gemini_rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE gemini_usage_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_ai_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_credit_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE credit_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_usage_ledger ENABLE ROW LEVEL SECURITY;

-- Tenant-scoped RLS Policies (idempotent drop + create)
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'leads', 'lead_research', 'mailboxes', 'campaigns', 'email_sequences',
    'campaign_leads', 'email_variations', 'scheduled_emails', 'email_events',
    'conversations', 'messages', 'suppression_records', 'knowledge_base',
    'knowledge_embeddings', 'ai_agents', 'agent_configurations', 'prompt_versions',
    'background_jobs', 'activity_logs', 'notifications', 'application_settings',
    'learning_insights', 'gemini_api_keys', 'gemini_rate_limits', 'gemini_usage_logs',
    'subscriptions', 'workspace_ai_settings', 'workspace_credit_balances',
    'credit_transactions', 'ai_usage_ledger'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS glide_tenant_isolation ON %I;', tbl);
    EXECUTE format(
      'CREATE POLICY glide_tenant_isolation ON %I FOR ALL USING (organization_id = public.glide_current_org_id()) WITH CHECK (organization_id = public.glide_current_org_id());',
      tbl
    );
  END LOOP;
END $$;

DROP POLICY IF EXISTS glide_org_isolation ON organizations;
CREATE POLICY glide_org_isolation ON organizations
  FOR ALL USING (id = public.glide_current_org_id())
  WITH CHECK (id = public.glide_current_org_id());

DROP POLICY IF EXISTS glide_users_isolation ON users;
CREATE POLICY glide_users_isolation ON users
  FOR ALL USING (organization_id = public.glide_current_org_id() OR id = public.glide_current_user_id())
  WITH CHECK (organization_id = public.glide_current_org_id());

DROP POLICY IF EXISTS glide_memberships_isolation ON workspace_memberships;
CREATE POLICY glide_memberships_isolation ON workspace_memberships
  FOR ALL USING (user_id = public.glide_current_user_id() OR workspace_id = public.glide_current_org_id())
  WITH CHECK (workspace_id = public.glide_current_org_id());

DROP POLICY IF EXISTS glide_sessions_isolation ON user_sessions;
CREATE POLICY glide_sessions_isolation ON user_sessions
  FOR ALL USING (user_id = public.glide_current_user_id())
  WITH CHECK (user_id = public.glide_current_user_id());

DROP POLICY IF EXISTS glide_email_verifications_isolation ON email_verification_tokens;
CREATE POLICY glide_email_verifications_isolation ON email_verification_tokens
  FOR ALL USING (user_id = public.glide_current_user_id())
  WITH CHECK (user_id = public.glide_current_user_id());

DROP POLICY IF EXISTS glide_password_resets_isolation ON password_reset_tokens;
CREATE POLICY glide_password_resets_isolation ON password_reset_tokens
  FOR ALL USING (user_id = public.glide_current_user_id())
  WITH CHECK (user_id = public.glide_current_user_id());

DROP POLICY IF EXISTS glide_oauth_states_isolation ON oauth_states;
CREATE POLICY glide_oauth_states_isolation ON oauth_states
  FOR ALL USING (organization_id = public.glide_current_org_id() AND user_id = public.glide_current_user_id())
  WITH CHECK (organization_id = public.glide_current_org_id() AND user_id = public.glide_current_user_id());

DROP POLICY IF EXISTS glide_support_tickets_isolation ON support_tickets;
CREATE POLICY glide_support_tickets_isolation ON support_tickets
  FOR ALL USING (organization_id = public.glide_current_org_id())
  WITH CHECK (organization_id = public.glide_current_org_id());
