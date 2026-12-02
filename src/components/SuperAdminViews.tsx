import React, { useEffect, useState } from 'react';
import {
  Activity,
  Building2,
  Cpu,
  CreditCard,
  Database,
  DollarSign,
  LifeBuoy,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  Users,
  Zap,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type {
  AdminAiOverviewResponse,
  AdminOverviewResponse,
  AiOperationType,
  AiUsageMode,
  PageKey,
  PlatformAiConfig,
  SubscriptionRecord,
  SupportTicket,
} from '../types.ts';
import { PageHeader, StatCard, ui } from './ui/Primitives.tsx';

type AdminAiOverviewPayload = AdminAiOverviewResponse & {
  managedPoolKeyConfigured?: boolean;
};

const ALLOWED_AI_MODELS = [
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
  'gemini-4-neon',
  'gemini-4-carbon',
  'gemini-4-argon',
];

const OPERATION_LABELS: Array<{ key: AiOperationType; label: string }> = [
  { key: 'quick_email', label: 'Quick Draft' },
  { key: 'three_variations', label: '3 Variations + QC' },
  { key: 'followup_sequence', label: 'Follow-up Sequence' },
  { key: 'deep_research', label: 'Deep Lead Research' },
  { key: 'reply_analysis', label: 'Reply Classification' },
  { key: 'knowledge_embedding', label: 'KB Embedding' },
  { key: 'optimizer', label: 'A/B Optimizer' },
  { key: 'assistant', label: 'AI Assistant' },
];

export function SuperAdminView({
  activePage,
  currentUserId,
}: {
  activePage: PageKey;
  currentUserId?: string;
}) {
  const [data, setData] = useState<AdminOverviewResponse | null>(null);
  const [aiOverview, setAiOverview] = useState<AdminAiOverviewPayload | null>(null);
  const [aiConfigDraft, setAiConfigDraft] = useState<PlatformAiConfig | null>(null);
  const [savingAiConfig, setSavingAiConfig] = useState(false);
  const [workspaceEdits, setWorkspaceEdits] = useState<
    Record<string, { monthly_credit_limit: number; daily_credit_limit: number; bonus_delta: number }>
  >({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, aiRes] = await Promise.all([
        apiFetch<AdminOverviewResponse>('/api/admin/overview'),
        apiFetch<AdminAiOverviewPayload>('/api/admin/ai-overview').catch(() => null),
      ]);
      setData(res);
      if (aiRes) {
        setAiOverview(aiRes);
        setAiConfigDraft(aiRes.config);
        const editMap: Record<string, { monthly_credit_limit: number; daily_credit_limit: number; bonus_delta: number }> = {};
        for (const ws of aiRes.byWorkspace || []) {
          editMap[ws.organization_id] = {
            monthly_credit_limit: ws.monthly_credit_limit,
            daily_credit_limit: ws.daily_credit_limit,
            bonus_delta: 50,
          };
        }
        setWorkspaceEdits(editMap);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load platform admin metrics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [activePage]);

  const handleSaveAiConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiConfigDraft) return;
    setSavingAiConfig(true);
    setBanner(null);
    try {
      await apiFetch('/api/admin/ai-config', {
        method: 'PUT',
        body: JSON.stringify({
          managed_ai_enabled: aiConfigDraft.managed_ai_enabled,
          default_model: aiConfigDraft.default_model,
          default_monthly_credits: aiConfigDraft.default_monthly_credits,
          default_daily_credit_limit: aiConfigDraft.default_daily_credit_limit,
          global_daily_usd_cap_cents: aiConfigDraft.global_daily_usd_cap_cents,
          global_monthly_usd_cap_cents: aiConfigDraft.global_monthly_usd_cap_cents,
          max_output_tokens: aiConfigDraft.max_output_tokens,
          max_input_chars: aiConfigDraft.max_input_chars,
          request_timeout_ms: aiConfigDraft.request_timeout_ms,
          max_retries: aiConfigDraft.max_retries,
          credit_costs: aiConfigDraft.credit_costs,
        }),
      });
      await load();
      setBanner({ type: 'ok', text: 'Global Managed AI guardrails & credit pricing updated.' });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to save AI config.' });
    } finally {
      setSavingAiConfig(false);
    }
  };

  const handleUpdateWorkspaceAiLimits = async (
    workspaceId: string,
    patch: {
      ai_mode?: AiUsageMode;
      preferred_model?: string;
      monthly_credit_limit?: number;
      daily_credit_limit?: number;
      ai_restricted?: boolean;
      restriction_reason?: string;
      bonus_credits?: number;
      reason?: string;
    }
  ) => {
    setBusyId(`ai_${workspaceId}`);
    setBanner(null);
    try {
      await apiFetch(`/api/admin/workspaces/${workspaceId}/ai-limits`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      await load();
      setBanner({ type: 'ok', text: patch.reason || 'Workspace AI limits updated.' });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to update workspace AI limits.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleUserStatus = async (userId: string, currentStatus: 'active' | 'suspended') => {
    setBusyId(userId);
    setBanner(null);
    try {
      const nextStatus = currentStatus === 'suspended' ? 'active' : 'suspended';
      await apiFetch(`/api/admin/users/${userId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      await load();
      setBanner({ type: 'ok', text: `User status updated to ${nextStatus}.` });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to update user status.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleUpdateSubscription = async (
    workspaceId: string,
    patch: {
      plan_tier?: SubscriptionRecord['plan_tier'];
      status?: SubscriptionRecord['status'];
      monthly_price_cents?: number;
    }
  ) => {
    setBusyId(workspaceId);
    setBanner(null);
    try {
      await apiFetch(`/api/admin/workspaces/${workspaceId}/subscription`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      await load();
      setBanner({ type: 'ok', text: 'Workspace subscription updated.' });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to update subscription.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleUpdateSupportTicket = async (
    ticketId: string,
    status: SupportTicket['status']
  ) => {
    setBusyId(ticketId);
    setBanner(null);
    try {
      await apiFetch(`/api/admin/support/${ticketId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await load();
      setBanner({ type: 'ok', text: `Support ticket updated to ${status}.` });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to update support ticket.' });
    } finally {
      setBusyId(null);
    }
  };

  if (error) {
    return (
      <div className={`${ui.card} p-8 text-center space-y-2`}>
        <ShieldCheck className="w-6 h-6 text-[#FEA00A] mx-auto" />
        <p className="text-sm font-semibold text-[#0F172A] dark:text-white">Super Admin Access Restricted</p>
        <p className="text-xs text-[#575353] dark:text-slate-400">{error}</p>
      </div>
    );
  }

  if (loading && !data) {
    return <div className={`h-64 ${ui.card} animate-pulse`} />;
  }

  const s = data?.summary;
  const mrrDollars = ((s?.monthlyRecurringRevenueCents ?? 0) / 100).toFixed(2);

  return (
    <div className="space-y-6">
      <PageHeader
        title={
          activePage === 'admin_users'
            ? 'Platform Users & Workspaces'
            : activePage === 'admin_subscriptions'
            ? 'Platform Subscriptions'
            : activePage === 'admin_revenue'
            ? 'Revenue Overview'
            : activePage === 'admin_usage'
            ? 'Platform AI & Email Usage Analytics'
            : activePage === 'admin_monitoring'
            ? 'System Monitoring & Worker Queue'
            : activePage === 'admin_support'
            ? 'Platform Support Operations'
            : activePage === 'admin_settings'
            ? 'Platform Settings & Audit Log'
            : 'Super Admin Control Plane'
        }
        description="Live cross-workspace governance and database telemetry across the GLIDE platform."
        actions={
          <button type="button" onClick={load} className={ui.btnPrimary}>
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh Telemetry</span>
          </button>
        }
      />

      {banner && (
        <div
          className={`text-xs px-4 py-2.5 rounded-lg border ${
            banner.type === 'ok'
              ? 'bg-[#E0F7EB] border-[#0F766E]/25 text-[#0F766E] dark:bg-emerald-950/30 dark:border-emerald-500/30 dark:text-emerald-300'
              : 'bg-rose-50 border-rose-200 text-rose-700 dark:bg-rose-950/30 dark:border-rose-500/30 dark:text-rose-300'
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* Global Real Telemetry Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Workspaces"
          value={s?.totalOrganizations ?? 0}
          highlightTag={`${s?.activeCampaigns ?? 0} active campaigns`}
          sub={`MRR $${mrrDollars}`}
          icon={Building2}
          accentTone="blue"
        />
        <StatCard
          label="Platform Users"
          value={s?.totalUsers ?? 0}
          highlightTag={`${s?.activeUsers ?? 0} active`}
          sub={`${s?.verifiedUsers ?? 0} verified · ${s?.suspendedUsers ?? 0} suspended`}
          icon={Users}
          accentTone="cyan"
        />
        <StatCard
          label="Emails Sent (All Orgs)"
          value={s?.emailsSentTotal ?? 0}
          highlightTag={`${s?.totalMailboxes ?? 0} mailboxes`}
          sub={`${s?.totalLeads ?? 0} total leads`}
          icon={Activity}
          accentTone="indigo"
        />
        <StatCard
          label="Gemini & Support Queue"
          value={s?.geminiRequests7d ?? 0}
          sub={`${s?.geminiErrors7d ?? 0} errors · ${s?.openSupportTickets ?? 0} open tickets`}
          icon={Server}
          accentTone="amber"
        />
      </div>

      {(activePage === 'admin_dashboard' || activePage === 'admin_users') && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className={`${ui.card} p-5`}>
            <h2 className="text-sm font-semibold text-[#0F172A] dark:text-white mb-4">
              Registered Workspaces ({data?.organizations.length ?? 0})
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className={ui.tableHeader}>
                    <th className="py-2 font-medium">Workspace</th>
                    <th className="py-2 font-medium">Plan</th>
                    <th className="py-2 font-medium text-right">Users</th>
                    <th className="py-2 font-medium text-right">Leads</th>
                    <th className="py-2 font-medium text-right">Sent</th>
                  </tr>
                </thead>
                <tbody className={ui.tableDivider}>
                  {(data?.organizations || []).map((o) => (
                    <tr key={o.id} className={ui.rowHover}>
                      <td className="py-2.5">
                        <div className="font-semibold text-[#0F172A] dark:text-white">{o.name}</div>
                        <div className="text-[11px] font-mono text-[#575353] dark:text-slate-400">{o.slug}</div>
                      </td>
                      <td className="py-2.5 font-mono text-[11px] text-[#2671F9]">
                        {o.plan_tier} ({o.subscription_status})
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums">{o.users_count}</td>
                      <td className="py-2.5 text-right font-mono tabular-nums">{o.leads_count}</td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-[#2671F9]">{o.emails_sent}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className={`${ui.card} p-5`}>
            <h2 className="text-sm font-semibold text-[#0F172A] dark:text-white mb-4">
              Platform Users ({data?.users.length ?? 0})
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className={ui.tableHeader}>
                    <th className="py-2 font-medium">User</th>
                    <th className="py-2 font-medium">Roles</th>
                    <th className="py-2 font-medium">Status</th>
                    <th className="py-2 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className={ui.tableDivider}>
                  {(data?.users || []).map((u) => {
                    const isSelf = currentUserId === u.id;
                    return (
                      <tr key={u.id} className={ui.rowHover}>
                        <td className="py-2.5">
                          <div className="font-medium text-[#0F172A] dark:text-white">{u.full_name}</div>
                          <div className="font-mono text-[11px] text-[#575353] dark:text-slate-400">
                            {u.email} · {u.organization_name}
                          </div>
                        </td>
                        <td className="py-2.5 font-mono text-[11px]">
                          <div className="text-[#2671F9]">{u.platform_role}</div>
                          <div className="text-[#575353] dark:text-slate-400">{u.workspace_role}</div>
                        </td>
                        <td className="py-2.5 text-[11px]">
                          <div
                            className={`font-semibold capitalize ${
                              u.status === 'suspended' ? 'text-rose-600 dark:text-rose-400' : 'text-[#0F766E] dark:text-emerald-400'
                            }`}
                          >
                            {u.status}
                          </div>
                          <div className="text-[#575353] dark:text-slate-400">
                            {u.email_verified ? 'Verified' : 'Unverified'}
                          </div>
                        </td>
                        <td className="py-2.5 text-right">
                          <button
                            type="button"
                            disabled={isSelf || busyId === u.id}
                            onClick={() => handleToggleUserStatus(u.id, u.status)}
                            className={`text-xs font-medium disabled:opacity-40 ${
                              u.status === 'suspended'
                                ? 'text-[#0F766E] dark:text-emerald-400 hover:underline'
                                : 'text-rose-600 dark:text-rose-400 hover:underline'
                            }`}
                          >
                            {isSelf ? 'Self' : u.status === 'suspended' ? 'Reactivate' : 'Suspend'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {(activePage === 'admin_subscriptions' || activePage === 'admin_revenue') && (
        <div className={`${ui.card} p-6 space-y-4 text-xs`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 text-sm font-semibold text-[#0F172A] dark:text-white">
              {activePage === 'admin_revenue' ? (
                <DollarSign className="w-4 h-4 text-[#2671F9]" />
              ) : (
                <CreditCard className="w-4 h-4 text-[#2671F9]" />
              )}
              <span>
                {activePage === 'admin_revenue'
                  ? `Commercial MRR Overview ($${mrrDollars}/mo)`
                  : 'Workspace Subscription Management'}
              </span>
            </div>
            <span className="font-mono text-[#575353] dark:text-slate-400">
              {data?.organizations.length ?? 0} workspace(s)
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className={ui.tableHeader}>
                  <th className="py-2 font-medium">Workspace</th>
                  <th className="py-2 font-medium">Plan Tier</th>
                  <th className="py-2 font-medium">Status</th>
                  <th className="py-2 font-medium text-right">Monthly Price</th>
                </tr>
              </thead>
              <tbody className={ui.tableDivider}>
                {(data?.organizations || []).map((org) => {
                  const sub = data?.subscriptions.find((item) => item.organization_id === org.id);
                  const currentTier = (sub?.plan_tier || org.plan_tier || 'byok_preview') as SubscriptionRecord['plan_tier'];
                  const currentStatus = (sub?.status || org.subscription_status || 'active') as SubscriptionRecord['status'];
                  const priceCents = sub?.monthly_price_cents ?? org.monthly_price_cents ?? 0;

                  return (
                    <tr key={org.id} className={ui.rowHover}>
                      <td className="py-2.5">
                        <div className="font-semibold text-[#0F172A] dark:text-white">{org.name}</div>
                        <div className="font-mono text-[11px] text-[#575353] dark:text-slate-400">{org.slug}</div>
                      </td>
                      <td className="py-2.5">
                        <select
                          disabled={busyId === org.id}
                          value={currentTier}
                          onChange={(e) => {
                            const tier = e.target.value as SubscriptionRecord['plan_tier'];
                            const defaultPrice =
                              tier === 'starter' ? 4900 : tier === 'growth' ? 9900 : tier === 'agency' ? 24900 : 0;
                            void handleUpdateSubscription(org.id, { plan_tier: tier, monthly_price_cents: defaultPrice });
                          }}
                          className={ui.input}
                        >
                          <option value="byok_preview">byok_preview</option>
                          <option value="starter">starter ($49)</option>
                          <option value="growth">growth ($99)</option>
                          <option value="agency">agency ($249)</option>
                        </select>
                      </td>
                      <td className="py-2.5">
                        <select
                          disabled={busyId === org.id}
                          value={currentStatus}
                          onChange={(e) =>
                            void handleUpdateSubscription(org.id, {
                              status: e.target.value as SubscriptionRecord['status'],
                            })
                          }
                          className={ui.input}
                        >
                          <option value="active">active</option>
                          <option value="trialing">trialing</option>
                          <option value="past_due">past_due</option>
                          <option value="suspended">suspended</option>
                          <option value="cancelled">cancelled</option>
                        </select>
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-[#0F172A] dark:text-white">
                        ${(priceCents / 100).toFixed(2)}/mo
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {(activePage === 'admin_usage' || activePage === 'admin_monitoring' || activePage === 'admin_dashboard') && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className={`${ui.card} p-5`}>
            <h2 className="text-sm font-semibold text-[#0F172A] dark:text-white mb-4">
              Recent Background Worker Jobs
            </h2>
            {!data?.recentJobs.length ? (
              <p className="py-8 text-center text-xs text-[#575353] dark:text-slate-400">No background jobs queued yet.</p>
            ) : (
              <div className={`${ui.tableDivider} max-h-72 overflow-y-auto text-xs`}>
                {data.recentJobs.map((j) => (
                  <div key={j.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div>
                      <div className="font-mono font-medium text-[#0F172A] dark:text-slate-200">{j.job_type}</div>
                      {j.last_error && <div className="text-rose-600 dark:text-rose-400 text-[11px]">{j.last_error}</div>}
                    </div>
                    <span
                      className={`capitalize font-medium ${
                        j.status === 'completed'
                          ? 'text-[#0F766E] dark:text-emerald-400'
                          : j.status === 'failed'
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-[#2671F9]'
                      }`}
                    >
                      {j.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className={`${ui.card} p-5`}>
            <h2 className="text-sm font-semibold text-[#0F172A] dark:text-white mb-4">
              Recent Gemini API Calls (All Orgs)
            </h2>
            {!data?.recentUsageLogs.length ? (
              <p className="py-8 text-center text-xs text-[#575353] dark:text-slate-400">No Gemini usage recorded in the last 7 days.</p>
            ) : (
              <div className={`${ui.tableDivider} max-h-72 overflow-y-auto text-xs`}>
                {data.recentUsageLogs.map((l) => (
                  <div key={l.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-mono text-[#0F172A] dark:text-slate-200 truncate">
                        {l.agent_slug} · {l.model}
                      </div>
                      <div className="text-[11px] text-[#575353] dark:text-slate-400 truncate">
                        Key: {l.key_name} ({l.latency_ms}ms)
                      </div>
                    </div>
                    <span
                      className={`font-mono text-[11px] shrink-0 ${
                        l.status === 'success' ? 'text-[#0F766E] dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {l.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {(activePage === 'admin_usage' ||
        activePage === 'admin_settings' ||
        activePage === 'admin_subscriptions' ||
        activePage === 'admin_dashboard') &&
        aiOverview && (
          <div className="space-y-6">
            {/* AI Control Center Telemetry Strip */}
            <div className={`${ui.card} p-6 space-y-4 text-xs`}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A] dark:text-white">
                  <Cpu className="w-4 h-4 text-[#2671F9]" />
                  <span>Hybrid AI Control Center (30-Day Ledger)</span>
                </div>
                <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                  <span
                    className={`px-2.5 py-1 rounded border ${
                      aiOverview.managedPoolKeyConfigured
                        ? 'bg-[#E0F7EB] border-[#0F766E]/25 text-[#0F766E] dark:bg-emerald-950/30 dark:border-emerald-500/30 dark:text-emerald-300'
                        : 'bg-[#FEA00A]/15 border-[#FEA00A]/30 text-[#B45309] dark:text-amber-300'
                    }`}
                  >
                    Platform Key Pool: {aiOverview.managedPoolKeyConfigured ? 'GEMINI_API_KEY Ready' : 'Not Set'}
                  </span>
                  <span className="px-2.5 py-1 rounded border border-[#E5E8EA] dark:border-slate-800 text-[#575353] dark:text-slate-300">
                    Managed AI: {aiOverview.config.managed_ai_enabled ? 'Enabled' : 'Paused'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className={`${ui.subtleCard} p-3.5`}>
                  <div className="text-[#575353] dark:text-slate-400">30d Requests</div>
                  <div className="text-base font-semibold font-mono tabular-nums text-[#0F172A] dark:text-white mt-0.5">
                    {aiOverview.summary.totalRequests30d}
                  </div>
                  <div className="text-[11px] font-mono text-[#575353] dark:text-slate-400 mt-0.5">
                    {aiOverview.summary.managedRequests30d} Managed · {aiOverview.summary.byokRequests30d} BYOK
                  </div>
                </div>
                <div className={`${ui.subtleCard} p-3.5`}>
                  <div className="text-[#575353] dark:text-slate-400">30d Tokens Consumed</div>
                  <div className="text-base font-semibold font-mono tabular-nums text-[#0F172A] dark:text-white mt-0.5">
                    {aiOverview.summary.totalTokens30d.toLocaleString()}
                  </div>
                  <div className="text-[11px] font-mono text-[#575353] dark:text-slate-400 mt-0.5">
                    {aiOverview.summary.activeAiWorkspaces} active AI workspace(s)
                  </div>
                </div>
                <div className={`${ui.subtleCard} p-3.5`}>
                  <div className="text-[#575353] dark:text-slate-400">Estimated Platform Cost</div>
                  <div className="text-base font-semibold font-mono tabular-nums text-[#2671F9] mt-0.5">
                    ${(aiOverview.summary.totalEstimatedCostCents30d / 100).toFixed(2)}
                  </div>
                  <div className="text-[11px] font-mono text-[#575353] dark:text-slate-400 mt-0.5">
                    Today: ${(aiOverview.summary.todayEstimatedCostCents / 100).toFixed(2)}
                  </div>
                </div>
                <div className={`${ui.subtleCard} p-3.5`}>
                  <div className="text-[#575353] dark:text-slate-400">Credits & Refunds (30d)</div>
                  <div className="text-base font-semibold font-mono tabular-nums text-[#0F172A] dark:text-white mt-0.5">
                    {aiOverview.summary.totalCreditsConsumed30d} credits
                  </div>
                  <div className="text-[11px] font-mono text-[#575353] dark:text-slate-400 mt-0.5">
                    {aiOverview.summary.failedRequests30d} failed · {aiOverview.summary.refundedRequests30d} refunded
                  </div>
                </div>
              </div>
            </div>

            {/* Global AI Guardrails & Credit Pricing Config */}
            {(activePage === 'admin_settings' || activePage === 'admin_usage') && aiConfigDraft && (
              <form onSubmit={handleSaveAiConfig} className={`${ui.card} p-6 space-y-5 text-xs`}>
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E5E8EA] dark:border-slate-800/80">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A] dark:text-white">
                    <Zap className="w-4 h-4 text-[#2671F9]" />
                    <span>Global Managed AI Guardrails & Operation Pricing</span>
                  </div>
                  <label className="flex items-center gap-2 cursor-pointer font-medium text-[#0F172A] dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={aiConfigDraft.managed_ai_enabled}
                      onChange={(e) =>
                        setAiConfigDraft({ ...aiConfigDraft, managed_ai_enabled: e.target.checked })
                      }
                    />
                    <span>Enable GLIDE Managed AI Globally</span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                  <div>
                    <label className="block text-[#575353] dark:text-slate-400 mb-1">Default Model</label>
                    <select
                      value={aiConfigDraft.default_model}
                      onChange={(e) => setAiConfigDraft({ ...aiConfigDraft, default_model: e.target.value })}
                      className={ui.input}
                    >
                      {ALLOWED_AI_MODELS.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[#575353] dark:text-slate-400 mb-1">Default Monthly Credits</label>
                    <input
                      type="number"
                      min={0}
                      value={aiConfigDraft.default_monthly_credits}
                      onChange={(e) =>
                        setAiConfigDraft({ ...aiConfigDraft, default_monthly_credits: Number(e.target.value) })
                      }
                      className={`${ui.input} font-mono`}
                    />
                  </div>
                  <div>
                    <label className="block text-[#575353] dark:text-slate-400 mb-1">Default Daily Credits</label>
                    <input
                      type="number"
                      min={0}
                      value={aiConfigDraft.default_daily_credit_limit}
                      onChange={(e) =>
                        setAiConfigDraft({ ...aiConfigDraft, default_daily_credit_limit: Number(e.target.value) })
                      }
                      className={`${ui.input} font-mono`}
                    />
                  </div>
                  <div>
                    <label className="block text-[#575353] dark:text-slate-400 mb-1">Global Daily Cap (USD ¢)</label>
                    <input
                      type="number"
                      min={0}
                      value={aiConfigDraft.global_daily_usd_cap_cents}
                      onChange={(e) =>
                        setAiConfigDraft({ ...aiConfigDraft, global_daily_usd_cap_cents: Number(e.target.value) })
                      }
                      className={`${ui.input} font-mono`}
                    />
                  </div>
                  <div>
                    <label className="block text-[#575353] dark:text-slate-400 mb-1">Global Monthly Cap (USD ¢)</label>
                    <input
                      type="number"
                      min={0}
                      value={aiConfigDraft.global_monthly_usd_cap_cents}
                      onChange={(e) =>
                        setAiConfigDraft({ ...aiConfigDraft, global_monthly_usd_cap_cents: Number(e.target.value) })
                      }
                      className={`${ui.input} font-mono`}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[#575353] dark:text-slate-400 mb-1">Max Output Tokens</label>
                    <input
                      type="number"
                      min={256}
                      max={8192}
                      value={aiConfigDraft.max_output_tokens}
                      onChange={(e) =>
                        setAiConfigDraft({ ...aiConfigDraft, max_output_tokens: Number(e.target.value) })
                      }
                      className={`${ui.input} font-mono`}
                    />
                  </div>
                  <div>
                    <label className="block text-[#575353] dark:text-slate-400 mb-1">Max Input Chars</label>
                    <input
                      type="number"
                      min={1000}
                      max={50000}
                      value={aiConfigDraft.max_input_chars}
                      onChange={(e) =>
                        setAiConfigDraft({ ...aiConfigDraft, max_input_chars: Number(e.target.value) })
                      }
                      className={`${ui.input} font-mono`}
                    />
                  </div>
                  <div>
                    <label className="block text-[#575353] dark:text-slate-400 mb-1">Request Timeout (ms)</label>
                    <input
                      type="number"
                      min={5000}
                      max={120000}
                      value={aiConfigDraft.request_timeout_ms}
                      onChange={(e) =>
                        setAiConfigDraft({ ...aiConfigDraft, request_timeout_ms: Number(e.target.value) })
                      }
                      className={`${ui.input} font-mono`}
                    />
                  </div>
                  <div>
                    <label className="block text-[#575353] dark:text-slate-400 mb-1">Max Retries</label>
                    <input
                      type="number"
                      min={0}
                      max={5}
                      value={aiConfigDraft.max_retries}
                      onChange={(e) =>
                        setAiConfigDraft({ ...aiConfigDraft, max_retries: Number(e.target.value) })
                      }
                      className={`${ui.input} font-mono`}
                    />
                  </div>
                </div>

                <div>
                  <div className="font-medium text-[#0F172A] dark:text-slate-200 mb-2">
                    Credit Cost per AI Operation
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {OPERATION_LABELS.map((op) => (
                      <div key={op.key} className={`${ui.subtleCard} p-3 flex items-center justify-between gap-2`}>
                        <span className="text-[#575353] dark:text-slate-300">{op.label}</span>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={aiConfigDraft.credit_costs[op.key] ?? 1}
                          onChange={(e) =>
                            setAiConfigDraft({
                              ...aiConfigDraft,
                              credit_costs: {
                                ...aiConfigDraft.credit_costs,
                                [op.key]: Math.max(0, Number(e.target.value)),
                              },
                            })
                          }
                          className="w-16 bg-white dark:bg-[#0B101E] border border-[#E5E8EA] dark:border-slate-800 rounded px-2 py-1 text-right font-mono text-[#0F172A] dark:text-white"
                        />
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex justify-end">
                  <button type="submit" disabled={savingAiConfig} className={ui.btnPrimary}>
                    {savingAiConfig ? 'Saving Guardrails...' : 'Save Global AI Guardrails'}
                  </button>
                </div>
              </form>
            )}

            {/* Per-Workspace AI Controls & Per-Operation Breakdown */}
            <div className="grid grid-cols-1 gap-6">
              <div className={`${ui.card} p-6 space-y-4 text-xs`}>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-[#0F172A] dark:text-white">
                    Per-Workspace AI Limits, Credits & Mode Overrides ({aiOverview.byWorkspace.length})
                  </h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className={ui.tableHeader}>
                        <th className="py-2 font-medium">Workspace</th>
                        <th className="py-2 font-medium">Mode</th>
                        <th className="py-2 font-medium">Remaining / Cap</th>
                        <th className="py-2 font-medium">Monthly & Daily Limits</th>
                        <th className="py-2 font-medium text-right">30d Usage</th>
                        <th className="py-2 font-medium text-right">Controls</th>
                      </tr>
                    </thead>
                    <tbody className={ui.tableDivider}>
                      {aiOverview.byWorkspace.map((ws) => {
                        const edit = workspaceEdits[ws.organization_id] || {
                          monthly_credit_limit: ws.monthly_credit_limit,
                          daily_credit_limit: ws.daily_credit_limit,
                          bonus_delta: 50,
                        };
                        const isBusy = busyId === `ai_${ws.organization_id}`;
                        return (
                          <tr key={ws.organization_id} className={ui.rowHover}>
                            <td className="py-2.5 pr-3">
                              <div className="font-semibold text-[#0F172A] dark:text-white">{ws.organization_name}</div>
                              <div className="font-mono text-[11px] text-[#575353] dark:text-slate-400">
                                {ws.preferred_model}
                                {ws.ai_restricted ? ' · RESTRICTED' : ''}
                              </div>
                            </td>
                            <td className="py-2.5 pr-3">
                              <select
                                disabled={isBusy}
                                value={ws.ai_mode}
                                onChange={(e) =>
                                  void handleUpdateWorkspaceAiLimits(ws.organization_id, {
                                    ai_mode: e.target.value as AiUsageMode,
                                    reason: `Switched workspace AI mode to ${e.target.value}`,
                                  })
                                }
                                className={ui.input}
                              >
                                <option value="byok">BYOK</option>
                                <option value="managed">Managed AI</option>
                              </select>
                            </td>
                            <td className="py-2.5 pr-3 font-mono tabular-nums">
                              <div className="text-[#0F172A] dark:text-white font-semibold">
                                {ws.remaining_credits} left
                              </div>
                              <div className="text-[11px] text-[#575353] dark:text-slate-400">
                                {ws.used_credits} used · +{ws.bonus_credits} bonus
                              </div>
                            </td>
                            <td className="py-2.5 pr-3">
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="number"
                                  min={0}
                                  value={edit.monthly_credit_limit}
                                  onChange={(e) =>
                                    setWorkspaceEdits((prev) => ({
                                      ...prev,
                                      [ws.organization_id]: {
                                        ...edit,
                                        monthly_credit_limit: Number(e.target.value),
                                      },
                                    }))
                                  }
                                  title="Monthly credit cap"
                                  className="w-20 bg-white dark:bg-[#0B101E] border border-[#E5E8EA] dark:border-slate-800 rounded px-2 py-1 font-mono"
                                />
                                <input
                                  type="number"
                                  min={0}
                                  value={edit.daily_credit_limit}
                                  onChange={(e) =>
                                    setWorkspaceEdits((prev) => ({
                                      ...prev,
                                      [ws.organization_id]: {
                                        ...edit,
                                        daily_credit_limit: Number(e.target.value),
                                      },
                                    }))
                                  }
                                  title="Daily credit cap"
                                  className="w-16 bg-white dark:bg-[#0B101E] border border-[#E5E8EA] dark:border-slate-800 rounded px-2 py-1 font-mono"
                                />
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    void handleUpdateWorkspaceAiLimits(ws.organization_id, {
                                      monthly_credit_limit: edit.monthly_credit_limit,
                                      daily_credit_limit: edit.daily_credit_limit,
                                      reason: 'Updated workspace credit caps',
                                    })
                                  }
                                  className="px-2 py-1 rounded bg-[#2671F9] text-white text-[11px] font-medium disabled:opacity-40"
                                >
                                  Save
                                </button>
                              </div>
                            </td>
                            <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                              <div>{ws.requests_30d} req · {ws.tokens_30d.toLocaleString()} tok</div>
                              <div className="text-[11px] text-[#2671F9]">
                                ${(ws.cost_cents_30d / 100).toFixed(2)}
                              </div>
                            </td>
                            <td className="py-2.5 text-right whitespace-nowrap space-x-2">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void handleUpdateWorkspaceAiLimits(ws.organization_id, {
                                    bonus_credits: ws.bonus_credits + 50,
                                    reason: 'Granted +50 bonus credits',
                                  })
                                }
                                className="px-2 py-1 rounded bg-[#E0F7EB] dark:bg-emerald-950/40 text-[#0F766E] dark:text-emerald-300 text-[11px] font-medium disabled:opacity-40"
                              >
                                +50 Credits
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void handleUpdateWorkspaceAiLimits(ws.organization_id, {
                                    ai_restricted: !ws.ai_restricted,
                                    restriction_reason: !ws.ai_restricted
                                      ? 'Paused by platform administrator'
                                      : '',
                                    reason: !ws.ai_restricted ? 'Restricted workspace AI access' : 'Restored workspace AI access',
                                  })
                                }
                                className={`px-2 py-1 rounded text-[11px] font-medium inline-flex items-center gap-1 disabled:opacity-40 ${
                                  ws.ai_restricted
                                    ? 'bg-[#2671F9]/10 text-[#2671F9]'
                                    : 'bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                <ShieldAlert className="w-3 h-3" />
                                <span>{ws.ai_restricted ? 'Unrestrict' : 'Restrict'}</span>
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {aiOverview.byOperation.length > 0 && (
                <div className={`${ui.card} p-6 space-y-3 text-xs`}>
                  <h2 className="text-sm font-semibold text-[#0F172A] dark:text-white">
                    30-Day Breakdown by AI Operation
                  </h2>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className={ui.tableHeader}>
                          <th className="py-2 font-medium">Operation</th>
                          <th className="py-2 font-medium text-right">Requests</th>
                          <th className="py-2 font-medium text-right">Credits</th>
                          <th className="py-2 font-medium text-right">Tokens</th>
                          <th className="py-2 font-medium text-right">Est. Cost</th>
                          <th className="py-2 font-medium text-right">Failed</th>
                        </tr>
                      </thead>
                      <tbody className={ui.tableDivider}>
                        {aiOverview.byOperation.map((op) => (
                          <tr key={op.operation} className={ui.rowHover}>
                            <td className="py-2 font-mono font-medium text-[#0F172A] dark:text-white">
                              {op.operation}
                            </td>
                            <td className="py-2 text-right font-mono tabular-nums">{op.requests}</td>
                            <td className="py-2 text-right font-mono tabular-nums">{op.credits}</td>
                            <td className="py-2 text-right font-mono tabular-nums">{op.tokens.toLocaleString()}</td>
                            <td className="py-2 text-right font-mono tabular-nums text-[#2671F9]">
                              ${(op.cost_cents / 100).toFixed(3)}
                            </td>
                            <td className="py-2 text-right font-mono tabular-nums text-rose-600 dark:text-rose-400">
                              {op.failed}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

      {activePage === 'admin_support' && (
        <div className={`${ui.card} p-6 space-y-4 text-xs`}>
          <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A] dark:text-white">
            <LifeBuoy className="w-4 h-4 text-[#2671F9]" />
            <span>Support Tickets ({data?.supportTickets.length ?? 0})</span>
          </div>
          {!data?.supportTickets.length ? (
            <p className="py-8 text-center text-[#575353] dark:text-slate-400">No support requests submitted yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className={ui.tableHeader}>
                    <th className="py-2 font-medium">Ticket</th>
                    <th className="py-2 font-medium">Requester</th>
                    <th className="py-2 font-medium">Subject & Message</th>
                    <th className="py-2 font-medium text-right">Status</th>
                  </tr>
                </thead>
                <tbody className={ui.tableDivider}>
                  {data.supportTickets.map((t) => (
                    <tr key={t.id} className={ui.rowHover}>
                      <td className="py-2.5 font-mono text-[#2671F9] whitespace-nowrap">{t.ticket_code}</td>
                      <td className="py-2.5">
                        <div className="font-medium text-[#0F172A] dark:text-white">{t.name}</div>
                        <div className="font-mono text-[11px] text-[#575353] dark:text-slate-400">{t.email}</div>
                      </td>
                      <td className="py-2.5 max-w-md">
                        <div className="font-semibold text-[#0F172A] dark:text-white">{t.subject}</div>
                        <div className="text-[#575353] dark:text-slate-400 line-clamp-2">{t.message}</div>
                      </td>
                      <td className="py-2.5 text-right">
                        <select
                          disabled={busyId === t.id}
                          value={t.status}
                          onChange={(e) => void handleUpdateSupportTicket(t.id, e.target.value as SupportTicket['status'])}
                          className={ui.input}
                        >
                          <option value="open">open</option>
                          <option value="in_progress">in_progress</option>
                          <option value="resolved">resolved</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {activePage === 'admin_settings' && (
        <div className="space-y-6">
          <div className={`${ui.card} p-6 space-y-4 text-xs`}>
            <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A] dark:text-white">
              <Database className="w-4 h-4 text-[#2671F9]" />
              <span>Platform Runtime, OAuth & Transactional Email Readiness</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className={`${ui.subtleCard} p-4`}>
                <div className="text-[#575353] dark:text-slate-400">Database Engine</div>
                <div className="font-mono font-semibold text-[#0F172A] dark:text-white mt-1">
                  {data?.database.driver === 'supabase' ? 'Supabase PostgreSQL' : 'Local SQLite'}
                </div>
              </div>
              <div className={`${ui.subtleCard} p-4`}>
                <div className="text-[#575353] dark:text-slate-400">AES-256-GCM Encryption</div>
                <div className="font-mono font-semibold text-[#0F766E] dark:text-emerald-400 mt-1">
                  {data?.encryptionConfigured ? 'ENCRYPTION_KEY Configured' : 'Local Runtime Key'}
                </div>
              </div>
              <div className={`${ui.subtleCard} p-4`}>
                <div className="text-[#575353] dark:text-slate-400">Transactional Email</div>
                <div
                  className={`font-mono font-semibold mt-1 ${
                    data?.transactionalEmail.configured ? 'text-[#0F766E] dark:text-emerald-400' : 'text-[#FEA00A]'
                  }`}
                >
                  {data?.transactionalEmail.configured
                    ? `${data.transactionalEmail.provider.toUpperCase()} (${data.transactionalEmail.fromEmail})`
                    : 'Not Configured'}
                </div>
              </div>
              <div className={`${ui.subtleCard} p-4`}>
                <div className="text-[#575353] dark:text-slate-400">OAuth 2.0 Providers</div>
                <div className="font-mono font-semibold text-[#0F172A] dark:text-white mt-1">
                  Google: {data?.oauthReadiness.googleConfigured ? 'Ready' : 'Off'} · MS:{' '}
                  {data?.oauthReadiness.microsoftConfigured ? 'Ready' : 'Off'}
                </div>
              </div>
            </div>
          </div>

          <div className={`${ui.card} p-6 space-y-3 text-xs`}>
            <h2 className="text-sm font-semibold text-[#0F172A] dark:text-white">
              Recent Platform Audit Log ({data?.recentAuditLogs.length ?? 0})
            </h2>
            {!data?.recentAuditLogs.length ? (
              <p className="py-6 text-center text-[#575353] dark:text-slate-400">No audit log events recorded yet.</p>
            ) : (
              <div className={`${ui.tableDivider} max-h-72 overflow-y-auto`}>
                {data.recentAuditLogs.map((log) => (
                  <div key={log.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-mono font-medium text-[#0F172A] dark:text-slate-200">{log.action}</div>
                      <div className="text-[#575353] dark:text-slate-400 truncate">{log.summary}</div>
                    </div>
                    <span className="font-mono text-[11px] text-[#575353] dark:text-slate-500 shrink-0">
                      {new Date(log.created_at).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
