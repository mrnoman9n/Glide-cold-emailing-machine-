import React, { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  Check,
  Inbox,
  Mail,
  MessageSquare,
  RefreshCw,
  Send,
  Sparkles,
  TrendingUp,
  Users,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { OverviewResponse, PageKey } from '../types.ts';
import { StatCard, ui } from './ui/Primitives.tsx';

interface OverviewPageProps {
  data: OverviewResponse | null;
  loading: boolean;
  onRefresh: () => void;
  onNavigate: (page: PageKey) => void;
}

export function OverviewPage({ data, loading, onRefresh, onNavigate }: OverviewPageProps) {
  const [optimizing, setOptimizing] = useState(false);
  const [showGuide, setShowGuide] = useState(true);
  const [aiInsights, setAiInsights] = useState<{
    headline: string;
    insights: Array<{ area: string; finding: string; recommendation: string }>;
  } | null>(null);
  const [insightError, setInsightError] = useState('');

  const runOptimizer = async () => {
    setOptimizing(true);
    setInsightError('');
    try {
      const res = await apiFetch<{
        headline: string;
        insights: Array<{ area: string; finding: string; recommendation: string }>;
      }>('/api/analytics/optimize', { method: 'POST' });
      setAiInsights(res);
    } catch (err) {
      setInsightError(err instanceof Error ? err.message : 'Unable to generate insights.');
    } finally {
      setOptimizing(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className={`h-28 ${ui.card} animate-pulse`} />
          ))}
        </div>
        <div className={`h-72 ${ui.card} animate-pulse`} />
      </div>
    );
  }

  const k = data?.kpis;
  const ai = data?.aiUsageToday;
  const currentMonthLabel = new Date().toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  const workflowSteps: Array<{
    num: string;
    title: string;
    hint: string;
    done: boolean;
    target: PageKey;
    actionLabel: string;
  }> = [
    {
      num: '01',
      title: 'Connect Mailbox',
      hint: 'Add Personal Gmail App Password or SpaceMail SMTP/IMAP.',
      done: (k?.totalMailboxes ?? 0) > 0,
      target: 'mailboxes',
      actionLabel: 'Open Mailboxes',
    },
    {
      num: '02',
      title: 'Add & Research Leads',
      hint: 'Import prospects and run live website research.',
      done: (k?.totalLeads ?? 0) > 0,
      target: 'leads',
      actionLabel: 'Open Leads',
    },
    {
      num: '03',
      title: 'Create A/B Campaign',
      hint: 'Enroll leads and pick AI Auto-Decide or Split.',
      done: (k?.totalCampaigns ?? 0) > 0,
      target: 'campaigns',
      actionLabel: 'Open Campaigns',
    },
    {
      num: '04',
      title: 'Generate & Send Copy',
      hint: 'Review Variants A/B/C and launch 4-step sequence.',
      done: (k?.emailsSent ?? 0) > 0 || (k?.scheduledEmails ?? 0) > 0,
      target: 'sequences',
      actionLabel: 'Review Sequences',
    },
    {
      num: '05',
      title: 'Track Replies & Discord',
      hint: 'Classify replies and receive real-time Discord alerts.',
      done: (k?.interestedProspects ?? 0) > 0,
      target: 'inbox',
      actionLabel: 'Open Reply Inbox',
    },
  ];

  const firstPendingIndex = workflowSteps.findIndex((s) => !s.done);
  const completedCount = workflowSteps.filter((s) => s.done).length;
  const hasChartData = (data?.dailyChart || []).some(
    (d) => d.sent > 0 || d.opens > 0 || d.replies > 0 || d.bounces > 0
  );

  return (
    <div className="space-y-6">
      {/* Workspace Period Banner (FinFlow-inspired header banner) */}
      <div className={`${ui.card} p-5 flex flex-wrap items-center justify-between gap-4`}>
        <div>
          <div className="text-lg font-bold text-[#0F172A] dark:text-white font-display tracking-tight">
            {currentMonthLabel} · Outreach Overview
          </div>
          <p className="text-xs text-[#575353] dark:text-slate-400 mt-0.5">
            Live database telemetry across prospect research, sending mailboxes, reply velocity, and Gemini AI requests.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowGuide((v) => !v)}
            className="px-3 py-2 text-xs font-medium text-[#575353] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            {showGuide ? 'Hide Checklist' : 'Show Setup Checklist'}
          </button>
          <button
            type="button"
            onClick={runOptimizer}
            disabled={optimizing}
            className={ui.btnSecondary}
          >
            <Sparkles className="w-3.5 h-3.5 text-[#2671F9]" />
            <span>{optimizing ? 'Analyzing...' : 'Generate AI Insights'}</span>
          </button>
          <button type="button" onClick={onRefresh} className={ui.btnPrimary}>
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Primary 4-Card KPI Strip (FinFlow Style) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Total Leads"
          value={k?.totalLeads ?? 0}
          highlightTag={`${k?.researchedLeads ?? 0} researched`}
          sub="In workspace"
          icon={Users}
          accentTone="blue"
        />
        <StatCard
          label="Active Campaigns"
          value={k?.activeCampaigns ?? 0}
          highlightTag={`${k?.totalCampaigns ?? 0} total`}
          sub={`${k?.scheduledEmails ?? 0} queued`}
          icon={Send}
          accentTone="cyan"
        />
        <StatCard
          label="Emails Sent"
          value={k?.emailsSent ?? 0}
          highlightTag={`${k?.emailsDelivered ?? 0} delivered`}
          sub="Verified sends"
          icon={Mail}
          accentTone="indigo"
        />
        <StatCard
          label="Replies Received"
          value={k?.repliesReceived ?? 0}
          highlightTag={`${k?.replyRate ?? 0}% reply rate`}
          sub={`${k?.positiveReplyRate ?? 0}% positive`}
          icon={MessageSquare}
          accentTone="blue"
        />
      </div>

      {/* Secondary 3-Card Metric Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard
          label="Interested Prospects"
          value={k?.interestedProspects ?? 0}
          highlightTag={`${k?.meetingsRequested ?? 0} meetings`}
          sub="Classified positive"
          icon={Inbox}
          accentTone="cyan"
        />
        <StatCard
          label="Bounce Rate"
          value={`${k?.bounceRate ?? 0}%`}
          sub={`${k?.deliveryFailures ?? 0} delivery failures`}
          icon={AlertTriangle}
          accentTone="amber"
        />
        <StatCard
          label="AI Usage Today"
          value={ai?.requestsToday ?? 0}
          highlightTag={`${ai?.successToday ?? 0} ok`}
          sub={`${ai?.total7d ?? 0} req (7d) · ${ai?.rateLimits429Today ?? 0} 429s`}
          icon={Activity}
          accentTone="indigo"
        />
      </div>

      {/* Setup Checklist */}
      {showGuide && (
        <div className={`${ui.card} overflow-hidden`}>
          <div className="px-5 py-3.5 border-b border-[#E5E8EA] dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#0F172A] dark:text-white">Workspace Launch Checklist</h2>
              <p className="text-xs text-[#575353] dark:text-slate-400 mt-0.5">
                Complete these five live steps to launch autonomous cold outreach.
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-[#575353] dark:text-slate-400">
              {completedCount} / {workflowSteps.length} completed
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[#E5E8EA] dark:divide-slate-800/70">
            {workflowSteps.map((step, idx) => {
              const isNext = idx === firstPendingIndex;
              return (
                <div
                  key={step.num}
                  className={`p-4 flex flex-col justify-between gap-3 ${
                    isNext ? 'bg-[#2671F9]/[0.04] dark:bg-blue-950/15' : ''
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <span className="font-mono tabular-nums text-[#575353] dark:text-slate-500">{step.num}.</span>
                      {step.done ? (
                        <span className="text-[#0F766E] dark:text-emerald-400 font-medium inline-flex items-center gap-1">
                          <Check className="w-3 h-3" />
                          Done
                        </span>
                      ) : isNext ? (
                        <span className="text-[#2671F9] font-semibold">Next</span>
                      ) : (
                        <span className="text-[#575353] dark:text-slate-500">Pending</span>
                      )}
                    </div>
                    <div className="text-xs font-semibold text-[#0F172A] dark:text-white">{step.title}</div>
                    <p className="text-xs text-[#575353] dark:text-slate-400 mt-1 leading-relaxed">{step.hint}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate(step.target)}
                    className={`inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap w-fit ${
                      isNext ? 'text-[#2671F9] hover:underline' : 'text-[#575353] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
                    }`}
                  >
                    <span>{step.actionLabel}</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Campaign Performance Chart + AI Usage & Health */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className={`lg:col-span-2 ${ui.card} p-5`}>
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
            <div>
              <h2 className="text-sm font-semibold text-[#0F172A] dark:text-white">
                Campaign Performance (14-Day Velocity)
              </h2>
              <p className="text-xs text-[#575353] dark:text-slate-400 mt-0.5">
                Actual sent, opened, replied, and bounced events logged per day
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs text-[#575353] dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#2671F9]" />
                Sent
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#3DC8E3]" />
                Opens
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#5554D4]" />
                Replies
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#FEA00A]" />
                Bounces
              </span>
            </div>
          </div>

          {!hasChartData ? (
            <div className="h-64 flex flex-col items-center justify-center text-center border border-dashed border-[#E5E8EA] dark:border-slate-800 rounded-xl p-6">
              <p className="text-xs font-medium text-[#0F172A] dark:text-slate-200">No outreach activity logged in the past 14 days</p>
              <p className="text-xs text-[#575353] dark:text-slate-400 mt-1 max-w-sm">
                Launch a campaign or send a mailbox delivery test to populate live daily velocity bars here.
              </p>
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data?.dailyChart || []} barSize={18}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(87,83,83,0.14)" vertical={false} />
                  <XAxis dataKey="date" stroke="#575353" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis stroke="#575353" fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0F172A',
                      borderColor: '#1E293B',
                      borderRadius: '10px',
                      fontSize: '12px',
                      color: '#F8FAFC',
                    }}
                  />
                  <Bar dataKey="sent" stackId="a" fill="#2671F9" radius={[0, 0, 0, 0]} />
                  <Bar dataKey="opens" stackId="a" fill="#3DC8E3" radius={[0, 0, 0, 0]} />
                  <Bar dataKey="replies" stackId="a" fill="#5554D4" radius={[0, 0, 0, 0]} />
                  <Bar dataKey="bounces" stackId="a" fill="#FEA00A" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* AI Usage & Infrastructure Health */}
        <div className={`${ui.card} p-5 flex flex-col justify-between`}>
          <div>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#0F172A] dark:text-white">AI Usage & System Health</h2>
              <button
                type="button"
                onClick={() => onNavigate('analytics')}
                className="text-xs font-medium text-[#2671F9] hover:underline"
              >
                Telemetry
              </button>
            </div>
            <p className="text-xs text-[#575353] dark:text-slate-400 mt-0.5">Live runtime and Gemini pool telemetry</p>

            <div className={`mt-4 ${ui.tableDivider} text-xs`}>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-[#575353] dark:text-slate-400">Gemini Requests Today</span>
                <span className="font-mono font-semibold tabular-nums text-[#0F172A] dark:text-white">
                  {ai?.requestsToday ?? 0} ({ai?.successToday ?? 0} ok)
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-[#575353] dark:text-slate-400">Gemini Pool Status</span>
                <span className={data?.systemHealth.geminiConfigured ? 'text-[#0F766E] dark:text-emerald-400 font-medium' : 'text-[#FEA00A] font-medium'}>
                  {data?.systemHealth.geminiConfigured ? 'Ready' : 'Key Missing'}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-[#575353] dark:text-slate-400">Database Driver</span>
                <span className="font-mono text-[#0F172A] dark:text-slate-200">
                  {data?.systemHealth.databaseDriver === 'supabase' ? 'Supabase PostgreSQL' : 'Local SQLite'}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-[#575353] dark:text-slate-400">Background Worker</span>
                <span className="font-mono tabular-nums text-[#0F172A] dark:text-slate-200">
                  {data?.systemHealth.pendingJobs ?? 0} pending · {data?.systemHealth.failedJobs ?? 0} failed
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-[#575353] dark:text-slate-400">WebSocket Sync</span>
                <span className="font-mono tabular-nums text-[#0F172A] dark:text-slate-200">
                  {data?.systemHealth.wsClients ?? 0} active client(s)
                </span>
              </div>
            </div>
          </div>

          <div className="pt-4 mt-4 border-t border-[#E5E8EA] dark:border-slate-800/70 flex flex-wrap items-center gap-3 text-xs">
            <button type="button" onClick={() => onNavigate('settings')} className="text-[#2671F9] font-medium hover:underline">
              Manage API Keys
            </button>
            <span className="text-[#E5E8EA] dark:text-slate-700" aria-hidden="true">·</span>
            <button type="button" onClick={() => onNavigate('ai_assistant')} className="text-[#575353] dark:text-slate-300 font-medium hover:text-[#2671F9]">
              AI Assistant
            </button>
          </div>
        </div>
      </div>

      {/* AI Optimization Insights (when run on demand) */}
      {(aiInsights || insightError) && (
        <div className={`${ui.card} p-5`}>
          <div className="flex items-center gap-2 mb-3">
            <TrendingUp className="w-4 h-4 text-[#2671F9]" />
            <h2 className="text-sm font-semibold text-[#0F172A] dark:text-white">
              {aiInsights?.headline || 'Optimization Agent Analysis'}
            </h2>
          </div>
          {insightError ? (
            <p className="text-xs text-rose-600 dark:text-rose-400">{insightError}</p>
          ) : (
            <div className={ui.tableDivider}>
              {aiInsights?.insights.map((ins, i) => (
                <div key={i} className="py-3 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                  <div className="font-semibold text-[#2671F9]">{ins.area}</div>
                  <div className="text-[#0F172A] dark:text-slate-200 leading-relaxed">{ins.finding}</div>
                  <div className="text-[#575353] dark:text-slate-400 leading-relaxed">{ins.recommendation}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Breakdown Row 1: Campaign Breakdown + Mailbox Health */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className={`${ui.card} p-5`}>
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-[#0F172A] dark:text-white">Campaign Performance</h2>
            <button type="button" onClick={() => onNavigate('campaigns')} className="text-xs font-medium text-[#2671F9] hover:underline">
              View campaigns
            </button>
          </div>
          {!data?.campaignBreakdown.length ? (
            <div className="py-10 text-center">
              <p className="text-xs text-[#575353] dark:text-slate-400">No campaigns created yet.</p>
              <button type="button" onClick={() => onNavigate('campaigns')} className={`mt-3 ${ui.btnPrimary}`}>
                Create First Campaign
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className={ui.tableHeader}>
                    <th className="py-2 font-medium">Campaign</th>
                    <th className="py-2 font-medium">Status</th>
                    <th className="py-2 font-medium text-right">Sent</th>
                    <th className="py-2 font-medium text-right">Replies</th>
                    <th className="py-2 font-medium text-right">Reply %</th>
                  </tr>
                </thead>
                <tbody className={ui.tableDivider}>
                  {data.campaignBreakdown.slice(0, 6).map((c) => (
                    <tr key={c.id} className={ui.rowHover}>
                      <td className="py-2.5 text-[#0F172A] dark:text-slate-200 font-medium">{c.name}</td>
                      <td className="py-2.5 text-[#575353] dark:text-slate-400 capitalize">{c.status}</td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-[#0F172A] dark:text-slate-300">{c.sent}</td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-[#2671F9] font-medium">{c.replies}</td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-[#575353] dark:text-slate-300">{c.replyRate}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className={`${ui.card} p-5`}>
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-[#0F172A] dark:text-white">Mailbox Health</h2>
            <button type="button" onClick={() => onNavigate('mailboxes')} className="text-xs font-medium text-[#2671F9] hover:underline">
              Manage mailboxes
            </button>
          </div>
          {!data?.mailboxBreakdown.length ? (
            <div className="py-10 text-center">
              <p className="text-xs text-[#575353] dark:text-slate-400">No sending mailboxes connected yet.</p>
              <button type="button" onClick={() => onNavigate('mailboxes')} className={`mt-3 ${ui.btnSecondary}`}>
                Connect Gmail or SpaceMail
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className={ui.tableHeader}>
                    <th className="py-2 font-medium">Mailbox</th>
                    <th className="py-2 font-medium">Health</th>
                    <th className="py-2 font-medium text-right">Today / Cap</th>
                    <th className="py-2 font-medium text-right">Replies</th>
                    <th className="py-2 font-medium text-right">Bounces</th>
                  </tr>
                </thead>
                <tbody className={ui.tableDivider}>
                  {data.mailboxBreakdown.map((m) => (
                    <tr key={m.id} className={ui.rowHover}>
                      <td className="py-2.5 font-mono text-[#0F172A] dark:text-slate-200">{m.email}</td>
                      <td className="py-2.5 capitalize">
                        <span
                          className={
                            m.health_status === 'healthy'
                              ? 'text-[#0F766E] dark:text-emerald-400 font-medium'
                              : m.health_status === 'error'
                              ? 'text-rose-600 dark:text-rose-400 font-medium'
                              : 'text-[#FEA00A] font-medium'
                          }
                        >
                          {m.health_status}
                        </span>
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-[#0F172A] dark:text-slate-300">
                        {m.sent_today}/{m.daily_limit}
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-[#2671F9]">{m.replies}</td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-[#575353] dark:text-slate-400">{m.bounces}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Breakdown Row 2: Recent Replies + Upcoming Follow-ups + Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className={`${ui.card} p-5`}>
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-[#0F172A] dark:text-white">Recent Replies</h2>
            <button type="button" onClick={() => onNavigate('inbox')} className="text-xs font-medium text-[#2671F9] hover:underline">
              Open inbox
            </button>
          </div>
          {!data?.recentReplies?.length ? (
            <p className="py-10 text-center text-xs text-[#575353] dark:text-slate-400">
              No prospect replies received yet.
            </p>
          ) : (
            <div className={ui.tableDivider}>
              {data.recentReplies.map((r) => (
                <div key={r.id} className="py-2.5 text-xs space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#0F172A] dark:text-white truncate">{r.prospect_name}</span>
                    <span className="text-[11px] font-medium text-[#2671F9] shrink-0">{r.classification}</span>
                  </div>
                  <div className="text-[#575353] dark:text-slate-400 truncate">{r.subject}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className={`${ui.card} p-5`}>
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-[#0F172A] dark:text-white flex items-center gap-1.5">
              <CalendarClock className="w-4 h-4 text-[#5554D4]" />
              <span>Upcoming Follow-ups</span>
            </h2>
            <button type="button" onClick={() => onNavigate('sequences')} className="text-xs font-medium text-[#2671F9] hover:underline">
              View queue
            </button>
          </div>
          {!data?.upcomingFollowups?.length ? (
            <p className="py-10 text-center text-xs text-[#575353] dark:text-slate-400">
              No scheduled sequence emails queued right now.
            </p>
          ) : (
            <div className={ui.tableDivider}>
              {data.upcomingFollowups.map((f) => (
                <div key={f.id} className="py-2.5 text-xs space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-[#0F172A] dark:text-slate-200 truncate">{f.lead_name}</span>
                    <span className="font-mono text-[11px] text-[#5554D4] shrink-0">
                      Step {f.step_number} · {f.variant_code}
                    </span>
                  </div>
                  <div className="text-[#575353] dark:text-slate-400 truncate">{f.subject}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className={`${ui.card} p-5`}>
          <h2 className="text-sm font-semibold text-[#0F172A] dark:text-white mb-4">Recent Activity</h2>
          {!data?.recentActivity.length ? (
            <p className="py-10 text-center text-xs text-[#575353] dark:text-slate-400">
              Research completions, email deliveries, and workspace events appear here.
            </p>
          ) : (
            <div className={`${ui.tableDivider} max-h-64 overflow-y-auto`}>
              {data.recentActivity.map((act) => (
                <div key={act.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className={act.level === 'error' ? 'text-rose-600 dark:text-rose-400' : 'text-[#0F172A] dark:text-slate-200'}>
                      {act.summary}
                    </div>
                    <div className="text-[#575353] dark:text-slate-500 mt-0.5 capitalize">
                      {act.entity_type} · {act.action.replace(/_/g, ' ')}
                    </div>
                  </div>
                  <div className="text-[#575353] dark:text-slate-500 font-mono tabular-nums whitespace-nowrap shrink-0">
                    {new Date(act.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
