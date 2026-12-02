export type PageKey =
  | 'overview'
  | 'leads'
  | 'ai_research'
  | 'campaigns'
  | 'sequences'
  | 'mailboxes'
  | 'inbox'
  | 'ai_assistant'
  | 'knowledge'
  | 'agents'
  | 'templates'
  | 'analytics'
  | 'suppression'
  | 'team'
  | 'integrations'
  | 'subscription'
  | 'settings'
  | 'support'
  | 'admin_dashboard'
  | 'admin_users'
  | 'admin_subscriptions'
  | 'admin_revenue'
  | 'admin_usage'
  | 'admin_monitoring'
  | 'admin_support'
  | 'admin_settings';

export type WorkspaceRole = 'workspace_owner' | 'workspace_member';
export type PlatformRole = 'super_admin' | 'user';
export type UserAccountStatus = 'active' | 'suspended';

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

export interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  role: WorkspaceRole;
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

export interface SafeUser {
  id: string;
  organization_id: string;
  email: string;
  full_name: string;
  role: 'owner' | 'admin' | 'member';
  workspace_role: WorkspaceRole;
  platform_role: PlatformRole;
  status: UserAccountStatus;
  email_verified: boolean;
  email_verified_at: string | null;
  organization_name: string;
  created_at: string;
}

export interface Lead {
  id: string;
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
  research_status: 'pending' | 'researching' | 'completed' | 'failed' | 'skipped';
  outreach_status: 'new' | 'queued' | 'in_sequence' | 'replied' | 'interested' | 'bounced' | 'unsubscribed' | 'suppressed' | 'completed';
  created_at: string;
  updated_at: string;
}

export type VariantCode = 'A' | 'B' | 'C';
export type AbTestingMode = 'auto_ai_decide' | 'ab_split_rotate';

export interface LeadResearch {
  id: string;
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
  updated_at: string;
}

export interface SafeMailbox {
  id: string;
  email: string;
  display_name: string;
  provider: MailboxProviderType;
  connection_type: MailboxConnectionType;
  connection_status: MailboxConnectionStatus;
  smtp_host: string;
  smtp_port: number;
  smtp_encryption: EncryptionType;
  smtp_user: string;
  imap_host: string;
  imap_port: number;
  imap_encryption: EncryptionType;
  imap_user: string;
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
  has_smtp_password: boolean;
  has_imap_password: boolean;
  has_oauth_tokens: boolean;
}

export interface Campaign {
  id: string;
  name: string;
  status: 'draft' | 'active' | 'paused' | 'completed' | 'stopped';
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
  leads_count?: number;
  sent_count?: number;
  replies_count?: number;
  positive_count?: number;
  created_at: string;
}

export interface EmailSequenceStep {
  id: string;
  campaign_id: string;
  step_number: number;
  delay_days: number;
  subject_guidance: string;
  angle_guidance: string;
}

export interface EmailVariation {
  id: string;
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
}

export interface CampaignLeadDetail {
  id: string;
  campaign_id: string;
  lead_id: string;
  current_step: number;
  status: string;
  assigned_mailbox_id: string | null;
  next_send_at: string | null;
  last_sent_at: string | null;
  lead: Lead | null;
  variations: EmailVariation[];
}

export interface ScheduledEmail {
  id: string;
  campaign_id: string;
  lead_id: string;
  mailbox_id: string | null;
  step_number: number;
  variant_code: VariantCode;
  framework_name: string;
  subject: string;
  body: string;
  scheduled_for_utc: string;
  status: 'pending' | 'processing' | 'sent' | 'failed' | 'cancelled';
  retry_count: number;
  last_error: string;
  sent_at: string | null;
}

export interface Conversation {
  id: string;
  lead_id: string | null;
  campaign_id: string | null;
  mailbox_id: string | null;
  prospect_email: string;
  prospect_name: string;
  subject: string;
  classification: string;
  classification_confidence: number;
  classification_reason: string;
  is_read: boolean;
  is_archived: boolean;
  last_message_at: string;
  campaign_name?: string;
  lead?: Lead | null;
}

export interface Message {
  id: string;
  conversation_id: string;
  direction: 'outbound' | 'inbound';
  from_email: string;
  to_email: string;
  subject: string;
  body_text: string;
  body_html: string;
  received_at: string;
}

export interface KnowledgeEntry {
  id: string;
  title: string;
  category: string;
  content: string;
  status: 'pending' | 'indexed' | 'error';
  chunk_count: number;
  updated_at: string;
}

export interface AgentWithConfig {
  id: string;
  slug: 'research' | 'copywriter' | 'quality_control' | 'reply_classifier' | 'optimizer';
  name: string;
  description: string;
  is_enabled: boolean;
  config: {
    id: string;
    agent_id: string;
    model: string;
    fallback_model: string;
    key_pool_mode: 'all_eligible' | 'specific_keys';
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
  };
  versions: Array<{
    id: string;
    version_number: number;
    model: string;
    system_instructions: string;
    temperature: number;
    change_note: string;
    created_by: string;
    created_at: string;
  }>;
}

export interface SuppressionRecord {
  id: string;
  email: string;
  scope: 'global' | 'campaign';
  campaign_id: string | null;
  reason: 'unsubscribe' | 'bounce' | 'do_not_contact' | 'manual';
  source: string;
  notes: string;
  created_at: string;
}

export interface OverviewResponse {
  kpis: {
    totalLeads: number;
    researchedLeads: number;
    totalCampaigns: number;
    activeCampaigns: number;
    emailsSent: number;
    emailsDelivered: number;
    deliveryFailures: number;
    repliesReceived?: number;
    openRate: number;
    replyRate: number;
    positiveReplyRate: number;
    bounceRate: number;
    interestedProspects: number;
    meetingsRequested: number;
    activeMailboxes: number;
    totalMailboxes: number;
    scheduledEmails: number;
  };
  aiUsageToday?: {
    requestsToday: number;
    successToday: number;
    rateLimits429Today: number;
    total7d: number;
  };
  dailyChart: Array<{ date: string; sent: number; opens: number; replies: number; bounces: number }>;
  campaignBreakdown: Array<{
    id: string;
    name: string;
    status: string;
    leadsCount: number;
    sent: number;
    opens: number;
    replies: number;
    positiveReplies: number;
    bounces: number;
    replyRate: number;
  }>;
  mailboxBreakdown: Array<{
    id: string;
    email: string;
    health_status: string;
    is_enabled: boolean;
    sent_today: number;
    daily_limit: number;
    total_sent: number;
    bounces: number;
    replies: number;
  }>;
  variantPerformance: VariantPerformance[];
  classificationBreakdown: Array<{ name: string; value: number }>;
  recentActivity: Array<{
    id: string;
    entity_type: string;
    action: string;
    summary: string;
    level: 'info' | 'warning' | 'error';
    created_at: string;
  }>;
  recentReplies?: Array<{
    id: string;
    prospect_name: string;
    prospect_email: string;
    subject: string;
    classification: string;
    last_message_at: string;
    is_read: boolean;
  }>;
  upcomingFollowups?: Array<{
    id: string;
    lead_name: string;
    lead_email: string;
    campaign_name: string;
    step_number: number;
    variant_code: VariantCode;
    subject: string;
    scheduled_for_utc: string;
  }>;
  recentJobs: Array<{
    id: string;
    job_type: string;
    status: string;
    attempts: number;
    last_error: string;
    created_at: string;
  }>;
  notifications: Array<{
    id: string;
    type: string;
    title: string;
    message: string;
    sent_to_discord: boolean;
    created_at: string;
  }>;
  systemHealth: {
    databaseDriver: 'sqlite' | 'supabase';
    wsClients: number;
    geminiConfigured: boolean;
    pendingJobs: number;
    failedJobs: number;
  };
}

export interface AdminOverviewResponse {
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
  recentJobs: Array<{
    id: string;
    organization_id: string;
    job_type: string;
    status: string;
    attempts: number;
    last_error: string;
    created_at: string;
  }>;
  recentUsageLogs: Array<{
    id: string;
    key_name: string;
    google_cloud_project: string;
    agent_slug: string;
    model: string;
    status: string;
    http_status: number | null;
    latency_ms: number;
    error_message: string;
    created_at: string;
  }>;
  recentAuditLogs: Array<{
    id: string;
    organization_id: string;
    actor_id: string | null;
    entity_type: string;
    entity_id: string;
    action: string;
    summary: string;
    level: 'info' | 'warning' | 'error';
    created_at: string;
  }>;
  database: {
    driver: 'sqlite' | 'supabase';
    supabaseConfigured: boolean;
    supabaseUrl: string;
    message: string;
  };
  encryptionConfigured: boolean;
  envGeminiConfigured: boolean;
  transactionalEmail: {
    configured: boolean;
    provider: 'smtp' | 'resend' | 'none';
    fromEmail: string;
  };
  oauthReadiness: {
    googleConfigured: boolean;
    microsoftConfigured: boolean;
  };
  timestamp: string;
}

export interface LearningInsight {
  id: string;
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

export interface SafeGeminiApiKey {
  id: string;
  organization_id: string;
  name: string;
  key_hint: string;
  google_cloud_project: string;
  is_enabled: boolean;
  status: 'untested' | 'active' | 'rate_limited' | 'error' | 'disabled';
  supported_models: string[];
  last_error: string;
  last_tested_at: string | null;
  request_count: number;
  success_count: number;
  error_count: number;
  rate_limit_count: number;
  has_key: boolean;
  project_scope: string;
  active_cooldowns: Array<{
    model: string;
    cooldown_until: string;
    last_status_code: number | null;
    last_error: string;
  }>;
  created_at: string;
  updated_at: string;
}

export interface GeminiUsageResponse {
  summary: {
    requestsToday: number;
    successToday: number;
    failedToday: number;
    rateLimits429Today: number;
    unavailable503Today: number;
    avgLatencyMsToday: number;
    total7d: number;
    activeCooldownCount: number;
  };
  byAgent: Array<{
    agent_slug: string;
    requests_today: number;
    total_7d: number;
    success_today: number;
    failed_today: number;
    rate_limits_today: number;
  }>;
  byModel: Array<{
    model: string;
    requests_today: number;
    total_7d: number;
    success_today: number;
    failed_today: number;
    rate_limits_today: number;
  }>;
  byProject: Array<{
    project: string;
    requests_today: number;
    total_7d: number;
    success_today: number;
    failed_today: number;
    rate_limits_today: number;
  }>;
  byKey: Array<{
    id: string;
    name: string;
    key_hint: string;
    google_cloud_project: string;
    status: string;
    is_enabled: boolean;
    requests_today: number;
    total_requests: number;
    success_count: number;
    error_count: number;
    rate_limit_count: number;
    active_cooldowns: Array<{
      model: string;
      cooldown_until: string;
      last_status_code: number | null;
      last_error: string;
    }>;
  }>;
  activeCooldowns: Array<{
    project_scope: string;
    model: string;
    cooldown_until: string;
    consecutive_errors: number;
    last_status_code: number | null;
    last_error: string;
  }>;
  recentLogs: Array<{
    id: string;
    key_name: string;
    google_cloud_project: string;
    agent_slug: string;
    model: string;
    operation: string;
    status: string;
    http_status: number | null;
    latency_ms: number;
    error_message: string;
    created_at: string;
  }>;
  quotaInfo: {
    telemetrySource: string;
    googleQuotaExposed: boolean;
    remainingQuotaAvailable: boolean;
    explanation: string;
  };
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

export interface CustomerAiSettingsResponse {
  settings: WorkspaceAiSettings;
  balance: WorkspaceCreditBalance;
  managedAiAvailable: boolean;
  byokKeysCount: number;
  usageToday: {
    creditsUsed: number;
    requests: number;
    tokens: number;
    estimatedCostCents: number;
  };
  usageMonth: {
    creditsUsed: number;
    requests: number;
    tokens: number;
    estimatedCostCents: number;
  };
  creditCosts: Record<AiOperationType, number>;
  allowedModels: string[];
  recentTransactions: CreditTransaction[];
  recentUsage: AiUsageLedgerRecord[];
}

export interface AdminAiOverviewResponse {
  config: PlatformAiConfig;
  summary: {
    totalRequests30d: number;
    managedRequests30d: number;
    byokRequests30d: number;
    failedRequests30d: number;
    refundedRequests30d: number;
    totalTokens30d: number;
    totalEstimatedCostCents30d: number;
    todayEstimatedCostCents: number;
    totalCreditsConsumed30d: number;
    activeAiWorkspaces: number;
  };
  byOperation: Array<{
    operation: string;
    requests: number;
    credits: number;
    tokens: number;
    cost_cents: number;
    failed: number;
  }>;
  byWorkspace: Array<{
    organization_id: string;
    organization_name: string;
    ai_mode: AiUsageMode;
    preferred_model: string;
    ai_restricted: boolean;
    monthly_credit_limit: number;
    daily_credit_limit: number;
    allocated_credits: number;
    bonus_credits: number;
    used_credits: number;
    remaining_credits: number;
    requests_30d: number;
    tokens_30d: number;
    cost_cents_30d: number;
  }>;
  recentLedger: AiUsageLedgerRecord[];
}

export interface CrawlerDiagnosticsResponse {
  providerMode: string;
  activeChain: string[];
  maxPagesDefault: number;
  timeoutMsDefault: number;
  providers: {
    crawl4ai: { configured: boolean; mode: string };
    jina: { configured: boolean; hasApiKey: boolean; callsInLastMinute: number; maxCallsPerMinute: number };
    native: { configured: boolean; engine: string };
    firecrawl: { configured: boolean; fallbackEnabled: boolean };
  };
}

