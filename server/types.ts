export type UserRole = 'owner' | 'admin' | 'member';
export type WorkspaceRole = 'workspace_owner' | 'workspace_member';
export type PlatformRole = 'super_admin' | 'user';
export type UserAccountStatus = 'active' | 'suspended';

export type ResearchStatus = 'pending' | 'researching' | 'completed' | 'failed' | 'skipped';
export type OutreachStatus =
  | 'new'
  | 'queued'
  | 'in_sequence'
  | 'replied'
  | 'interested'
  | 'bounced'
  | 'unsubscribed'
  | 'suppressed'
  | 'completed';

export type CampaignStatus = 'draft' | 'active' | 'paused' | 'completed' | 'stopped';
export type CampaignLeadStatus =
  | 'queued'
  | 'copy_generating'
  | 'scheduled'
  | 'in_sequence'
  | 'replied'
  | 'completed'
  | 'bounced'
  | 'unsubscribed'
  | 'suppressed'
  | 'paused';

export type AgentSlug =
  | 'research'
  | 'copywriter'
  | 'quality_control'
  | 'reply_classifier'
  | 'optimizer';

export type UsageAgentSlug = AgentSlug | 'knowledge_embedding' | 'system_test';

export type GeminiKeyStatus = 'untested' | 'active' | 'rate_limited' | 'error' | 'disabled';
export type AgentKeyPoolMode = 'all_eligible' | 'specific_keys';

export type MailboxProviderType =
  | 'google_oauth'
  | 'microsoft_oauth'
  | 'gmail_app'
  | 'spacemail'
  | 'zoho'
  | 'fastmail'
  | 'titan'
  | 'yahoo'
  | 'icloud'
  | 'custom_smtp';

export type MailboxConnectionType = 'oauth2' | 'smtp_imap';
export type MailboxConnectionStatus = 'connected' | 'disconnected' | 'error' | 'token_expired';
export type EncryptionType = 'ssl' | 'starttls' | 'none';

export type ReplyClassification =
  | 'Interested'
  | 'Positive'
  | 'Meeting request'
  | 'Question'
  | 'Not interested'
  | 'Objection'
  | 'Out of office'
  | 'Unsubscribe'
  | 'Bounce'
  | 'Other';

export type VariantCode = 'A' | 'B' | 'C';
export type AbTestingMode = 'auto_ai_decide' | 'ab_split_rotate';

export interface Organization {
  id: string;
  name: string;
  slug: string;
  created_at: string;
}

export interface WorkspaceMembership {
  id: string;
  workspace_id: string;
  user_id: string;
  role: WorkspaceRole;
  created_at: string;
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  role: WorkspaceRole;
}

export interface User {
  id: string;
  organization_id: string;
  email: string;
  full_name: string;
  role: UserRole;
  workspace_role: WorkspaceRole;
  platform_role: PlatformRole;
  status: UserAccountStatus;
  email_verified: boolean;
  email_verified_at: string | null;
  password_hash: string;
  is_active: boolean;
  last_login_at: string | null;
  created_at: string;
}

export interface SafeUser {
  id: string;
  organization_id: string;
  email: string;
  full_name: string;
  role: UserRole;
  workspace_role: WorkspaceRole;
  platform_role: PlatformRole;
  status: UserAccountStatus;
  email_verified: boolean;
  email_verified_at: string | null;
  organization_name: string;
  created_at: string;
}

export interface SubscriptionRecord {
  id: string;
  organization_id: string;
  plan_tier: 'starter' | 'growth' | 'agency' | 'byok_preview';
  status: 'active' | 'trialing' | 'past_due' | 'suspended' | 'cancelled';
  monthly_price_cents: number;
  lead_limit: number;
  mailbox_limit: number;
  daily_email_limit: number;
  updated_at: string;
  created_at: string;
}

export interface SupportTicket {
  id: string;
  organization_id: string | null;
  user_id: string | null;
  ticket_code: string;
  name: string;
  email: string;
  company: string;
  subject: string;
  message: string;
  status: 'open' | 'in_progress' | 'resolved';
  admin_note: string;
  created_at: string;
  updated_at: string;
}

export interface Lead {
  id: string;
  organization_id: string;
  first_name: string;
  last_name: string;
  email: string;
  company_name: string;
  website: string;
  industry: string;
  location: string;
  country: string;
  timezone: string;
  phone: string;
  custom_notes: string;
  research_status: ResearchStatus;
  outreach_status: OutreachStatus;
  created_at: string;
  updated_at: string;
}

export interface LeadResearch {
  id: string;
  organization_id: string;
  lead_id: string;
  company_overview: string;
  main_services: string[];
  target_audience: string;
  business_positioning: string;
  website_observations: string[];
  operational_challenges: string[];
  bottleneck_hypotheses: string[];
  opportunities: string[];
  personalization_angles: string[];
  recommended_framework: VariantCode;
  recommended_reason: string;
  verified_facts: string[];
  unknown_fields: string[];
  confidence_score: number;
  source_urls: string[];
  raw_markdown: string;
  crawl_provider?: string;
  content_hash?: string;
  created_at: string;
  updated_at: string;
}

export interface Mailbox {
  id: string;
  organization_id: string;
  email: string;
  display_name: string;
  provider: MailboxProviderType;
  connection_type: MailboxConnectionType;
  connection_status: MailboxConnectionStatus;
  smtp_host: string;
  smtp_port: number;
  smtp_encryption: EncryptionType;
  smtp_user: string;
  smtp_pass_enc: string;
  imap_host: string;
  imap_port: number;
  imap_encryption: EncryptionType;
  imap_user: string;
  imap_pass_enc: string;
  encrypted_access_token: string;
  encrypted_refresh_token: string;
  token_expires_at: string | null;
  oauth_scopes: string[];
  daily_limit: number;
  sent_today: number;
  total_sent: number;
  replies_received: number;
  last_reset_date: string;
  last_sync_at: string | null;
  is_enabled: boolean;
  health_status: 'healthy' | 'unverified' | 'error' | 'disabled';
  last_checked_at: string | null;
  last_error: string;
  created_at: string;
  updated_at: string;
}

export type SafeMailbox = Omit<
  Mailbox,
  'smtp_pass_enc' | 'imap_pass_enc' | 'encrypted_access_token' | 'encrypted_refresh_token'
> & {
  has_smtp_password: boolean;
  has_imap_password: boolean;
  has_oauth_tokens: boolean;
};

export interface Campaign {
  id: string;
  organization_id: string;
  name: string;
  status: CampaignStatus;
  target_audience: string;
  selected_services: string[];
  daily_limit: number;
  sending_days: string[];
  start_time: string;
  end_time: string;
  timezone: string;
  mailbox_ids: string[];
  track_opens: boolean;
  auto_reply_policy: 'manual_approval' | 'notify_only';
  ab_testing_mode: AbTestingMode;
  created_at: string;
  updated_at: string;
}

export interface EmailSequenceStep {
  id: string;
  organization_id: string;
  campaign_id: string;
  step_number: number;
  delay_days: number;
  subject_guidance: string;
  angle_guidance: string;
}

export interface CampaignLead {
  id: string;
  organization_id: string;
  campaign_id: string;
  lead_id: string;
  current_step: number;
  status: CampaignLeadStatus;
  assigned_mailbox_id: string | null;
  next_send_at: string | null;
  last_sent_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface EmailVariation {
  id: string;
  organization_id: string;
  campaign_lead_id: string;
  step_number: number;
  variation_index: number;
  variant_code: VariantCode;
  angle_name: string;
  subject: string;
  body: string;
  score: number;
  evaluation_notes: string;
  is_selected: boolean;
  created_at: string;
}

export interface ScheduledEmail {
  id: string;
  organization_id: string;
  campaign_id: string;
  campaign_lead_id: string;
  lead_id: string;
  mailbox_id: string | null;
  step_number: number;
  variant_code: VariantCode;
  framework_name: string;
  subject: string;
  body: string;
  scheduled_for_utc: string;
  status: 'pending' | 'processing' | 'sent' | 'failed' | 'cancelled';
  idempotency_key: string;
  unsubscribe_token: string;
  retry_count: number;
  next_retry_at: string | null;
  last_error: string;
  message_id: string;
  sent_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface EmailEvent {
  id: string;
  organization_id: string;
  scheduled_email_id: string | null;
  campaign_id: string | null;
  lead_id: string | null;
  mailbox_id: string | null;
  event_type: 'sent' | 'delivered' | 'opened' | 'clicked' | 'replied' | 'bounced' | 'unsubscribed' | 'failed';
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface Conversation {
  id: string;
  organization_id: string;
  lead_id: string | null;
  campaign_id: string | null;
  mailbox_id: string | null;
  prospect_email: string;
  prospect_name: string;
  subject: string;
  classification: ReplyClassification;
  classification_confidence: number;
  classification_reason: string;
  is_read: boolean;
  is_archived: boolean;
  last_message_at: string;
  created_at: string;
}

export interface Message {
  id: string;
  organization_id: string;
  conversation_id: string;
  direction: 'outbound' | 'inbound';
  from_email: string;
  to_email: string;
  subject: string;
  body_text: string;
  body_html: string;
  message_id: string;
  in_reply_to: string;
  received_at: string;
}

export interface SuppressionRecord {
  id: string;
  organization_id: string;
  email: string;
  scope: 'global' | 'campaign';
  campaign_id: string | null;
  reason: 'unsubscribe' | 'bounce' | 'do_not_contact' | 'manual';
  source: string;
  notes: string;
  created_at: string;
}

export interface KnowledgeEntry {
  id: string;
  organization_id: string;
  title: string;
  category: string;
  content: string;
  status: 'pending' | 'indexed' | 'error';
  chunk_count: number;
  created_at: string;
  updated_at: string;
}

export interface KnowledgeEmbedding {
  id: string;
  organization_id: string;
  knowledge_id: string;
  chunk_index: number;
  chunk_text: string;
  embedding: number[];
  created_at: string;
}

export interface AIAgent {
  id: string;
  organization_id: string;
  slug: AgentSlug;
  name: string;
  description: string;
  is_enabled: boolean;
  created_at: string;
}

export interface AgentConfiguration {
  id: string;
  organization_id: string;
  agent_id: string;
  model: string;
  fallback_model: string;
  key_pool_mode: AgentKeyPoolMode;
  assigned_key_ids: string[];
  max_retries: number;
  retry_backoff_ms: number;
  last_model_check_status: string;
  last_model_checked_at: string | null;
  system_instructions: string;
  temperature: number;
  thinking_level: 'LOW' | 'MEDIUM' | 'HIGH';
  active_version: number;
  updated_at: string;
}

export interface PromptVersion {
  id: string;
  organization_id: string;
  agent_id: string;
  version_number: number;
  model: string;
  system_instructions: string;
  temperature: number;
  change_note: string;
  created_by: string;
  created_at: string;
}

export interface GeminiApiKey {
  id: string;
  organization_id: string;
  name: string;
  key_enc: string;
  key_fingerprint: string;
  key_hint: string;
  google_cloud_project: string;
  is_enabled: boolean;
  status: GeminiKeyStatus;
  supported_models: string[];
  last_error: string;
  last_tested_at: string | null;
  request_count: number;
  success_count: number;
  error_count: number;
  rate_limit_count: number;
  created_at: string;
  updated_at: string;
}

export type SafeGeminiApiKey = Omit<GeminiApiKey, 'key_enc' | 'key_fingerprint'> & {
  has_key: boolean;
  project_scope: string;
  active_cooldowns: Array<{
    model: string;
    cooldown_until: string;
    last_status_code: number | null;
    last_error: string;
  }>;
};

export interface GeminiRateLimit {
  id: string;
  organization_id: string;
  project_scope: string;
  model: string;
  cooldown_until: string | null;
  consecutive_errors: number;
  last_status_code: number | null;
  last_error: string;
  updated_at: string;
}

export interface GeminiUsageLog {
  id: string;
  organization_id: string;
  key_id: string | null;
  key_name: string;
  google_cloud_project: string;
  agent_slug: UsageAgentSlug;
  model: string;
  operation: string;
  status: 'success' | 'rate_limited' | 'unavailable' | 'error';
  http_status: number | null;
  latency_ms: number;
  error_message: string;
  created_at: string;
}

export interface BackgroundJob {
  id: string;
  organization_id: string;
  job_type: 'research_lead' | 'generate_sequence' | 'send_email' | 'poll_imap';
  payload: Record<string, unknown>;
  status: 'pending' | 'running' | 'completed' | 'failed';
  attempts: number;
  max_attempts: number;
  run_at: string;
  locked_at: string | null;
  last_error: string;
  created_at: string;
  updated_at: string;
}

export interface ActivityLog {
  id: string;
  organization_id: string;
  actor_id: string | null;
  entity_type: string;
  entity_id: string;
  action: string;
  summary: string;
  level: 'info' | 'warning' | 'error';
  created_at: string;
}

export interface NotificationRecord {
  id: string;
  organization_id: string;
  type: string;
  title: string;
  message: string;
  is_read: boolean;
  sent_to_discord: boolean;
  created_at: string;
}

export interface ApplicationSettings {
  id: string;
  organization_id: string;
  firecrawl_key_enc: string;
  discord_webhook_enc: string;
  default_timezone: string;
  default_daily_limit: number;
  sending_window_start: string;
  sending_window_end: string;
  updated_at: string;
}

export interface LearningInsight {
  id: string;
  organization_id: string;
  insight_type: 'winning_pattern' | 'mistake_to_avoid' | 'subject_rule' | 'cta_rule';
  framework_code: 'A' | 'B' | 'C' | 'ALL';
  title: string;
  rule_text: string;
  evidence_summary: string;
  confidence: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface VariantPerformance {
  variant_code: VariantCode;
  framework_name: string;
  sent: number;
  opens: number;
  replies: number;
  positive_replies: number;
  bounces: number;
  reply_rate: number;
  positive_rate: number;
}

export type AiUsageMode = 'byok' | 'managed';

export type AiOperationType =
  | 'quick_email'
  | 'three_variations'
  | 'followup_sequence'
  | 'deep_research'
  | 'reply_analysis'
  | 'knowledge_embedding'
  | 'optimizer'
  | 'assistant';

export interface PlatformAiConfig {
  id: string;
  managed_ai_enabled: boolean;
  default_model: string;
  default_monthly_credits: number;
  default_daily_credit_limit: number;
  global_daily_usd_cap_cents: number;
  global_monthly_usd_cap_cents: number;
  max_output_tokens: number;
  max_input_chars: number;
  request_timeout_ms: number;
  max_retries: number;
  credit_costs: Record<AiOperationType, number>;
  updated_at: string;
}

export interface WorkspaceAiSettings {
  id: string;
  organization_id: string;
  ai_mode: AiUsageMode;
  preferred_model: string;
  monthly_credit_limit: number;
  daily_credit_limit: number;
  monthly_usd_cap_cents: number;
  daily_usd_cap_cents: number;
  ai_restricted: boolean;
  restriction_reason: string;
  updated_at: string;
}

export interface WorkspaceCreditBalance {
  id: string;
  organization_id: string;
  period_month: string;
  allocated_credits: number;
  bonus_credits: number;
  used_credits: number;
  refunded_credits: number;
  remaining_credits: number;
  updated_at: string;
}

export interface CreditTransaction {
  id: string;
  organization_id: string;
  user_id: string | null;
  period_month: string;
  tx_type: 'allocation' | 'deduction' | 'refund' | 'adjustment';
  credits_delta: number;
  balance_after: number;
  operation: string;
  reference_id: string;
  reason: string;
  created_at: string;
}

export interface AiUsageLedgerRecord {
  id: string;
  organization_id: string;
  user_id: string | null;
  ai_provider: 'gemini_byok' | 'gemini_managed';
  ai_mode: AiUsageMode;
  agent_slug: string;
  model: string;
  operation: string;
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
  credits_consumed: number;
  estimated_cost_cents: number;
  status: 'success' | 'failed' | 'refunded';
  error_message: string;
  created_at: string;
}

