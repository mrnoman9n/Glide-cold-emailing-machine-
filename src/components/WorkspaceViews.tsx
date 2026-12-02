import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  ExternalLink,
  Globe,
  HelpCircle,
  KeyRound,
  Layers,
  Mail,
  RefreshCw,
  Send,
  Sparkles,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type {
  Campaign,
  CampaignLeadDetail,
  EmailSequenceStep,
  KnowledgeEntry,
  Lead,
  LeadResearch,
  LearningInsight,
  OverviewResponse,
  PageKey,
  SafeUser,
  VariantPerformance,
} from '../types.ts';
import { AgentStudioPage } from './AgentStudioPage.tsx';
import { KnowledgeBasePage } from './KnowledgeBasePage.tsx';
import { EmptyState, PageHeader, ui } from './ui/Primitives.tsx';

// 1. Dedicated AI Research View
export function AIResearchPage({
  refreshSignal,
  onNavigate,
}: {
  refreshSignal: number;
  onNavigate: (page: PageKey) => void;
}) {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);
  const [research, setResearch] = useState<LeadResearch | null>(null);
  const [loadingReport, setLoadingReport] = useState(false);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ leads: Lead[] }>('/api/leads');
      setLeads(res.leads);
      if (!selectedLead && res.leads.length > 0) {
        const firstResearched = res.leads.find((l) => l.research_status === 'completed') || res.leads[0];
        setSelectedLead(firstResearched);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [refreshSignal]);

  useEffect(() => {
    if (!selectedLead) {
      setResearch(null);
      return;
    }
    setLoadingReport(true);
    apiFetch<{ lead: Lead; research: LeadResearch | null }>(`/api/leads/${selectedLead.id}/research`)
      .then((res) => setResearch(res.research))
      .catch(() => setResearch(null))
      .finally(() => setLoadingReport(false));
  }, [selectedLead?.id, refreshSignal]);

  const handleRunResearch = async (leadId: string) => {
    setRunningId(leadId);
    setBanner(null);
    try {
      const res = await apiFetch<{ research: LeadResearch }>(`/api/leads/${leadId}/research`, { method: 'POST' });
      setResearch(res.research);
      setBanner({ type: 'ok', text: 'Website crawl and prospect intelligence brief completed.' });
      await load();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Research failed.' });
    } finally {
      setRunningId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Prospect Research"
        description="Inspect Firecrawl website intelligence, verified company facts, lead-leak bottlenecks, and recommended copywriting variants."
        actions={
          <button type="button" onClick={() => onNavigate('leads')} className={ui.btnSecondary}>
            Manage Leads
          </button>
        }
      />

      {banner && (
        <div
          className={`text-xs px-4 py-2.5 rounded-lg border ${
            banner.type === 'ok'
              ? 'bg-[#E0F7EB] border-[#0F766E]/20 text-[#0F766E] dark:bg-emerald-950/30 dark:text-emerald-300'
              : 'bg-rose-50 border-rose-200 text-rose-700 dark:bg-rose-950/30 dark:text-rose-300'
          }`}
        >
          {banner.text}
        </div>
      )}

      {loading ? (
        <div className={`h-64 ${ui.card} animate-pulse`} />
      ) : leads.length === 0 ? (
        <div className={ui.card}>
          <EmptyState
            icon={Globe}
            title="No prospects to research yet"
            description="Add leads with company website URLs in the Leads workspace to unlock automated Firecrawl + Gemini prospect dossiers."
            actionLabel="Add First Lead"
            onAction={() => onNavigate('leads')}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className={`lg:col-span-4 ${ui.card} overflow-hidden`}>
            <div className="px-4 py-3 border-b border-[#E5E8EA] dark:border-slate-800 text-xs font-semibold text-[#0F172A] dark:text-white">
              Prospects ({leads.length})
            </div>
            <div className={`${ui.tableDivider} max-h-[600px] overflow-y-auto`}>
              {leads.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => setSelectedLead(l)}
                  className={`w-full text-left p-3.5 text-xs transition-colors ${
                    selectedLead?.id === l.id
                      ? 'bg-[#2671F9]/[0.07] dark:bg-blue-950/25'
                      : 'hover:bg-[#F7F7F7] dark:hover:bg-slate-900/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#0F172A] dark:text-white truncate">
                      {l.company_name || l.email}
                    </span>
                    <span
                      className={`text-[11px] font-medium capitalize shrink-0 ${
                        l.research_status === 'completed'
                          ? 'text-[#0F766E] dark:text-emerald-400'
                          : l.research_status === 'failed'
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-[#575353] dark:text-slate-400'
                      }`}
                    >
                      {l.research_status}
                    </span>
                  </div>
                  <div className="text-[#575353] dark:text-slate-400 truncate mt-0.5">{l.website || l.email}</div>
                </button>
              ))}
            </div>
          </div>

          <div className={`lg:col-span-8 ${ui.card} p-6`}>
            {!selectedLead ? (
              <div className="py-16 text-center text-xs text-[#575353] dark:text-slate-400">
                Select a lead to inspect its research dossier.
              </div>
            ) : (
              <div className="space-y-5 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[#E5E8EA] dark:border-slate-800">
                  <div>
                    <h2 className="text-base font-semibold text-[#0F172A] dark:text-white font-display">
                      {selectedLead.company_name || selectedLead.email}
                    </h2>
                    <div className="text-[#575353] dark:text-slate-400 mt-0.5">
                      {selectedLead.industry || 'Business'} · {selectedLead.location || selectedLead.country}
                      {selectedLead.website ? ` · ${selectedLead.website}` : ''}
                    </div>
                  </div>
                  {selectedLead.website && (
                    <button
                      type="button"
                      onClick={() => handleRunResearch(selectedLead.id)}
                      disabled={runningId === selectedLead.id}
                      className={ui.btnPrimary}
                    >
                      <Globe className="w-3.5 h-3.5" />
                      <span>{runningId === selectedLead.id ? 'Crawling Website...' : 'Run Firecrawl Research'}</span>
                    </button>
                  )}
                </div>

                {loadingReport ? (
                  <div className="py-12 text-center text-[#575353] dark:text-slate-400">Loading research dossier...</div>
                ) : !research ? (
                  <div className="py-12 text-center space-y-2">
                    <p className="font-medium text-[#0F172A] dark:text-white">No research brief generated yet</p>
                    <p className="text-[#575353] dark:text-slate-400">
                      {selectedLead.website
                        ? 'Click "Run Firecrawl Research" above to analyze their live site.'
                        : 'Add a website URL to this lead first.'}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className={`${ui.subtleCard} p-3.5`}>
                        <div className="text-[#575353] dark:text-slate-400">Confidence Score</div>
                        <div className="text-lg font-mono font-bold text-[#0F766E] dark:text-emerald-400 mt-0.5 tabular-nums">
                          {research.confidence_score} / 100
                        </div>
                      </div>
                      <div className={`${ui.subtleCard} p-3.5`}>
                        <div className="text-[#575353] dark:text-slate-400">AI Recommended Variant</div>
                        <div className="text-lg font-mono font-bold text-[#2671F9] mt-0.5">
                          Variant {research.recommended_framework}
                        </div>
                      </div>
                    </div>

                    <div>
                      <h3 className="font-semibold text-[#0F172A] dark:text-white mb-1">Company Overview</h3>
                      <p className="text-[#575353] dark:text-slate-300 leading-relaxed">{research.company_overview}</p>
                    </div>

                    {research.bottleneck_hypotheses?.length > 0 && (
                      <div className="pt-3 border-t border-[#E5E8EA] dark:border-slate-800">
                        <h3 className="font-semibold text-[#FEA00A] mb-1.5">Diagnosed Bottlenecks</h3>
                        <ul className="list-disc list-inside space-y-1 text-[#0F172A] dark:text-slate-300">
                          {research.bottleneck_hypotheses.map((b, i) => (
                            <li key={i}>{b}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div className="pt-3 border-t border-[#E5E8EA] dark:border-slate-800">
                      <h3 className="font-semibold text-[#0F766E] dark:text-emerald-400 mb-1.5">Verified Facts</h3>
                      <ul className="list-disc list-inside space-y-1 text-[#0F172A] dark:text-slate-300">
                        {research.verified_facts.map((f, i) => (
                          <li key={i}>{f}</li>
                        ))}
                      </ul>
                    </div>

                    <div className="pt-3 border-t border-[#E5E8EA] dark:border-slate-800">
                      <h3 className="font-semibold text-[#2671F9] mb-1.5">Personalization Angles</h3>
                      <ul className="list-disc list-inside space-y-1 text-[#0F172A] dark:text-slate-300">
                        {research.personalization_angles.map((a, i) => (
                          <li key={i}>{a}</li>
                        ))}
                      </ul>
                    </div>

                    {research.source_urls.length > 0 && (
                      <div className="pt-3 border-t border-[#E5E8EA] dark:border-slate-800">
                        <h3 className="font-semibold text-[#0F172A] dark:text-white mb-1.5">Crawled Sources</h3>
                        <div className="space-y-1">
                          {research.source_urls.map((u, i) => (
                            <div key={i} className="flex items-center gap-1.5 font-mono text-[11px] text-[#2671F9] truncate">
                              <ExternalLink className="w-3 h-3 shrink-0" />
                              <span className="truncate">{u}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// 2. Dedicated Email Sequences View
export function EmailSequencesPage({
  refreshSignal,
  onNavigate,
}: {
  refreshSignal: number;
  onNavigate: (page: PageKey) => void;
}) {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [sequences, setSequences] = useState<EmailSequenceStep[]>([]);
  const [campaignLeads, setCampaignLeads] = useState<CampaignLeadDetail[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);

  const loadCampaigns = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ campaigns: Campaign[] }>('/api/campaigns');
      setCampaigns(res.campaigns);
      if (res.campaigns.length > 0 && !selectedId) {
        setSelectedId(res.campaigns[0].id);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCampaigns();
  }, [refreshSignal]);

  useEffect(() => {
    if (!selectedId) return;
    apiFetch<{ sequences: EmailSequenceStep[]; campaignLeads: CampaignLeadDetail[] }>(`/api/campaigns/${selectedId}`)
      .then((res) => {
        setSequences(res.sequences);
        setCampaignLeads(res.campaignLeads);
      })
      .catch(() => {});
  }, [selectedId, refreshSignal]);

  const handleSave = async () => {
    if (!selectedId) return;
    setSaving(true);
    setBanner(null);
    try {
      await apiFetch(`/api/campaigns/${selectedId}/sequences`, {
        method: 'PUT',
        body: JSON.stringify({ sequences }),
      });
      setBanner('4-step email sequence schedule and guidance saved.');
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Email Sequences"
        description="Design 4-step outbound cadences, wait delays, subject-line direction, and AI copy angles per campaign."
        actions={
          <button type="button" onClick={() => onNavigate('campaigns')} className={ui.btnSecondary}>
            Open Campaigns Workspace
          </button>
        }
      />

      {banner && (
        <div className="text-xs px-4 py-2.5 rounded-lg border border-[#0F766E]/20 bg-[#E0F7EB] dark:bg-emerald-950/30 text-[#0F766E] dark:text-emerald-300">
          {banner}
        </div>
      )}

      {loading ? (
        <div className={`h-64 ${ui.card} animate-pulse`} />
      ) : campaigns.length === 0 ? (
        <div className={ui.card}>
          <EmptyState
            icon={Layers}
            title="No outreach campaigns yet"
            description="Create a campaign first to configure its 4-step follow-up sequence and AI email variations."
            actionLabel="Create Campaign"
            onAction={() => onNavigate('campaigns')}
          />
        </div>
      ) : (
        <div className={`${ui.card} p-5 space-y-5`}>
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#E5E8EA] dark:border-slate-800">
            <div className="flex items-center gap-3">
              <label className="text-xs font-medium text-[#575353] dark:text-slate-400">Campaign:</label>
              <select
                value={selectedId}
                onChange={(e) => setSelectedId(e.target.value)}
                className="bg-[#FAFAFA] dark:bg-[#060913] border border-[#E5E8EA] dark:border-slate-800 rounded-lg px-3 py-1.5 text-xs font-medium text-[#0F172A] dark:text-white"
              >
                {campaigns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.status})
                  </option>
                ))}
              </select>
            </div>
            <div className="text-xs font-mono text-[#575353] dark:text-slate-400 tabular-nums">
              {campaignLeads.length} enrolled lead(s)
            </div>
          </div>

          <div className="space-y-4">
            {sequences.map((step, idx) => (
              <div key={step.step_number} className={`${ui.subtleCard} p-4 space-y-3 text-xs`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[#0F172A] dark:text-white">
                    Step {step.step_number}{' '}
                    {step.step_number === 1 ? '(Initial Personalized Email)' : `(Follow-up #${step.step_number - 1})`}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-[#575353] dark:text-slate-400">Wait days:</span>
                    <input
                      type="number"
                      min={0}
                      max={30}
                      disabled={step.step_number === 1}
                      value={step.delay_days}
                      onChange={(e) => {
                        const next = [...sequences];
                        next[idx] = { ...step, delay_days: Number(e.target.value) };
                        setSequences(next);
                      }}
                      className="w-16 bg-white dark:bg-[#0B101E] border border-[#E5E8EA] dark:border-slate-800 rounded px-2 py-1 text-[#0F172A] dark:text-white font-mono tabular-nums"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[#575353] dark:text-slate-400 mb-1">Subject Guidance</label>
                    <input
                      value={step.subject_guidance}
                      onChange={(e) => {
                        const next = [...sequences];
                        next[idx] = { ...step, subject_guidance: e.target.value };
                        setSequences(next);
                      }}
                      className={ui.input}
                    />
                  </div>
                  <div>
                    <label className="block text-[#575353] dark:text-slate-400 mb-1">Messaging Angle Guidance</label>
                    <input
                      value={step.angle_guidance}
                      onChange={(e) => {
                        const next = [...sequences];
                        next[idx] = { ...step, angle_guidance: e.target.value };
                        setSequences(next);
                      }}
                      className={ui.input}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-end">
            <button type="button" onClick={handleSave} disabled={saving} className={ui.btnPrimary}>
              {saving ? 'Saving...' : 'Save Sequence Steps'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// 3. AI Assistant Unified Workspace (Agent Studio + Knowledge Base)
export function AIAssistantPage() {
  const [tab, setTab] = useState<'agents' | 'knowledge'>('agents');
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex items-center gap-1 p-1 bg-white dark:bg-[#0B101E] border border-[#E5E8EA] dark:border-slate-800 rounded-xl">
          <button
            type="button"
            onClick={() => setTab('agents')}
            className={`px-3.5 py-2 text-xs font-medium rounded-lg inline-flex items-center gap-2 transition-colors ${
              tab === 'agents'
                ? 'bg-[#2671F9] text-white'
                : 'text-[#575353] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
            }`}
          >
            <Bot className="w-3.5 h-3.5" />
            <span>AI Agents & Prompts</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('knowledge')}
            className={`px-3.5 py-2 text-xs font-medium rounded-lg inline-flex items-center gap-2 transition-colors ${
              tab === 'knowledge'
                ? 'bg-[#2671F9] text-white'
                : 'text-[#575353] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Knowledge Base (RAG)</span>
          </button>
        </div>
      </div>

      {tab === 'agents' ? <AgentStudioPage /> : <KnowledgeBasePage />}
    </div>
  );
}

// 4. Templates & Playbooks (Backed by Knowledge Base + Auto-Learning Insights)
export function TemplatesPage({ onNavigate }: { onNavigate: (page: PageKey) => void }) {
  const [entries, setEntries] = useState<KnowledgeEntry[]>([]);
  const [insights, setInsights] = useState<LearningInsight[]>([]);
  const [variants, setVariants] = useState<VariantPerformance[]>([]);
  const [running, setRunning] = useState(false);

  const load = async () => {
    const [kb, learn] = await Promise.all([
      apiFetch<{ entries: KnowledgeEntry[] }>('/api/knowledge'),
      apiFetch<{ insights: LearningInsight[]; variantStats: VariantPerformance[] }>('/api/learning'),
    ]);
    setEntries(kb.entries);
    setInsights(learn.insights);
    setVariants(learn.variantStats);
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const runAutoLearn = async () => {
    setRunning(true);
    try {
      const res = await apiFetch<{ insights: LearningInsight[]; variantStats: VariantPerformance[] }>('/api/learning/run', {
        method: 'POST',
      });
      setInsights(res.insights);
      setVariants(res.variantStats);
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Templates & Copywriting Frameworks"
        description="Built-in A/B/C outbound structures, semantic playbooks, and auto-learned rules extracted from real replies."
        actions={
          <>
            <button type="button" onClick={() => onNavigate('knowledge')} className={ui.btnSecondary}>
              Edit Knowledge Templates
            </button>
            <button type="button" onClick={runAutoLearn} disabled={running} className={ui.btnPrimary}>
              <Sparkles className="w-3.5 h-3.5" />
              <span>{running ? 'Running Auto-Learn...' : 'Run Auto-Learn Cycle'}</span>
            </button>
          </>
        }
      />

      {/* A/B/C Framework Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {variants.map((v) => (
          <div key={v.variant_code} className={`${ui.card} p-5 space-y-3 text-xs`}>
            <div className="flex items-center justify-between">
              <span className="font-mono font-bold text-[#2671F9]">Variant {v.variant_code}</span>
              <span className="font-mono tabular-nums text-[#575353] dark:text-slate-400">
                {v.sent} sent · {v.reply_rate}% reply
              </span>
            </div>
            <h2 className="text-sm font-semibold text-[#0F172A] dark:text-white font-display">{v.framework_name}</h2>
            <p className="text-[#575353] dark:text-slate-400 leading-relaxed">
              {v.variant_code === 'A'
                ? 'Opens with a specific observation on their website, explains the operational leak, and offers a low-friction diagnostic check.'
                : v.variant_code === 'B'
                ? 'Uses Problem-Agitate-Solve direct business owner tone without hype or generic marketing vocabulary.'
                : 'Ultra-short 45–65 word trigger-first spear note designed for rapid mobile reply rates.'}
            </p>
          </div>
        ))}
      </div>

      {/* Stored Knowledge Playbooks */}
      <div className={`${ui.card} p-5 space-y-3`}>
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#0F172A] dark:text-white">Workspace Playbooks & Offer Docs ({entries.length})</h2>
          <button type="button" onClick={() => onNavigate('knowledge')} className="text-xs font-medium text-[#2671F9] hover:underline">
            Manage All
          </button>
        </div>
        <div className={ui.tableDivider}>
          {entries.slice(0, 6).map((e) => (
            <div key={e.id} className="py-3 flex items-start justify-between gap-4 text-xs">
              <div>
                <div className="font-semibold text-[#0F172A] dark:text-white">{e.title}</div>
                <p className="text-[#575353] dark:text-slate-400 mt-0.5 line-clamp-2">{e.content}</p>
              </div>
              <span className="font-mono text-[11px] text-[#2671F9] shrink-0 capitalize">
                {e.category.replace(/_/g, ' ')}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Auto-Learned Rules */}
      <div className={`${ui.card} p-5 space-y-3`}>
        <h2 className="text-sm font-semibold text-[#0F172A] dark:text-white">
          Auto-Learned Copywriting Rules ({insights.filter((i) => i.is_active).length} active)
        </h2>
        {insights.length === 0 ? (
          <p className="py-6 text-center text-xs text-[#575353] dark:text-slate-400">
            No auto-learned rules yet. Collect replies/bounces or click "Run Auto-Learn Cycle".
          </p>
        ) : (
          <div className={ui.tableDivider}>
            {insights.map((ins) => (
              <div key={ins.id} className="py-3 text-xs space-y-1">
                <div className="flex items-center gap-2 font-mono text-[11px]">
                  <span className="text-[#2671F9] uppercase">{ins.insight_type.replace(/_/g, ' ')}</span>
                  <span className="text-[#575353] dark:text-slate-500">· Scope: {ins.framework_code}</span>
                </div>
                <div className="font-semibold text-[#0F172A] dark:text-white">{ins.title}</div>
                <p className="text-[#575353] dark:text-slate-300">{ins.rule_text}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// 5. Subscription & Workspace Limits
export function SubscriptionPage({
  user,
  overview,
  onNavigate,
}: {
  user: SafeUser;
  overview: OverviewResponse | null;
  onNavigate: (page: PageKey) => void;
}) {
  const [sub, setSub] = useState<{
    plan_tier: string;
    status: string;
    monthly_price_cents: number;
    lead_limit: number;
    mailbox_limit: number;
    daily_email_limit: number;
  } | null>(null);

  useEffect(() => {
    apiFetch<{ subscription?: typeof sub }>('/api/account/profile')
      .then((res) => {
        if (res.subscription) setSub(res.subscription);
      })
      .catch(() => {});
  }, [user.organization_id]);

  const k = overview?.kpis;
  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader
        title="Subscription & Workspace Usage"
        description={`Billing tier and active resource consumption for ${user.organization_name}.`}
      />

      <div className={`${ui.card} p-6 space-y-5`}>
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#E5E8EA] dark:border-slate-800">
          <div>
            <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-md bg-[#E0F7EB] dark:bg-emerald-950/50 text-[#0F766E] dark:text-emerald-300 text-xs font-medium mb-2 uppercase">
              {sub?.status || 'active'} · {sub?.plan_tier || 'byok_preview'} Tier
            </div>
            <h2 className="text-lg font-bold text-[#0F172A] dark:text-white font-display">{user.organization_name}</h2>
            <p className="text-xs text-[#575353] dark:text-slate-400 mt-0.5">
              Plan quotas: up to {sub?.lead_limit ?? 500} leads · {sub?.mailbox_limit ?? 5} mailboxes ·{' '}
              {sub?.daily_email_limit ?? 150} daily emails ({((sub?.monthly_price_cents ?? 0) / 100).toFixed(2)} USD/mo).
            </p>
          </div>
          <button type="button" onClick={() => onNavigate('settings')} className={ui.btnSecondary}>
            <KeyRound className="w-3.5 h-3.5 text-[#2671F9]" />
            <span>Manage Gemini Keys</span>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
          <div className={`${ui.subtleCard} p-4`}>
            <div className="text-[#575353] dark:text-slate-400">Stored Leads</div>
            <div className="text-xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-white mt-1">
              {k?.totalLeads ?? 0}
            </div>
          </div>
          <div className={`${ui.subtleCard} p-4`}>
            <div className="text-[#575353] dark:text-slate-400">Mailboxes</div>
            <div className="text-xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-white mt-1">
              {k?.totalMailboxes ?? 0}
            </div>
          </div>
          <div className={`${ui.subtleCard} p-4`}>
            <div className="text-[#575353] dark:text-slate-400">Campaigns</div>
            <div className="text-xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-white mt-1">
              {k?.totalCampaigns ?? 0}
            </div>
          </div>
          <div className={`${ui.subtleCard} p-4`}>
            <div className="text-[#575353] dark:text-slate-400">Gemini Calls (7d)</div>
            <div className="text-xl font-bold font-mono tabular-nums text-[#2671F9] mt-1">
              {overview?.aiUsageToday?.total7d ?? 0}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// 6. Help & Support Center
export function HelpSupportPage({ user, onNavigate }: { user: SafeUser; onNavigate: (page: PageKey) => void }) {
  const [subject, setSubject] = useState('Deliverability & Mailbox Setup');
  const [message, setMessage] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const submitSupport = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    setStatus(null);
    try {
      const res = await apiFetch<{ ticketId: string }>('/api/public/contact', {
        method: 'POST',
        body: JSON.stringify({
          name: user.full_name,
          email: user.email,
          company: user.organization_name,
          subject,
          message,
        }),
      });
      setStatus(`Support ticket ${res.ticketId} submitted.`);
      setMessage('');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <PageHeader
        title="Help & Support"
        description="Quick setup guides for Gmail App Passwords, SpaceMail, Multi-Gemini API keys, and direct workspace support."
      />

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
        <div className={`${ui.card} p-5 space-y-2.5`}>
          <Mail className="w-5 h-5 text-[#2671F9]" />
          <h2 className="text-sm font-semibold text-[#0F172A] dark:text-white">Personal Gmail & SpaceMail</h2>
          <p className="text-[#575353] dark:text-slate-400 leading-relaxed">
            For personal Gmail, enable 2-Step Verification and generate a 16-character Google App Password. Keep daily volume around 15–30/day during warm-up.
          </p>
          <button type="button" onClick={() => onNavigate('mailboxes')} className="text-[#2671F9] font-medium hover:underline">
            Open Mailboxes →
          </button>
        </div>

        <div className={`${ui.card} p-5 space-y-2.5`}>
          <KeyRound className="w-5 h-5 text-[#3DC8E3]" />
          <h2 className="text-sm font-semibold text-[#0F172A] dark:text-white">Multi-Gemini Key Pools</h2>
          <p className="text-[#575353] dark:text-slate-400 leading-relaxed">
            Add keys from multiple Google Cloud Projects under Settings → Gemini API Key Management to distribute quota and avoid 429 bottlenecks.
          </p>
          <button type="button" onClick={() => onNavigate('settings')} className="text-[#2671F9] font-medium hover:underline">
            Open API Key Settings →
          </button>
        </div>

        <div className={`${ui.card} p-5 space-y-2.5`}>
          <CheckCircle2 className="w-5 h-5 text-[#5554D4]" />
          <h2 className="text-sm font-semibold text-[#0F172A] dark:text-white">Discord Reply Alerts</h2>
          <p className="text-[#575353] dark:text-slate-400 leading-relaxed">
            Paste your Discord Webhook URL in Integrations and click "Test Discord" to verify real-time prospect reply notifications.
          </p>
          <button type="button" onClick={() => onNavigate('integrations')} className="text-[#2671F9] font-medium hover:underline">
            Open Integrations →
          </button>
        </div>
      </div>

      <form onSubmit={submitSupport} className={`${ui.card} p-6 space-y-4 text-xs`}>
        <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A] dark:text-white">
          <HelpCircle className="w-4 h-4 text-[#2671F9]" />
          <span>Contact Support Team</span>
        </div>
        <div>
          <label className="block text-[#575353] dark:text-slate-400 mb-1">Topic</label>
          <select value={subject} onChange={(e) => setSubject(e.target.value)} className={ui.input}>
            <option value="Deliverability & Mailbox Setup">Deliverability & Mailbox Setup</option>
            <option value="Gemini API Key Rotation">Gemini API Key Rotation</option>
            <option value="Firecrawl Prospect Research">Firecrawl Prospect Research</option>
            <option value="Account & Billing">Account & Billing</option>
          </select>
        </div>
        <div>
          <label className="block text-[#575353] dark:text-slate-400 mb-1">How can we help?</label>
          <textarea
            required
            rows={4}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Describe your setup question or issue..."
            className={ui.input}
          />
        </div>
        {status && (
          <div className="px-3.5 py-2 rounded-lg bg-[#E0F7EB] dark:bg-emerald-950/30 text-[#0F766E] dark:text-emerald-300">
            {status}
          </div>
        )}
        <div className="flex justify-end">
          <button type="submit" disabled={sending} className={ui.btnPrimary}>
            <Send className="w-3.5 h-3.5" />
            <span>{sending ? 'Sending...' : 'Submit Support Request'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
