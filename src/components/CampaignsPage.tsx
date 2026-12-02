import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronRight,
  Copy,
  FileEdit,
  Pause,
  Play,
  Plus,
  Send,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type {
  Campaign,
  CampaignLeadDetail,
  EmailSequenceStep,
  EmailVariation,
  Lead,
  SafeMailbox,
  ScheduledEmail,
} from '../types.ts';
import { EmptyState, PageHeader, ui } from './ui/Primitives.tsx';

interface CampaignsPageProps {
  refreshSignal: number;
}

const SERVICE_OPTIONS = [
  'AI Receptionist',
  '24/7 AI Call Handling',
  'Website Chat Assistants',
  'Automated Appointment Booking',
  'Business Workflow Automation',
  'Lead Follow-up Automation',
];

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function CampaignsPage({ refreshSignal }: CampaignsPageProps) {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [mailboxes, setMailboxes] = useState<SafeMailbox[]>([]);
  const [allLeads, setAllLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [selectedCampaignId, setSelectedCampaignId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<'leads' | 'sequence' | 'queue'>('leads');
  const [detailData, setDetailData] = useState<{
    campaign: Campaign;
    sequences: EmailSequenceStep[];
    campaignLeads: CampaignLeadDetail[];
    scheduledEmails: ScheduledEmail[];
  } | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const [newAudience, setNewAudience] = useState('Local HVAC & Plumbing owners in US/UK');
  const [newServices, setNewServices] = useState<string[]>([
    'AI Receptionist',
    '24/7 AI Call Handling',
    'Automated Appointment Booking',
  ]);
  const [newDailyLimit, setNewDailyLimit] = useState(40);
  const [newTimezone, setNewTimezone] = useState('America/New_York');
  const [newStartTime, setNewStartTime] = useState('08:30');
  const [newEndTime, setNewEndTime] = useState('17:00');
  const [newSendingDays, setNewSendingDays] = useState<string[]>(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
  const [newMailboxIds, setNewMailboxIds] = useState<string[]>([]);
  const [newTrackOpens, setNewTrackOpens] = useState(false);
  const [newAbMode, setNewAbMode] = useState<'auto_ai_decide' | 'ab_split_rotate'>('auto_ai_decide');

  const [showEnrollModal, setShowEnrollModal] = useState(false);
  const [enrollLeadIds, setEnrollLeadIds] = useState<string[]>([]);

  const [inspectLead, setInspectLead] = useState<CampaignLeadDetail | null>(null);
  const [inspectStep, setInspectStep] = useState(1);
  const [generatingCopy, setGeneratingCopy] = useState(false);
  const [generatingMode, setGeneratingMode] = useState<'quick' | 'variations' | null>(null);
  const [showManualDraftForm, setShowManualDraftForm] = useState(false);
  const [manualSubject, setManualSubject] = useState('');
  const [manualBody, setManualBody] = useState('');
  const [manualVariant, setManualVariant] = useState<'A' | 'B' | 'C'>('A');
  const [savingManualDraft, setSavingManualDraft] = useState(false);
  const [editingVar, setEditingVar] = useState<EmailVariation | null>(null);
  const [editSubj, setEditSubj] = useState('');
  const [editBody, setEditBody] = useState('');
  const [copiedVarId, setCopiedVarId] = useState<string | null>(null);

  const loadList = async () => {
    setLoading(true);
    try {
      const [cRes, mRes, lRes] = await Promise.all([
        apiFetch<{ campaigns: Campaign[] }>('/api/campaigns'),
        apiFetch<{ mailboxes: SafeMailbox[] }>('/api/mailboxes'),
        apiFetch<{ leads: Lead[] }>('/api/leads'),
      ]);
      setCampaigns(cRes.campaigns);
      setMailboxes(mRes.mailboxes);
      setAllLeads(lRes.leads);
      if (cRes.campaigns.length > 0 && !selectedCampaignId) {
        setSelectedCampaignId(cRes.campaigns[0].id);
      }
      if (mRes.mailboxes.length > 0 && newMailboxIds.length === 0) {
        setNewMailboxIds(mRes.mailboxes.filter((m) => m.is_enabled).map((m) => m.id));
      }
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to load campaigns.' });
    } finally {
      setLoading(false);
    }
  };

  const loadDetail = async (id: string) => {
    try {
      const res = await apiFetch<{
        campaign: Campaign;
        sequences: EmailSequenceStep[];
        campaignLeads: CampaignLeadDetail[];
        scheduledEmails: ScheduledEmail[];
      }>(`/api/campaigns/${id}`);
      setDetailData(res);
      if (inspectLead) {
        const refreshed = res.campaignLeads.find((cl) => cl.id === inspectLead.id);
        if (refreshed) setInspectLead(refreshed);
      }
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to load campaign details.' });
    }
  };

  useEffect(() => {
    loadList();
    if (selectedCampaignId) loadDetail(selectedCampaignId);
  }, [refreshSignal]);

  useEffect(() => {
    if (selectedCampaignId) loadDetail(selectedCampaignId);
  }, [selectedCampaignId]);

  const handleCreateCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ campaign: Campaign }>('/api/campaigns', {
        method: 'POST',
        body: JSON.stringify({
          name: newName,
          target_audience: newAudience,
          selected_services: newServices,
          daily_limit: newDailyLimit,
          timezone: newTimezone,
          start_time: newStartTime,
          end_time: newEndTime,
          sending_days: newSendingDays,
          mailbox_ids: newMailboxIds,
          track_opens: newTrackOpens,
          ab_testing_mode: newAbMode,
        }),
      });
      setShowCreate(false);
      setNewName('');
      await loadList();
      setSelectedCampaignId(res.campaign.id);
      setBanner({ type: 'ok', text: `Campaign "${res.campaign.name}" created with 4-step sequence.` });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to create campaign.' });
    }
  };

  const setCampaignStatus = async (id: string, status: Campaign['status']) => {
    try {
      await apiFetch(`/api/campaigns/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await loadList();
      if (selectedCampaignId === id) await loadDetail(id);
      setBanner({
        type: 'ok',
        text:
          status === 'active'
            ? 'Campaign activated. Autonomous copywriting and sending engine scheduled.'
            : `Campaign status updated to ${status}.`,
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Status update failed.' });
    }
  };

  const handleDeleteCampaign = async (id: string) => {
    await apiFetch(`/api/campaigns/${id}`, { method: 'DELETE' });
    if (selectedCampaignId === id) {
      setSelectedCampaignId(null);
      setDetailData(null);
    }
    await loadList();
  };

  const handleSaveSequences = async () => {
    if (!detailData) return;
    try {
      await apiFetch(`/api/campaigns/${detailData.campaign.id}/sequences`, {
        method: 'PUT',
        body: JSON.stringify({ sequences: detailData.sequences }),
      });
      setBanner({ type: 'ok', text: '4-step sequence configuration saved.' });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to save sequence.' });
    }
  };

  const handleEnrollLeads = async () => {
    if (!detailData || enrollLeadIds.length === 0) return;
    try {
      const res = await apiFetch<{ added: number }>(`/api/campaigns/${detailData.campaign.id}/leads`, {
        method: 'POST',
        body: JSON.stringify({ leadIds: enrollLeadIds }),
      });
      setShowEnrollModal(false);
      setEnrollLeadIds([]);
      await loadDetail(detailData.campaign.id);
      await loadList();
      setBanner({ type: 'ok', text: `Enrolled ${res.added} lead(s) into campaign.` });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to enroll leads.' });
    }
  };

  const handleGenerateVariations = async (
    campLeadId: string,
    step: number,
    mode: 'quick' | 'variations' = 'variations'
  ) => {
    if (!detailData) return;
    setGeneratingCopy(true);
    setGeneratingMode(mode);
    setBanner(null);
    try {
      await apiFetch(`/api/campaigns/${detailData.campaign.id}/leads/${campLeadId}/generate`, {
        method: 'POST',
        body: JSON.stringify({ stepNumber: step, mode }),
      });
      await loadDetail(detailData.campaign.id);
      setBanner({
        type: 'ok',
        text:
          mode === 'quick'
            ? `Generated quick email draft for Step ${step} (1 credit).`
            : `Generated & QC-scored 3 email variations for Step ${step}.`,
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Copy generation failed.' });
    } finally {
      setGeneratingCopy(false);
      setGeneratingMode(null);
    }
  };

  const handleSaveManualDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailData || !inspectLead) return;
    setSavingManualDraft(true);
    setBanner(null);
    try {
      await apiFetch(`/api/campaigns/${detailData.campaign.id}/leads/${inspectLead.id}/manual-draft`, {
        method: 'POST',
        body: JSON.stringify({
          stepNumber: inspectStep,
          subject: manualSubject,
          body: manualBody,
          variantCode: manualVariant,
        }),
      });
      setShowManualDraftForm(false);
      setManualSubject('');
      setManualBody('');
      await loadDetail(detailData.campaign.id);
      setBanner({
        type: 'ok',
        text: `Saved manual draft for Step ${inspectStep} (0 AI credits used).`,
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to save manual draft.' });
    } finally {
      setSavingManualDraft(false);
    }
  };

  const handleSelectVariation = async (variationId: string, customSubject?: string, customBody?: string) => {
    if (!detailData) return;
    try {
      await apiFetch(`/api/variations/${variationId}/select`, {
        method: 'POST',
        body: JSON.stringify({ subject: customSubject, body: customBody }),
      });
      setEditingVar(null);
      await loadDetail(detailData.campaign.id);
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to select variation.' });
    }
  };

  const handleToggleAbMode = async (mode: 'auto_ai_decide' | 'ab_split_rotate') => {
    if (!detailData) return;
    try {
      await apiFetch(`/api/campaigns/${detailData.campaign.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ ab_testing_mode: mode }),
      });
      await loadDetail(detailData.campaign.id);
      await loadList();
      setBanner({
        type: 'ok',
        text:
          mode === 'auto_ai_decide'
            ? 'A/B Engine set to AI Auto-Decide per Prospect Research.'
            : 'A/B Engine set to Even Split Rotation (Variant A / B / C).',
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to update A/B testing mode.' });
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Outreach Campaigns"
        description="4-step AI sequences with recipient-local IANA timezone windows and multi-mailbox rotation."
        actions={
          <button type="button" onClick={() => setShowCreate(true)} className={ui.btnPrimary}>
            <Plus className="w-3.5 h-3.5" />
            <span>New Campaign</span>
          </button>
        }
      />

      {banner && (
        <div
          className={`text-xs px-4 py-2.5 rounded-lg border flex items-center justify-between ${
            banner.type === 'ok'
              ? 'bg-[#E0F7EB] border-[#0F766E]/25 text-[#0F766E] dark:bg-emerald-950/30 dark:border-emerald-500/30 dark:text-emerald-300'
              : 'bg-rose-50 border-rose-200 text-rose-700 dark:bg-rose-950/30 dark:border-rose-500/30 dark:text-rose-300'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="opacity-70 hover:opacity-100">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Campaign Selector Table */}
      <div className={`${ui.card} overflow-hidden`}>
        {loading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="h-10 bg-[#F7F7F7] dark:bg-slate-900/70 rounded animate-pulse" />
            ))}
          </div>
        ) : campaigns.length === 0 ? (
          <EmptyState
            icon={Send}
            title="No campaigns yet"
            description="Create your first autonomous outreach campaign and enroll researched leads."
            actionLabel="Create First Campaign"
            onAction={() => setShowCreate(true)}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className={ui.tableHeader}>
                  <th className="py-3 px-4 font-medium">Campaign</th>
                  <th className="py-3 px-3 font-medium">Status</th>
                  <th className="py-3 px-3 font-medium text-right">Leads</th>
                  <th className="py-3 px-3 font-medium text-right">Sent</th>
                  <th className="py-3 px-3 font-medium text-right">Replies</th>
                  <th className="py-3 px-3 font-medium">Window</th>
                  <th className="py-3 px-4 font-medium text-right">Controls</th>
                </tr>
              </thead>
              <tbody className={ui.tableDivider}>
                {campaigns.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => setSelectedCampaignId(c.id)}
                    className={`cursor-pointer transition-colors ${
                      selectedCampaignId === c.id
                        ? 'bg-[#2671F9]/[0.07] dark:bg-blue-950/25'
                        : 'hover:bg-[#F7F7F7] dark:hover:bg-slate-900/40'
                    }`}
                  >
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#0F172A] dark:text-white flex items-center gap-1.5">
                        <span>{c.name}</span>
                        <ChevronRight className="w-3.5 h-3.5 text-[#575353] dark:text-slate-500" />
                      </div>
                      <div className="text-[#575353] dark:text-slate-500 mt-0.5 truncate max-w-xs">
                        {c.selected_services.join(' · ')}
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <span
                        className={`capitalize font-semibold ${
                          c.status === 'active'
                            ? 'text-[#0F766E] dark:text-emerald-400'
                            : c.status === 'paused'
                            ? 'text-[#FEA00A]'
                            : c.status === 'stopped'
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-[#575353] dark:text-slate-400'
                        }`}
                      >
                        {c.status}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-[#0F172A] dark:text-slate-300">
                      {c.leads_count ?? 0}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-[#0F172A] dark:text-slate-300">
                      {c.sent_count ?? 0}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-[#0F766E] dark:text-emerald-400">
                      {c.replies_count ?? 0}
                    </td>
                    <td className="py-3 px-3 text-[#575353] dark:text-slate-400 font-mono text-[11px]">
                      {c.start_time}–{c.end_time} · {c.daily_limit}/day
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                      <div className="inline-flex items-center gap-2">
                        {c.status !== 'active' && c.status !== 'stopped' && (
                          <button
                            type="button"
                            onClick={() => setCampaignStatus(c.id, 'active')}
                            className="px-2.5 py-1 bg-[#E0F7EB] dark:bg-emerald-600/20 text-[#0F766E] dark:text-emerald-300 rounded text-[11px] font-medium inline-flex items-center gap-1"
                          >
                            <Play className="w-3 h-3" />
                            <span>{c.status === 'paused' ? 'Resume' : 'Launch'}</span>
                          </button>
                        )}
                        {c.status === 'active' && (
                          <button
                            type="button"
                            onClick={() => setCampaignStatus(c.id, 'paused')}
                            className="px-2.5 py-1 bg-[#FEA00A]/15 text-[#B45309] dark:text-amber-300 rounded text-[11px] font-medium inline-flex items-center gap-1"
                          >
                            <Pause className="w-3 h-3" />
                            <span>Pause</span>
                          </button>
                        )}
                        {c.status !== 'stopped' && (
                          <button
                            type="button"
                            onClick={() => setCampaignStatus(c.id, 'stopped')}
                            className="px-2 py-1 text-[#575353] dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
                            title="Stop Campaign"
                          >
                            <Square className="w-3 h-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteCampaign(c.id)}
                          className="px-2 py-1 text-[#575353] dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-400"
                          title="Delete Campaign"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Selected Campaign Workspace */}
      {detailData && (
        <div className={`${ui.card} p-5 space-y-5`}>
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#E5E8EA] dark:border-slate-800/80">
            <div>
              <h2 className="text-base font-semibold text-[#0F172A] dark:text-white font-display">
                {detailData.campaign.name}
              </h2>
              <p className="text-xs text-[#575353] dark:text-slate-400 mt-0.5">
                {detailData.campaign.target_audience} · Sending {detailData.campaign.sending_days.join(', ')} (
                {detailData.campaign.start_time}–{detailData.campaign.end_time})
              </p>
              <div className="mt-2 flex items-center gap-3 text-xs">
                <span className="text-[#575353] dark:text-slate-400">A/B Decision Engine:</span>
                <button
                  type="button"
                  onClick={() => handleToggleAbMode('auto_ai_decide')}
                  className={`font-medium whitespace-nowrap ${
                    detailData.campaign.ab_testing_mode === 'auto_ai_decide'
                      ? 'text-[#2671F9] underline'
                      : 'text-[#575353] dark:text-slate-500 hover:text-[#0F172A] dark:hover:text-slate-300'
                  }`}
                >
                  AI Auto-Decide per Prospect
                </button>
                <span className="text-[#575353]/40 dark:text-slate-700" aria-hidden="true">
                  ·
                </span>
                <button
                  type="button"
                  onClick={() => handleToggleAbMode('ab_split_rotate')}
                  className={`font-medium whitespace-nowrap ${
                    detailData.campaign.ab_testing_mode === 'ab_split_rotate'
                      ? 'text-[#2671F9] underline'
                      : 'text-[#575353] dark:text-slate-500 hover:text-[#0F172A] dark:hover:text-slate-300'
                  }`}
                >
                  Even A/B/C Split Rotation
                </button>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1 p-1 bg-[#F7F7F7] dark:bg-[#060913] border border-[#E5E8EA] dark:border-slate-800 rounded-lg">
                {[
                  { id: 'leads', label: `Enrolled Leads (${detailData.campaignLeads.length})` },
                  { id: 'sequence', label: '4-Step Sequence' },
                  { id: 'queue', label: `Send Queue (${detailData.scheduledEmails.length})` },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setDetailTab(t.id as typeof detailTab)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      detailTab === t.id
                        ? 'bg-[#2671F9] text-white'
                        : 'text-[#575353] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-slate-200'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <button type="button" onClick={() => setShowEnrollModal(true)} className={ui.btnPrimary}>
                + Enroll Leads
              </button>
            </div>
          </div>

          {detailTab === 'leads' && (
            <div className="overflow-x-auto">
              {detailData.campaignLeads.length === 0 ? (
                <div className="py-10 text-center text-xs text-[#575353] dark:text-slate-400">
                  No leads enrolled in this campaign yet. Click "+ Enroll Leads" to add prospects.
                </div>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className={ui.tableHeader}>
                      <th className="py-2.5 px-3 font-medium">Prospect</th>
                      <th className="py-2.5 px-3 font-medium">Step</th>
                      <th className="py-2.5 px-3 font-medium">Status</th>
                      <th className="py-2.5 px-3 font-medium">AI Variations</th>
                      <th className="py-2.5 px-3 font-medium">Next Send (UTC)</th>
                      <th className="py-2.5 px-3 font-medium text-right">Copywriting</th>
                    </tr>
                  </thead>
                  <tbody className={ui.tableDivider}>
                    {detailData.campaignLeads.map((cl) => (
                      <tr key={cl.id} className={ui.rowHover}>
                        <td className="py-2.5 px-3">
                          <div className="text-[#0F172A] dark:text-slate-200 font-semibold">
                            {cl.lead?.company_name || cl.lead?.email || 'Unknown'}
                          </div>
                          <div className="text-[#575353] dark:text-slate-500 font-mono text-[11px]">
                            {cl.lead?.email}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-[#0F172A] dark:text-slate-300">
                          Step {cl.current_step} / 4
                        </td>
                        <td className="py-2.5 px-3 capitalize text-[#575353] dark:text-slate-300">
                          {cl.status.replace(/_/g, ' ')}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-[#575353] dark:text-slate-400">
                          {cl.variations.length} drafts stored
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-[#575353] dark:text-slate-400 text-[11px]">
                          {cl.next_send_at ? new Date(cl.next_send_at).toLocaleString() : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setInspectLead(cl);
                              setInspectStep(cl.current_step || 1);
                            }}
                            className="text-[#2671F9] hover:underline font-medium inline-flex items-center gap-1"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>Inspect 3 Variations</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {detailTab === 'sequence' && (
            <div className="space-y-4">
              {detailData.sequences.map((step, idx) => (
                <div key={step.step_number} className={`${ui.subtleCard} p-4 space-y-3 text-xs`}>
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[#0F172A] dark:text-white">
                      Email {step.step_number}{' '}
                      {step.step_number === 1
                        ? '(Initial Personalized Outreach)'
                        : `(Follow-up #${step.step_number - 1})`}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="text-[#575353] dark:text-slate-400">Delay after previous step (days):</span>
                      <input
                        type="number"
                        min={0}
                        max={30}
                        disabled={step.step_number === 1}
                        value={step.delay_days}
                        onChange={(e) => {
                          const next = [...detailData.sequences];
                          next[idx] = { ...step, delay_days: Number(e.target.value) };
                          setDetailData({ ...detailData, sequences: next });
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
                          const next = [...detailData.sequences];
                          next[idx] = { ...step, subject_guidance: e.target.value };
                          setDetailData({ ...detailData, sequences: next });
                        }}
                        className={ui.input}
                      />
                    </div>
                    <div>
                      <label className="block text-[#575353] dark:text-slate-400 mb-1">AI Messaging Angle Guidance</label>
                      <input
                        value={step.angle_guidance}
                        onChange={(e) => {
                          const next = [...detailData.sequences];
                          next[idx] = { ...step, angle_guidance: e.target.value };
                          setDetailData({ ...detailData, sequences: next });
                        }}
                        className={ui.input}
                      />
                    </div>
                  </div>
                </div>
              ))}
              <div className="flex justify-end">
                <button type="button" onClick={handleSaveSequences} className={ui.btnPrimary}>
                  Save 4-Step Sequence
                </button>
              </div>
            </div>
          )}

          {detailTab === 'queue' && (
            <div className="overflow-x-auto">
              {detailData.scheduledEmails.length === 0 ? (
                <div className="py-10 text-center text-xs text-[#575353] dark:text-slate-400">
                  No scheduled emails queued yet. Launch the campaign to generate copy and enqueue sends.
                </div>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className={ui.tableHeader}>
                      <th className="py-2.5 px-3 font-medium">Step</th>
                      <th className="py-2.5 px-3 font-medium">Subject</th>
                      <th className="py-2.5 px-3 font-medium">Scheduled (UTC)</th>
                      <th className="py-2.5 px-3 font-medium">Status</th>
                      <th className="py-2.5 px-3 font-medium">Retries / Error</th>
                    </tr>
                  </thead>
                  <tbody className={ui.tableDivider}>
                    {detailData.scheduledEmails.map((se) => (
                      <tr key={se.id}>
                        <td className="py-2.5 px-3 font-mono">
                          Step {se.step_number} · Var {se.variant_code || 'A'}
                        </td>
                        <td className="py-2.5 px-3 text-[#0F172A] dark:text-slate-200 max-w-xs truncate">
                          {se.subject}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-[#575353] dark:text-slate-400 text-[11px]">
                          {new Date(se.scheduled_for_utc).toLocaleString()}
                        </td>
                        <td className="py-2.5 px-3 capitalize font-medium">
                          <span
                            className={
                              se.status === 'sent'
                                ? 'text-[#0F766E] dark:text-emerald-400'
                                : se.status === 'failed'
                                ? 'text-rose-600 dark:text-rose-400'
                                : se.status === 'cancelled'
                                ? 'text-[#575353] dark:text-slate-500'
                                : 'text-[#2671F9]'
                            }
                          >
                            {se.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-[#575353] dark:text-slate-400 max-w-xs truncate">
                          {se.last_error || (se.retry_count > 0 ? `${se.retry_count} retries` : '—')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </div>
      )}

      {/* Create Campaign Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
          <div className={`${ui.card} w-full max-w-2xl p-6 max-h-[90vh] overflow-y-auto`}>
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-base font-semibold text-[#0F172A] dark:text-white font-display">
                Create Outreach Campaign
              </h2>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="text-[#575353] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateCampaign} className="space-y-4 text-xs">
              <div>
                <label className="block text-[#575353] dark:text-slate-400 mb-1">Campaign Name *</label>
                <input
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="US HVAC After-Hours AI Receptionist Q4"
                  className={ui.input}
                />
              </div>
              <div>
                <label className="block text-[#575353] dark:text-slate-400 mb-1">Target Audience</label>
                <input value={newAudience} onChange={(e) => setNewAudience(e.target.value)} className={ui.input} />
              </div>
              <div>
                <label className="block text-[#575353] dark:text-slate-400 mb-1.5">
                  Core Services / Offers to Reference
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {SERVICE_OPTIONS.map((svc) => (
                    <label
                      key={svc}
                      className="flex items-center gap-2 text-[#0F172A] dark:text-slate-300 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={newServices.includes(svc)}
                        onChange={() =>
                          setNewServices((prev) =>
                            prev.includes(svc) ? prev.filter((x) => x !== svc) : [...prev, svc]
                          )
                        }
                      />
                      <span>{svc}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[#575353] dark:text-slate-400 mb-1">Daily Limit</label>
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    value={newDailyLimit}
                    onChange={(e) => setNewDailyLimit(Number(e.target.value))}
                    className={`${ui.input} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-[#575353] dark:text-slate-400 mb-1">Start (Local)</label>
                  <input
                    type="time"
                    value={newStartTime}
                    onChange={(e) => setNewStartTime(e.target.value)}
                    className={`${ui.input} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-[#575353] dark:text-slate-400 mb-1">End (Local)</label>
                  <input
                    type="time"
                    value={newEndTime}
                    onChange={(e) => setNewEndTime(e.target.value)}
                    className={`${ui.input} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-[#575353] dark:text-slate-400 mb-1">Default Timezone</label>
                  <select value={newTimezone} onChange={(e) => setNewTimezone(e.target.value)} className={ui.input}>
                    <option value="America/New_York">America/New_York</option>
                    <option value="America/Chicago">America/Chicago</option>
                    <option value="America/Denver">America/Denver</option>
                    <option value="America/Los_Angeles">America/Los_Angeles</option>
                    <option value="Europe/London">Europe/London</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-[#575353] dark:text-slate-400 mb-1.5">Sending Days</label>
                <div className="flex flex-wrap gap-2">
                  {WEEKDAYS.map((day) => (
                    <button
                      type="button"
                      key={day}
                      onClick={() =>
                        setNewSendingDays((prev) =>
                          prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
                        )
                      }
                      className={`px-3 py-1.5 rounded-md border text-xs font-medium ${
                        newSendingDays.includes(day)
                          ? 'bg-[#2671F9]/10 border-[#2671F9] text-[#2671F9]'
                          : 'bg-[#F7F7F7] dark:bg-[#060913] border-[#E5E8EA] dark:border-slate-800 text-[#575353] dark:text-slate-400'
                      }`}
                    >
                      {day}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-[#575353] dark:text-slate-400 mb-1.5">Assign Sending Mailboxes</label>
                {mailboxes.length === 0 ? (
                  <p className="text-[#FEA00A]">
                    No mailboxes connected yet. You can connect mailboxes in the Mailboxes tab.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {mailboxes.map((mb) => (
                      <label
                        key={mb.id}
                        className="flex items-center gap-2 text-[#0F172A] dark:text-slate-300 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={newMailboxIds.includes(mb.id)}
                          onChange={() =>
                            setNewMailboxIds((prev) =>
                              prev.includes(mb.id) ? prev.filter((x) => x !== mb.id) : [...prev, mb.id]
                            )
                          }
                        />
                        <span className="font-mono">{mb.email}</span>
                        <span className="text-[#575353] dark:text-slate-500">({mb.daily_limit}/day)</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <label className="block text-[#575353] dark:text-slate-400 mb-1">A/B Testing Strategy</label>
                <select
                  value={newAbMode}
                  onChange={(e) => setNewAbMode(e.target.value as 'auto_ai_decide' | 'ab_split_rotate')}
                  className={ui.input}
                >
                  <option value="auto_ai_decide">
                    AI Auto-Decide per Prospect (Matches Variant A/B/C to Prospect Research + Learned Rules)
                  </option>
                  <option value="ab_split_rotate">
                    Even A/B/C Split Test (Rotates Variant A, B, and C across leads)
                  </option>
                </select>
              </div>
              <label className="flex items-center gap-2 text-[#0F172A] dark:text-slate-300 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={newTrackOpens}
                  onChange={(e) => setNewTrackOpens(e.target.checked)}
                />
                <span>Enable open tracking pixel (off by default for maximum deliverability)</span>
              </label>

              <div className="flex justify-end gap-3 pt-3">
                <button type="button" onClick={() => setShowCreate(false)} className={ui.btnSecondary}>
                  Cancel
                </button>
                <button type="submit" className={ui.btnPrimary}>
                  Create Campaign
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Enroll Leads Modal */}
      {showEnrollModal && detailData && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
          <div className={`${ui.card} w-full max-w-xl p-6 space-y-4`}>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#0F172A] dark:text-white font-display">
                Enroll Leads into {detailData.campaign.name}
              </h2>
              <button
                type="button"
                onClick={() => setShowEnrollModal(false)}
                className="text-[#575353] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className={`max-h-72 overflow-y-auto ${ui.tableDivider} border border-[#E5E8EA] dark:border-slate-800 rounded-lg`}>
              {allLeads.map((l) => {
                const already = detailData.campaignLeads.some((cl) => cl.lead_id === l.id);
                return (
                  <label
                    key={l.id}
                    className={`flex items-center justify-between px-3 py-2.5 text-xs ${
                      already ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer hover:bg-[#F7F7F7] dark:hover:bg-slate-900/50'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <input
                        type="checkbox"
                        disabled={already}
                        checked={already || enrollLeadIds.includes(l.id)}
                        onChange={() =>
                          setEnrollLeadIds((prev) =>
                            prev.includes(l.id) ? prev.filter((x) => x !== l.id) : [...prev, l.id]
                          )
                        }
                      />
                      <div>
                        <div className="text-[#0F172A] dark:text-slate-200 font-medium">
                          {l.company_name || l.email}
                        </div>
                        <div className="text-[#575353] dark:text-slate-500 font-mono text-[11px]">{l.email}</div>
                      </div>
                    </div>
                    <span className="text-[#575353] dark:text-slate-400 capitalize">
                      {already ? 'Enrolled' : l.research_status}
                    </span>
                  </label>
                );
              })}
            </div>
            <div className="flex justify-end gap-3">
              <button type="button" onClick={() => setShowEnrollModal(false)} className={ui.btnSecondary}>
                Cancel
              </button>
              <button
                type="button"
                disabled={enrollLeadIds.length === 0}
                onClick={handleEnrollLeads}
                className={ui.btnPrimary}
              >
                Enroll {enrollLeadIds.length} Lead(s)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3-Variation AI Copywriter & QC Drawer */}
      {inspectLead && (
        <div className="fixed inset-0 z-50 bg-black/50 flex justify-end">
          <div className="bg-white dark:bg-[#0B101E] border-l border-[#E5E8EA] dark:border-slate-800 w-full max-w-3xl h-full overflow-y-auto p-6 space-y-5">
            <div className="flex items-center justify-between pb-4 border-b border-[#E5E8EA] dark:border-slate-800/80">
              <div>
                <h2 className="text-base font-semibold text-[#0F172A] dark:text-white font-display">
                  AI Copywriting & Quality Control · {inspectLead.lead?.company_name || inspectLead.lead?.email}
                </h2>
                <p className="text-xs text-[#575353] dark:text-slate-400 mt-0.5">
                  3 distinct variations generated per step using prospect research + workspace knowledge base.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectLead(null)}
                className="text-[#575353] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 p-1 bg-[#F7F7F7] dark:bg-[#060913] border border-[#E5E8EA] dark:border-slate-800 rounded-lg">
                {[1, 2, 3, 4].map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setInspectStep(st)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md ${
                      inspectStep === st
                        ? 'bg-[#2671F9] text-white'
                        : 'text-[#575353] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-slate-200'
                    }`}
                  >
                    Step {st}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleGenerateVariations(inspectLead.id, inspectStep, 'quick')}
                  disabled={generatingCopy}
                  className={ui.btnSecondary}
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#2671F9]" />
                  <span>
                    {generatingMode === 'quick' ? 'Generating Quick Draft...' : 'Quick Draft (1 Credit)'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handleGenerateVariations(inspectLead.id, inspectStep, 'variations')}
                  disabled={generatingCopy}
                  className={ui.btnPrimary}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>
                    {generatingMode === 'variations'
                      ? 'Generating 3 Variations...'
                      : 'Generate 3 Variations (2 Credits)'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowManualDraftForm((prev) => !prev)}
                  className={ui.btnSecondary}
                >
                  <FileEdit className="w-3.5 h-3.5" />
                  <span>{showManualDraftForm ? 'Close Manual Editor' : 'Write Manual Email (0 Credits)'}</span>
                </button>
              </div>
            </div>

            {showManualDraftForm && (
              <form onSubmit={handleSaveManualDraft} className={`${ui.subtleCard} p-4 space-y-3 text-xs`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#0F172A] dark:text-white">
                    Manual Email Draft · Step {inspectStep} (Uses 0 AI Credits)
                  </span>
                  <select
                    value={manualVariant}
                    onChange={(e) => setManualVariant(e.target.value as 'A' | 'B' | 'C')}
                    className="bg-white dark:bg-[#0B101E] border border-[#E5E8EA] dark:border-slate-800 rounded px-2 py-1 font-mono"
                  >
                    <option value="A">Variant A</option>
                    <option value="B">Variant B</option>
                    <option value="C">Variant C</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[#575353] dark:text-slate-400 mb-1">Subject *</label>
                  <input
                    required
                    value={manualSubject}
                    onChange={(e) => setManualSubject(e.target.value)}
                    placeholder="Quick question about your dispatch workflow"
                    className={ui.input}
                  />
                </div>
                <div>
                  <label className="block text-[#575353] dark:text-slate-400 mb-1">Email Body *</label>
                  <textarea
                    required
                    rows={5}
                    value={manualBody}
                    onChange={(e) => setManualBody(e.target.value)}
                    placeholder="Write your personalized message directly without AI..."
                    className={`${ui.input} leading-relaxed`}
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowManualDraftForm(false)}
                    className={ui.btnSecondary}
                  >
                    Cancel
                  </button>
                  <button type="submit" disabled={savingManualDraft} className={ui.btnPrimary}>
                    {savingManualDraft ? 'Saving Draft...' : 'Save & Select Manual Draft'}
                  </button>
                </div>
              </form>
            )}

            {(() => {
              const stepVars = inspectLead.variations.filter((v) => v.step_number === inspectStep);
              if (stepVars.length === 0) {
                return (
                  <div className={`${ui.subtleCard} py-12 text-center`}>
                    <p className="text-xs text-[#575353] dark:text-slate-400">
                      No variations or manual drafts stored for Step {inspectStep} yet. Use Quick Draft, Generate 3 Variations, or Write Manual Email above.
                    </p>
                  </div>
                );
              }
              return (
                <div className="space-y-4">
                  {stepVars.map((v) => (
                    <div
                      key={v.id}
                      className={`border rounded-lg p-4 space-y-3 text-xs ${
                        v.is_selected
                          ? 'border-[#2671F9] bg-[#2671F9]/[0.05] dark:bg-blue-950/15'
                          : 'border-[#E5E8EA] dark:border-slate-800/80 bg-[#FAFAFB] dark:bg-[#060913]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E5E8EA] dark:border-slate-800/60">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[#2671F9] font-semibold">
                            Variant {v.variant_code || (v.variation_index === 2 ? 'B' : v.variation_index === 3 ? 'C' : 'A')}
                          </span>
                          <span className="text-[#575353]/40 dark:text-slate-600" aria-hidden="true">
                            ·
                          </span>
                          <span className="font-semibold text-[#0F172A] dark:text-white">{v.angle_name}</span>
                          {v.is_selected && (
                            <span className="text-[#0F766E] dark:text-emerald-400 font-semibold inline-flex items-center gap-1">
                              <Check className="w-3.5 h-3.5" />
                              Selected Winner
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="font-mono tabular-nums text-[#575353] dark:text-slate-400">
                            {v.body.trim() ? v.body.trim().split(/\s+/).length : 0}w
                          </span>
                          <span className="font-mono tabular-nums text-[#2671F9] font-medium">
                            QC: {v.score}/100
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(`Subject: ${v.subject}\n\n${v.body}`);
                              setCopiedVarId(v.id);
                              setTimeout(() => setCopiedVarId(null), 1800);
                            }}
                            className="text-[#575353] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <Copy className="w-3 h-3" />
                            <span>{copiedVarId === v.id ? 'Copied' : 'Copy'}</span>
                          </button>
                          {!v.is_selected && (
                            <button
                              type="button"
                              onClick={() => handleSelectVariation(v.id)}
                              className="text-[#2671F9] hover:underline whitespace-nowrap font-medium"
                            >
                              Use This Variation
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setEditingVar(v);
                              setEditSubj(v.subject);
                              setEditBody(v.body);
                            }}
                            className="text-[#575353] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white whitespace-nowrap"
                          >
                            Edit Copy
                          </button>
                        </div>
                      </div>

                      {editingVar?.id === v.id ? (
                        <div className="space-y-2.5">
                          <input value={editSubj} onChange={(e) => setEditSubj(e.target.value)} className={ui.input} />
                          <textarea
                            rows={6}
                            value={editBody}
                            onChange={(e) => setEditBody(e.target.value)}
                            className={`${ui.input} leading-relaxed`}
                          />
                          <div className="flex justify-end gap-2">
                            <button type="button" onClick={() => setEditingVar(null)} className={ui.btnSecondary}>
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSelectVariation(v.id, editSubj, editBody)}
                              className={ui.btnPrimary}
                            >
                              Save & Select
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="text-[#0F172A] dark:text-slate-200 font-semibold">Subject: {v.subject}</div>
                          <div className="text-[#0F172A] dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                            {v.body}
                          </div>
                          <div className="text-[#575353] dark:text-slate-500 pt-2 border-t border-[#E5E8EA] dark:border-slate-800/50">
                            QC Evaluation: {v.evaluation_notes}
                          </div>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
}
