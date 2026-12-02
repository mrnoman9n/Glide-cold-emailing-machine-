import React, { useEffect, useState } from 'react';
import {
  Building2,
  Check,
  Copy,
  Cpu,
  Database,
  Globe,
  KeyRound,
  Lock,
  Mail,
  Play,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
  User,
  UserPlus,
  Webhook,
  Zap,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type {
  AiUsageMode,
  CrawlerDiagnosticsResponse,
  CustomerAiSettingsResponse,
  SafeGeminiApiKey,
  SafeUser,
  WorkspaceSummary,
} from '../types.ts';
import { PageHeader, ui } from './ui/Primitives.tsx';

interface SettingsPayload {
  settings: {
    default_timezone: string;
    default_daily_limit: number;
    sending_window_start: string;
    sending_window_end: string;
    firecrawlConfigured: boolean;
    discordConfigured: boolean;
    geminiConfigured: boolean;
    encryptionConfigured: boolean;
    database: {
      driver: 'sqlite' | 'supabase';
      supabaseConfigured: boolean;
      supabaseUrl: string;
      message: string;
    };
  };
  teamUsers: Array<{
    id: string;
    email: string;
    full_name: string;
    role: string;
    workspace_role?: string;
    status?: string;
    created_at: string;
  }>;
}

interface AccountProfilePayload {
  user: SafeUser;
  workspaces: WorkspaceSummary[];
  transactionalConfigured: boolean;
}

interface GeminiKeysPayload {
  keys: SafeGeminiApiKey[];
  envKeyConfigured: boolean;
  envKeyId: string;
  envKeyHint: string | null;
  projectMetadataNote: string;
}

export function SettingsPage({
  focusSection = 'all',
  user,
  onUserUpdated,
  onAccountDeleted,
}: {
  focusSection?: 'all' | 'team' | 'integrations';
  user?: SafeUser;
  onUserUpdated?: (user: SafeUser) => void;
  onAccountDeleted?: () => void;
}) {
  const [profileData, setProfileData] = useState<AccountProfilePayload | null>(null);
  const [profileName, setProfileName] = useState(user?.full_name || '');
  const [profileEmail, setProfileEmail] = useState(user?.email || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [resendingVerify, setResendingVerify] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);

  const [newWorkspaceName, setNewWorkspaceName] = useState('');
  const [creatingWorkspace, setCreatingWorkspace] = useState(false);
  const [switchingWorkspaceId, setSwitchingWorkspaceId] = useState<string | null>(null);

  const [data, setData] = useState<SettingsPayload | null>(null);
  const [geminiKeysData, setGeminiKeysData] = useState<GeminiKeysPayload | null>(null);
  const [aiSettingsData, setAiSettingsData] = useState<CustomerAiSettingsResponse | null>(null);
  const [crawlerDiag, setCrawlerDiag] = useState<CrawlerDiagnosticsResponse | null>(null);
  const [savingAiMode, setSavingAiMode] = useState(false);
  const [preferredModelDraft, setPreferredModelDraft] = useState('gemini-4-hydrogen');
  const [crawlerTestProvider, setCrawlerTestProvider] = useState<'auto' | 'crawl4ai' | 'jina' | 'native' | 'firecrawl'>('auto');
  const [testingCrawler, setTestingCrawler] = useState(false);
  const [accessNotice, setAccessNotice] = useState<string | null>(null);

  const [newKeyName, setNewKeyName] = useState('');
  const [newKeySecret, setNewKeySecret] = useState('');
  const [newKeyProject, setNewKeyProject] = useState('');
  const [autoTestKey, setAutoTestKey] = useState(true);
  const [addingKey, setAddingKey] = useState(false);
  const [testingKeyId, setTestingKeyId] = useState<string | null>(null);
  const [editingProjectKeyId, setEditingProjectKeyId] = useState<string | null>(null);
  const [editingProjectValue, setEditingProjectValue] = useState('');
  const [expandedModelsKeyId, setExpandedModelsKeyId] = useState<string | null>(null);

  const [defaultTz, setDefaultTz] = useState('America/New_York');
  const [defaultLimit, setDefaultLimit] = useState(40);
  const [winStart, setWinStart] = useState('08:30');
  const [winEnd, setWinEnd] = useState('17:00');
  const [firecrawlKey, setFirecrawlKey] = useState('');
  const [discordWebhook, setDiscordWebhook] = useState('');
  const [supabaseUrl, setSupabaseUrl] = useState('');
  const [supabaseSecret, setSupabaseSecret] = useState('');

  const [schemaSql, setSchemaSql] = useState('');
  const [showSchema, setShowSchema] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  const [teamName, setTeamName] = useState('');
  const [teamEmail, setTeamEmail] = useState('');
  const [teamPass, setTeamPass] = useState('');
  const [teamRole, setTeamRole] = useState<'member' | 'admin'>('member');

  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadAccount = async () => {
    try {
      const acc = await apiFetch<AccountProfilePayload>('/api/account/profile');
      setProfileData(acc);
      setProfileName(acc.user.full_name);
      setProfileEmail(acc.user.email);
    } catch {
      // handled gracefully
    }
  };

  const loadAiAndCrawler = async () => {
    try {
      const [aiRes, crawlRes] = await Promise.all([
        apiFetch<CustomerAiSettingsResponse>('/api/ai/settings'),
        apiFetch<CrawlerDiagnosticsResponse>('/api/crawler/status'),
      ]);
      setAiSettingsData(aiRes);
      setPreferredModelDraft(aiRes.settings.preferred_model || 'gemini-4-hydrogen');
      setCrawlerDiag(crawlRes);
    } catch {
      // handled gracefully
    }
  };

  const loadAdminSettings = async () => {
    try {
      const [res, keysRes] = await Promise.all([
        apiFetch<SettingsPayload>('/api/settings'),
        apiFetch<GeminiKeysPayload>('/api/gemini-keys'),
      ]);
      setData(res);
      setGeminiKeysData(keysRes);
      setDefaultTz(res.settings.default_timezone);
      setDefaultLimit(res.settings.default_daily_limit);
      setWinStart(res.settings.sending_window_start);
      setWinEnd(res.settings.sending_window_end);
      setSupabaseUrl(res.settings.database.supabaseUrl || '');
      setAccessNotice(null);
    } catch (err) {
      setData(null);
      setGeminiKeysData(null);
      setAccessNotice(err instanceof Error ? err.message : 'Only workspace owners can manage API keys and team roles.');
    }
  };

  const load = async () => {
    await Promise.all([loadAccount(), loadAdminSettings(), loadAiAndCrawler()]);
  };

  useEffect(() => {
    load();
  }, [user?.organization_id]);

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setBanner(null);
    try {
      const res = await apiFetch<{ user: SafeUser; verificationEmailSent?: boolean }>('/api/account/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          full_name: profileName.trim(),
          email: profileEmail.trim(),
        }),
      });
      onUserUpdated?.(res.user);
      await loadAccount();
      setBanner({
        type: 'ok',
        text: res.verificationEmailSent
          ? 'Profile updated. A verification email has been sent to your updated address.'
          : 'Account profile saved.',
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to update profile.' });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleResendVerification = async () => {
    setResendingVerify(true);
    setBanner(null);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>('/api/auth/resend-verification', {
        method: 'POST',
      });
      setBanner({ type: res.ok ? 'ok' : 'err', text: res.message });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Could not send verification email.' });
    } finally {
      setResendingVerify(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setChangingPassword(true);
    setBanner(null);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>('/api/account/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setBanner({ type: 'ok', text: res.message });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to change password.' });
    } finally {
      setChangingPassword(false);
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeletingAccount(true);
    setBanner(null);
    try {
      await apiFetch('/api/account', {
        method: 'DELETE',
        body: JSON.stringify({ password: deletePassword }),
      });
      onAccountDeleted?.();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Account deletion failed.' });
      setDeletingAccount(false);
    }
  };

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWorkspaceName.trim()) return;
    setCreatingWorkspace(true);
    setBanner(null);
    try {
      const res = await apiFetch<{ workspace: WorkspaceSummary }>('/api/workspaces', {
        method: 'POST',
        body: JSON.stringify({ name: newWorkspaceName.trim() }),
      });
      setNewWorkspaceName('');
      await loadAccount();
      setBanner({ type: 'ok', text: `Created workspace "${res.workspace.name}". Click Switch to activate it.` });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to create workspace.' });
    } finally {
      setCreatingWorkspace(false);
    }
  };

  const handleSwitchWorkspace = async (workspaceId: string) => {
    setSwitchingWorkspaceId(workspaceId);
    setBanner(null);
    try {
      const res = await apiFetch<{ user: SafeUser; workspaces: WorkspaceSummary[] }>('/api/workspaces/switch', {
        method: 'POST',
        body: JSON.stringify({ workspaceId }),
      });
      onUserUpdated?.(res.user);
      await load();
      setBanner({ type: 'ok', text: `Switched active workspace to ${res.user.organization_name}.` });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Workspace switch failed.' });
    } finally {
      setSwitchingWorkspaceId(null);
    }
  };

  const handleAddGeminiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKeyName.trim() || !newKeySecret.trim()) return;
    setAddingKey(true);
    setBanner(null);
    try {
      const res = await apiFetch<{
        key: SafeGeminiApiKey;
        testResult?: { ok: boolean; message: string };
      }>('/api/gemini-keys', {
        method: 'POST',
        body: JSON.stringify({
          name: newKeyName.trim(),
          apiKey: newKeySecret.trim(),
          google_cloud_project: newKeyProject.trim(),
          autoTest: autoTestKey,
        }),
      });
      setNewKeyName('');
      setNewKeySecret('');
      setNewKeyProject('');
      await loadAdminSettings();
      if (res.testResult) {
        setBanner({
          type: res.testResult.ok ? 'ok' : 'err',
          text: res.testResult.ok
            ? `Added "${res.key.name}" (${res.key.key_hint}): ${res.testResult.message}`
            : `Saved "${res.key.name}" (${res.key.key_hint}), but test failed: ${res.testResult.message}`,
        });
      } else {
        setBanner({ type: 'ok', text: `Gemini API key "${res.key.name}" saved encrypted.` });
      }
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to add Gemini API key.' });
    } finally {
      setAddingKey(false);
    }
  };

  const handleTestGeminiKey = async (id: string) => {
    setTestingKeyId(id);
    setBanner(null);
    try {
      const res = await apiFetch<{ ok: boolean; message: string; key: SafeGeminiApiKey }>(
        `/api/gemini-keys/${id}/test`,
        { method: 'POST' }
      );
      await loadAdminSettings();
      setBanner({
        type: res.ok ? 'ok' : 'err',
        text: `${res.key?.name || 'Key'}: ${res.message}`,
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Key test failed.' });
    } finally {
      setTestingKeyId(null);
    }
  };

  const handleToggleGeminiKey = async (k: SafeGeminiApiKey) => {
    setBanner(null);
    try {
      await apiFetch(`/api/gemini-keys/${k.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_enabled: !k.is_enabled }),
      });
      await loadAdminSettings();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to toggle key.' });
    }
  };

  const handleSaveProjectLabel = async (id: string) => {
    setBanner(null);
    try {
      await apiFetch(`/api/gemini-keys/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ google_cloud_project: editingProjectValue.trim() }),
      });
      setEditingProjectKeyId(null);
      setEditingProjectValue('');
      await loadAdminSettings();
      setBanner({ type: 'ok', text: 'Updated Google Cloud Project grouping.' });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to update project.' });
    }
  };

  const handleDeleteGeminiKey = async (k: SafeGeminiApiKey) => {
    setBanner(null);
    try {
      await apiFetch(`/api/gemini-keys/${k.id}`, { method: 'DELETE' });
      await loadAdminSettings();
      setBanner({ type: 'ok', text: `Removed Gemini API key "${k.name}".` });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to remove key.' });
    }
  };

  const handleSaveGeneral = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    try {
      await apiFetch('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          default_timezone: defaultTz,
          default_daily_limit: defaultLimit,
          sending_window_start: winStart,
          sending_window_end: winEnd,
          ...(firecrawlKey.trim() ? { firecrawl_api_key: firecrawlKey.trim() } : {}),
          ...(discordWebhook.trim() ? { discord_webhook_url: discordWebhook.trim() } : {}),
        }),
      });
      setFirecrawlKey('');
      setDiscordWebhook('');
      await loadAdminSettings();
      setBanner({ type: 'ok', text: 'Application settings saved and encrypted on server.' });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Save failed.' });
    }
  };

  const handleTestFirecrawl = async () => {
    setBanner(null);
    const res = await apiFetch<{ ok: boolean; message: string }>('/api/settings/test-firecrawl', {
      method: 'POST',
      body: JSON.stringify({ apiKey: firecrawlKey.trim() || undefined }),
    });
    setFirecrawlKey('');
    await loadAdminSettings();
    await loadAiAndCrawler();
    setBanner({ type: res.ok ? 'ok' : 'err', text: res.message });
  };

  const handleUpdateAiMode = async (mode: AiUsageMode, modelOverride?: string) => {
    setSavingAiMode(true);
    setBanner(null);
    try {
      await apiFetch('/api/ai/mode', {
        method: 'PUT',
        body: JSON.stringify({
          ai_mode: mode,
          preferred_model: modelOverride || preferredModelDraft,
        }),
      });
      await Promise.all([loadAiAndCrawler(), loadAdminSettings()]);
      setBanner({
        type: 'ok',
        text:
          mode === 'byok'
            ? 'AI Engine set to BYOK (uses your encrypted Gemini API keys exclusively, 0 GLIDE credits).'
            : 'AI Engine set to GLIDE Managed AI (uses platform key pool + monthly workspace credits).',
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to switch AI mode.' });
    } finally {
      setSavingAiMode(false);
    }
  };

  const handleTestCrawler = async () => {
    setTestingCrawler(true);
    setBanner(null);
    try {
      const res = await apiFetch<{ ok: boolean; provider: string; latencyMs: number; message: string }>(
        '/api/crawler/test',
        {
          method: 'POST',
          body: JSON.stringify({ provider: crawlerTestProvider }),
        }
      );
      await loadAiAndCrawler();
      setBanner({
        type: res.ok ? 'ok' : 'err',
        text: `${res.provider} (${res.latencyMs}ms): ${res.message}`,
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Crawler test failed.' });
    } finally {
      setTestingCrawler(false);
    }
  };

  const handleTestDiscord = async () => {
    setBanner(null);
    const res = await apiFetch<{ sent: boolean; error?: string }>('/api/settings/test-discord', {
      method: 'POST',
      body: JSON.stringify({ webhookUrl: discordWebhook.trim() || undefined }),
    });
    setDiscordWebhook('');
    await loadAdminSettings();
    setBanner({
      type: res.sent ? 'ok' : 'err',
      text: res.sent ? 'Discord test alert delivered.' : res.error || 'Discord webhook test failed.',
    });
  };

  const handleVerifySupabase = async () => {
    setBanner(null);
    const res = await apiFetch<{ connected: boolean; driver: string; message: string }>('/api/settings/supabase', {
      method: 'POST',
      body: JSON.stringify({
        supabaseUrl: supabaseUrl.trim() || undefined,
        supabaseSecretKey: supabaseSecret.trim() || undefined,
      }),
    });
    setSupabaseSecret('');
    await loadAdminSettings();
    setBanner({ type: res.connected ? 'ok' : 'err', text: res.message });
  };

  const handleLoadSchema = async () => {
    if (!schemaSql) {
      const res = await apiFetch<{ sql: string }>('/api/settings/supabase-schema');
      setSchemaSql(res.sql);
    }
    setShowSchema((v) => !v);
  };

  const handleCopySql = () => {
    navigator.clipboard.writeText(schemaSql);
    setCopiedSql(true);
    setTimeout(() => setCopiedSql(false), 2000);
  };

  const handleAddTeamUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    try {
      await apiFetch('/api/team/users', {
        method: 'POST',
        body: JSON.stringify({
          fullName: teamName,
          email: teamEmail,
          password: teamPass,
          role: teamRole,
        }),
      });
      setTeamName('');
      setTeamEmail('');
      setTeamPass('');
      await loadAdminSettings();
      setBanner({ type: 'ok', text: `Team member ${teamEmail} added.` });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to add member.' });
    }
  };

  const keys = geminiKeysData?.keys || [];
  const projectCounts = keys.reduce<Record<string, number>>((acc, k) => {
    const p = k.google_cloud_project.trim().toLowerCase();
    if (p) acc[p] = (acc[p] || 0) + 1;
    return acc;
  }, {});

  const showAccount = focusSection === 'all';
  const showSecurity = focusSection === 'all' && !accessNotice;
  const showGemini = (focusSection === 'all' || focusSection === 'integrations') && !accessNotice;
  const showSupabase = (focusSection === 'all' || focusSection === 'integrations') && !accessNotice;
  const showIntegrations = (focusSection === 'all' || focusSection === 'integrations') && !accessNotice;
  const showTeam = (focusSection === 'all' || focusSection === 'team') && !accessNotice;

  const activeUser = profileData?.user || user;

  return (
    <div className="space-y-6 max-w-5xl">
      <PageHeader
        title={
          focusSection === 'team'
            ? 'Team Members & Access'
            : focusSection === 'integrations'
            ? 'Integrations & AI Connections'
            : 'Settings & Infrastructure'
        }
        description={
          focusSection === 'team'
            ? 'Invite teammates and manage workspace owner and member permissions inside your GLIDE workspace.'
            : focusSection === 'integrations'
            ? 'Connect Multi-Gemini API key pools, Firecrawl web research, Discord reply alerts, and Supabase PostgreSQL.'
            : 'Manage your account profile, workspaces, Multi-Gemini API keys, Supabase PostgreSQL, Firecrawl, Discord webhooks, and team access.'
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

      {showAccount && activeUser && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
          {/* Account Profile & Security */}
          <div className={`${ui.card} p-5 space-y-4`}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A] dark:text-white">
                <User className="w-4 h-4 text-[#2671F9]" />
                <span>Account Profile & Verification</span>
              </div>
              <span
                className={`font-mono text-[11px] font-medium px-2 py-0.5 rounded border ${
                  activeUser.email_verified
                    ? 'bg-[#E0F7EB] border-[#0F766E]/25 text-[#0F766E] dark:bg-emerald-950/30 dark:text-emerald-300'
                    : 'bg-amber-50 border-amber-200 text-amber-700 dark:bg-amber-950/30 dark:border-amber-500/30 dark:text-amber-300'
                }`}
              >
                {activeUser.email_verified ? 'Email Verified' : 'Unverified Email'}
              </span>
            </div>

            <form onSubmit={handleUpdateProfile} className="space-y-3">
              <div>
                <label className="block text-[#575353] dark:text-slate-400 mb-1">Full Name</label>
                <input
                  required
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  className={ui.input}
                />
              </div>
              <div>
                <label className="block text-[#575353] dark:text-slate-400 mb-1">Email Address</label>
                <input
                  type="email"
                  required
                  value={profileEmail}
                  onChange={(e) => setProfileEmail(e.target.value)}
                  className={ui.input}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                {!activeUser.email_verified ? (
                  <button
                    type="button"
                    onClick={handleResendVerification}
                    disabled={resendingVerify}
                    className={ui.btnSecondary}
                  >
                    <Mail className="w-3.5 h-3.5 text-[#2671F9]" />
                    <span>{resendingVerify ? 'Sending...' : 'Resend Verification'}</span>
                  </button>
                ) : (
                  <span className="text-[11px] text-[#575353] dark:text-slate-400">
                    Role: {activeUser.workspace_role}
                  </span>
                )}
                <button type="submit" disabled={savingProfile} className={ui.btnPrimary}>
                  <Save className="w-3.5 h-3.5" />
                  <span>{savingProfile ? 'Saving...' : 'Save Profile'}</span>
                </button>
              </div>
            </form>

            <form
              onSubmit={handleChangePassword}
              className="pt-4 border-t border-[#E5E8EA] dark:border-slate-800 space-y-2.5"
            >
              <div className="flex items-center gap-1.5 font-semibold text-[#0F172A] dark:text-white">
                <Lock className="w-3.5 h-3.5 text-[#2671F9]" />
                <span>Change Password</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Current password"
                  className={ui.input}
                />
                <input
                  type="password"
                  required
                  minLength={8}
                  maxLength={128}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="New password (min 8)"
                  className={ui.input}
                />
              </div>
              <div className="flex justify-end">
                <button type="submit" disabled={changingPassword} className={ui.btnSecondary}>
                  {changingPassword ? 'Updating...' : 'Update Password'}
                </button>
              </div>
            </form>

            <div className="pt-4 border-t border-[#E5E8EA] dark:border-slate-800">
              {!showDeleteConfirm ? (
                <button
                  type="button"
                  onClick={() => setShowDeleteConfirm(true)}
                  className="text-rose-600 dark:text-rose-400 hover:underline font-medium inline-flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Account</span>
                </button>
              ) : (
                <form onSubmit={handleDeleteAccount} className="space-y-2.5 bg-rose-50/70 dark:bg-rose-950/20 p-3 rounded-lg border border-rose-200 dark:border-rose-500/30">
                  <div className="font-semibold text-rose-700 dark:text-rose-300">
                    Confirm Permanent Account Deletion
                  </div>
                  <p className="text-[11px] text-rose-700/80 dark:text-rose-300/80">
                    Enter your current password to permanently delete your account and orphaned sole-owner workspace data.
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="password"
                      required
                      value={deletePassword}
                      onChange={(e) => setDeletePassword(e.target.value)}
                      placeholder="Current password"
                      className={`${ui.input} flex-1`}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setShowDeleteConfirm(false);
                        setDeletePassword('');
                      }}
                      className={ui.btnSecondary}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={deletingAccount}
                      className="px-3 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-medium"
                    >
                      {deletingAccount ? 'Deleting...' : 'Confirm Delete'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>

          {/* Multi-Workspace Management */}
          <div className={`${ui.card} p-5 space-y-4`}>
            <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A] dark:text-white">
              <Building2 className="w-4 h-4 text-[#2671F9]" />
              <span>Workspaces ({profileData?.workspaces.length ?? 1})</span>
            </div>
            <p className="text-[#575353] dark:text-slate-400 leading-relaxed">
              Every workspace maintains isolated leads, campaigns, mailboxes, Gemini API keys, and audit telemetry.
            </p>

            <div className={`${ui.tableDivider} max-h-56 overflow-y-auto`}>
              {(profileData?.workspaces || []).map((ws) => {
                const isActive = ws.id === activeUser.organization_id;
                return (
                  <div key={ws.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-semibold text-[#0F172A] dark:text-white truncate">{ws.name}</div>
                      <div className="text-[11px] font-mono text-[#575353] dark:text-slate-400 truncate">
                        {ws.slug} · {ws.role}
                      </div>
                    </div>
                    {isActive ? (
                      <span className="text-[11px] font-semibold text-[#0F766E] dark:text-emerald-400 shrink-0">
                        Active
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleSwitchWorkspace(ws.id)}
                        disabled={switchingWorkspaceId === ws.id}
                        className={ui.btnSecondary}
                      >
                        {switchingWorkspaceId === ws.id ? 'Switching...' : 'Switch'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <form onSubmit={handleCreateWorkspace} className="pt-3 border-t border-[#E5E8EA] dark:border-slate-800 space-y-2">
              <label className="block text-[#575353] dark:text-slate-400">Create Additional Workspace</label>
              <div className="flex gap-2">
                <input
                  required
                  value={newWorkspaceName}
                  onChange={(e) => setNewWorkspaceName(e.target.value)}
                  placeholder="Client Agency Workspace"
                  className={`${ui.input} flex-1`}
                />
                <button type="submit" disabled={creatingWorkspace} className={ui.btnPrimary}>
                  <Plus className="w-3.5 h-3.5" />
                  <span>{creatingWorkspace ? 'Creating...' : 'Create'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {accessNotice && (
        <div className={`${ui.card} p-6 text-xs text-[#575353] dark:text-slate-300`}>
          {accessNotice} Only workspace owners can modify API keys, integrations, and team roles.
        </div>
      )}

      {showSecurity && (
        <div className={`${ui.card} p-5 space-y-3 text-xs`}>
          <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A] dark:text-white">
            <ShieldCheck className="w-4 h-4 text-[#2671F9]" />
            <span>Server Runtime & Security Status</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
            <div className={`${ui.subtleCard} p-3.5`}>
              <div className="text-[#575353] dark:text-slate-400">Google Gemini API Pool</div>
              <div
                className={`mt-1 font-semibold ${
                  data?.settings.geminiConfigured ? 'text-[#0F766E] dark:text-emerald-400' : 'text-[#FEA00A]'
                }`}
              >
                {data?.settings.geminiConfigured
                  ? `${keys.filter((k) => k.is_enabled).length} workspace key(s)${
                      geminiKeysData?.envKeyConfigured ? ' + env fallback ready' : ' active'
                    }`
                  : 'No enabled Gemini API key configured'}
              </div>
              <div className="text-[11px] text-[#575353] dark:text-slate-500 mt-1">
                Encrypted server-side with AES-256-GCM; never exposed to browser clients.
              </div>
            </div>
            <div className={`${ui.subtleCard} p-3.5`}>
              <div className="text-[#575353] dark:text-slate-400">Credential Encryption</div>
              <div
                className={`mt-1 font-semibold ${
                  data?.settings.encryptionConfigured ? 'text-[#0F766E] dark:text-emerald-400' : 'text-[#FEA00A]'
                }`}
              >
                {data?.settings.encryptionConfigured
                  ? 'ENCRYPTION_KEY active (AES-256-GCM)'
                  : 'Using local runtime key (set ENCRYPTION_KEY)'}
              </div>
            </div>
            <div className={`${ui.subtleCard} p-3.5`}>
              <div className="text-[#575353] dark:text-slate-400">Active Persistence Driver</div>
              <div className="mt-1 font-mono text-[#0F172A] dark:text-slate-200">
                {data?.settings.database.driver === 'supabase'
                  ? 'Supabase PostgreSQL + pgvector'
                  : 'Local SQLite (Persistent)'}
              </div>
            </div>
          </div>
        </div>
      )}

      {aiSettingsData && (focusSection === 'all' || focusSection === 'integrations') && (
        <div className={`${ui.card} p-5 space-y-5 text-xs`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A] dark:text-white">
                <Cpu className="w-4 h-4 text-[#2671F9]" />
                <h2>AI Engine Mode &amp; Managed Credits</h2>
              </div>
              <p className="text-[#575353] dark:text-slate-400 mt-1 max-w-3xl leading-relaxed">
                Choose strict BYOK (your own Gemini API keys, 0 GLIDE credits) or GLIDE Managed AI (platform-hosted key pool with predictable per-action credit billing and automatic refunds on failed calls).
              </p>
            </div>
            <span
              className={`font-mono text-[11px] font-semibold px-2.5 py-1 rounded border ${
                aiSettingsData.settings.ai_restricted
                  ? 'bg-rose-50 border-rose-200 text-rose-700 dark:bg-rose-950/30 dark:text-rose-300'
                  : aiSettingsData.settings.ai_mode === 'byok'
                  ? 'bg-[#2671F9]/10 border-[#2671F9]/30 text-[#2671F9]'
                  : 'bg-[#E0F7EB] border-[#0F766E]/25 text-[#0F766E] dark:bg-emerald-950/30 dark:text-emerald-300'
              }`}
            >
              {aiSettingsData.settings.ai_restricted
                ? 'AI Restricted'
                : aiSettingsData.settings.ai_mode === 'byok'
                ? 'Active: BYOK Keys'
                : 'Active: GLIDE Managed AI'}
            </span>
          </div>

          {aiSettingsData.settings.ai_restricted && (
            <div className="p-3 rounded-lg border border-rose-200 bg-rose-50/70 dark:border-rose-500/30 dark:bg-rose-950/20 text-rose-700 dark:text-rose-300">
              AI generation is currently restricted for this workspace: {aiSettingsData.settings.restriction_reason || 'Contact platform support.'} Manual drafting, lead management, and mailbox sending remain active.
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div
              className={`p-4 rounded-lg border space-y-2.5 ${
                aiSettingsData.settings.ai_mode === 'byok'
                  ? 'border-[#2671F9] bg-[#2671F9]/[0.05] dark:bg-blue-950/20'
                  : 'border-[#E5E8EA] dark:border-slate-800 bg-[#FAFAFB] dark:bg-[#060913]/60'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#0F172A] dark:text-white">Mode A · BYOK (Own Gemini Keys)</span>
                <span className="font-mono text-[11px] text-[#575353] dark:text-slate-400">
                  {aiSettingsData.byokKeysCount} key(s) enabled
                </span>
              </div>
              <p className="text-[#575353] dark:text-slate-400 leading-relaxed">
                Uses only your encrypted workspace keys below. Never falls back to platform keys and consumes 0 Managed credits.
              </p>
              {!accessNotice && (
                <button
                  type="button"
                  disabled={savingAiMode || aiSettingsData.settings.ai_mode === 'byok'}
                  onClick={() => handleUpdateAiMode('byok')}
                  className={aiSettingsData.settings.ai_mode === 'byok' ? ui.btnSecondary : ui.btnPrimary}
                >
                  {aiSettingsData.settings.ai_mode === 'byok' ? 'Selected Mode' : 'Use BYOK Keys'}
                </button>
              )}
            </div>

            <div
              className={`p-4 rounded-lg border space-y-2.5 ${
                aiSettingsData.settings.ai_mode === 'managed'
                  ? 'border-[#0F766E] bg-[#E0F7EB]/40 dark:border-emerald-500/50 dark:bg-emerald-950/20'
                  : 'border-[#E5E8EA] dark:border-slate-800 bg-[#FAFAFB] dark:bg-[#060913]/60'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#0F172A] dark:text-white">Mode B · GLIDE Managed AI</span>
                <span className="font-mono text-[11px] text-[#0F766E] dark:text-emerald-400">
                  {aiSettingsData.balance.remaining_credits} credits left
                </span>
              </div>
              <p className="text-[#575353] dark:text-slate-400 leading-relaxed">
                Zero setup required. Uses GLIDE&apos;s server pool with strict rate limits, daily caps, and automatic refunds if an AI call fails.
              </p>
              {!accessNotice && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={savingAiMode || aiSettingsData.settings.ai_mode === 'managed' || !aiSettingsData.managedAiAvailable}
                    onClick={() => handleUpdateAiMode('managed')}
                    className={aiSettingsData.settings.ai_mode === 'managed' ? ui.btnSecondary : ui.btnPrimary}
                  >
                    {aiSettingsData.settings.ai_mode === 'managed'
                      ? 'Selected Mode'
                      : aiSettingsData.managedAiAvailable
                      ? 'Use GLIDE Managed AI'
                      : 'Unavailable on Server'}
                  </button>
                  <select
                    value={preferredModelDraft}
                    onChange={(e) => {
                      const nextModel = e.target.value;
                      setPreferredModelDraft(nextModel);
                      void handleUpdateAiMode(aiSettingsData.settings.ai_mode, nextModel);
                    }}
                    disabled={savingAiMode}
                    className={`${ui.input} w-auto font-mono`}
                  >
                    {aiSettingsData.allowedModels.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          </div>

          {/* Credit Quota & Usage Telemetry */}
          {(() => {
            const totalCap = Math.max(1, aiSettingsData.balance.allocated_credits + aiSettingsData.balance.bonus_credits);
            const usedPct = Math.min(100, Math.round((aiSettingsData.balance.used_credits / totalCap) * 100));
            return (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pt-1">
                <div className={`${ui.subtleCard} p-4 space-y-2`}>
                  <div className="flex items-center justify-between">
                    <span className="text-[#575353] dark:text-slate-400">Monthly Credit Quota ({aiSettingsData.balance.period_month})</span>
                    <span className="font-mono font-semibold text-[#0F172A] dark:text-white">
                      {aiSettingsData.balance.remaining_credits} / {totalCap}
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-[#E5E8EA] dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full transition-all ${usedPct >= 90 ? 'bg-rose-500' : usedPct >= 75 ? 'bg-[#FEA00A]' : 'bg-[#2671F9]'}`}
                      style={{ width: `${usedPct}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[11px] text-[#575353] dark:text-slate-400 font-mono">
                    <span>Used: {aiSettingsData.balance.used_credits}</span>
                    <span>Refunded: {aiSettingsData.balance.refunded_credits}</span>
                    <span>Daily cap: {aiSettingsData.settings.daily_credit_limit}</span>
                  </div>
                </div>

                <div className={`${ui.subtleCard} p-4 space-y-1.5`}>
                  <div className="text-[#575353] dark:text-slate-400 flex items-center gap-1.5">
                    <Zap className="w-3.5 h-3.5 text-[#2671F9]" />
                    <span>Workspace AI Telemetry</span>
                  </div>
                  <div className="font-mono text-[#0F172A] dark:text-slate-200">
                    Today: {aiSettingsData.usageToday.requests} req · {aiSettingsData.usageToday.creditsUsed} credits ·{' '}
                    {aiSettingsData.usageToday.tokens.toLocaleString()} tok
                  </div>
                  <div className="font-mono text-[11px] text-[#575353] dark:text-slate-400">
                    Month: {aiSettingsData.usageMonth.requests} req · {aiSettingsData.usageMonth.tokens.toLocaleString()} tok · est. $
                    {(aiSettingsData.usageMonth.estimatedCostCents / 100).toFixed(4)}
                  </div>
                </div>

                <div className={`${ui.subtleCard} p-4 space-y-1`}>
                  <div className="text-[#575353] dark:text-slate-400 font-medium">Managed Credit Pricing</div>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 font-mono text-[11px] text-[#0F172A] dark:text-slate-300">
                    <span>Quick Draft: {aiSettingsData.creditCosts.quick_email} cr</span>
                    <span>3 Variations: {aiSettingsData.creditCosts.three_variations} cr</span>
                    <span>Deep Research: {aiSettingsData.creditCosts.deep_research} cr</span>
                    <span>Follow-up Step: {aiSettingsData.creditCosts.followup_sequence} cr</span>
                    <span>Reply Analysis: {aiSettingsData.creditCosts.reply_analysis} cr</span>
                    <span>KB / Optimizer: {aiSettingsData.creditCosts.optimizer} cr</span>
                  </div>
                </div>
              </div>
            );
          })()}

          {aiSettingsData.recentTransactions.length > 0 && (
            <div className="overflow-x-auto border border-[#E5E8EA] dark:border-slate-800/70 rounded-lg">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className={`${ui.tableHeader} bg-[#FAFAFB] dark:bg-[#060913]/70`}>
                    <th className="py-2 px-3 font-medium">Recent Credit Ledger</th>
                    <th className="py-2 px-3 font-medium">Type</th>
                    <th className="py-2 px-3 font-medium text-right">Delta</th>
                    <th className="py-2 px-3 font-medium text-right">Balance</th>
                    <th className="py-2 px-3 font-medium text-right">Time</th>
                  </tr>
                </thead>
                <tbody className={ui.tableDivider}>
                  {aiSettingsData.recentTransactions.slice(0, 6).map((tx) => (
                    <tr key={tx.id}>
                      <td className="py-2 px-3 text-[#0F172A] dark:text-slate-200">{tx.reason || tx.operation}</td>
                      <td className="py-2 px-3 font-mono capitalize text-[#575353] dark:text-slate-400">{tx.tx_type}</td>
                      <td
                        className={`py-2 px-3 text-right font-mono font-semibold ${
                          tx.credits_delta >= 0 ? 'text-[#0F766E] dark:text-emerald-400' : 'text-[#2671F9]'
                        }`}
                      >
                        {tx.credits_delta >= 0 ? `+${tx.credits_delta}` : tx.credits_delta}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">{tx.balance_after}</td>
                      <td className="py-2 px-3 text-right font-mono text-[11px] text-[#575353] dark:text-slate-500">
                        {new Date(tx.created_at).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {showGemini && (
        <div className={`${ui.card} p-5 space-y-5 text-xs`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A] dark:text-white">
                <KeyRound className="w-4 h-4 text-[#2671F9]" />
                <h2>Gemini API Key Management</h2>
              </div>
              <p className="text-[#575353] dark:text-slate-400 mt-1 max-w-3xl leading-relaxed">
                Connect multiple Gemini API keys from Google AI Studio across separate Google Cloud projects. Requests rotate across eligible keys and automatically enter project-scoped cooldown on HTTP 429 or 503 errors.
              </p>
            </div>
            <div className="text-right font-mono tabular-nums text-[11px] text-[#575353] dark:text-slate-400">
              <div>
                {keys.filter((k) => k.is_enabled).length} enabled / {keys.length} stored
              </div>
              {geminiKeysData?.envKeyConfigured && (
                <div className="text-[#0F766E] dark:text-emerald-400 mt-0.5">
                  Env GEMINI_API_KEY ({geminiKeysData.envKeyHint})
                </div>
              )}
            </div>
          </div>

          <form onSubmit={handleAddGeminiKey} className={`${ui.subtleCard} p-4 space-y-3`}>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-[#575353] dark:text-slate-400 mb-1">Custom Key Name</label>
                <input
                  required
                  value={newKeyName}
                  onChange={(e) => setNewKeyName(e.target.value)}
                  placeholder="e.g. Project Alpha Key"
                  className={ui.input}
                />
              </div>
              <div>
                <label className="block text-[#575353] dark:text-slate-400 mb-1">Gemini API Key</label>
                <input
                  type="password"
                  required
                  value={newKeySecret}
                  onChange={(e) => setNewKeySecret(e.target.value)}
                  placeholder="AIza..."
                  className={`${ui.input} font-mono`}
                />
              </div>
              <div>
                <label className="block text-[#575353] dark:text-slate-400 mb-1">Google Cloud Project ID (Optional)</label>
                <input
                  value={newKeyProject}
                  onChange={(e) => setNewKeyProject(e.target.value)}
                  placeholder="e.g. glide-prod-1"
                  className={`${ui.input} font-mono`}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-[#575353] dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoTestKey}
                  onChange={(e) => setAutoTestKey(e.target.checked)}
                />
                <span>Verify connection and discover supported models immediately on save</span>
              </label>
              <button type="submit" disabled={addingKey} className={ui.btnPrimary}>
                <KeyRound className="w-3.5 h-3.5" />
                <span>{addingKey ? 'Encrypting & Testing...' : 'Add Gemini API Key'}</span>
              </button>
            </div>
          </form>

          <p className="text-[11px] text-[#575353] dark:text-slate-400 leading-relaxed">
            {geminiKeysData?.projectMetadataNote}
          </p>

          <div className="overflow-x-auto border border-[#E5E8EA] dark:border-slate-800/70 rounded-lg">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className={`${ui.tableHeader} bg-[#FAFAFB] dark:bg-[#060913]/70`}>
                  <th className="py-2.5 px-3 font-medium">Name & Key</th>
                  <th className="py-2.5 px-3 font-medium">Google Cloud Project</th>
                  <th className="py-2.5 px-3 font-medium">Status</th>
                  <th className="py-2.5 px-3 font-medium">Supported Models</th>
                  <th className="py-2.5 px-3 font-medium text-right">Usage / 429s</th>
                  <th className="py-2.5 px-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className={ui.tableDivider}>
                {keys.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 px-4 text-center text-[#575353] dark:text-slate-500">
                      No workspace Gemini API keys added yet.
                      {geminiKeysData?.envKeyConfigured
                        ? ` Requests currently fall back to server environment GEMINI_API_KEY (${geminiKeysData.envKeyHint}).`
                        : ' Add at least one key above to enable AI Research, Copywriting, and Reply Classification.'}
                    </td>
                  </tr>
                ) : (
                  keys.map((k) => {
                    const projNorm = k.google_cloud_project.trim().toLowerCase();
                    const sharedCount = projNorm ? projectCounts[projNorm] || 0 : 0;
                    const statusColor =
                      k.status === 'active'
                        ? 'text-[#0F766E] dark:text-emerald-400'
                        : k.status === 'rate_limited'
                        ? 'text-[#FEA00A]'
                        : k.status === 'error'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-[#575353] dark:text-slate-400';

                    return (
                      <tr key={k.id} className="align-top">
                        <td className="py-3 px-3">
                          <div className="font-semibold text-[#0F172A] dark:text-white">{k.name}</div>
                          <div className="font-mono text-[#575353] dark:text-slate-400 mt-0.5">{k.key_hint}</div>
                        </td>
                        <td className="py-3 px-3">
                          {editingProjectKeyId === k.id ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                value={editingProjectValue}
                                onChange={(e) => setEditingProjectValue(e.target.value)}
                                placeholder="gcp-project-id"
                                className="w-36 bg-white dark:bg-[#060913] border border-[#E5E8EA] dark:border-slate-700 rounded px-2 py-1 text-[#0F172A] dark:text-white font-mono text-[11px]"
                              />
                              <button
                                type="button"
                                onClick={() => handleSaveProjectLabel(k.id)}
                                className="text-[#0F766E] dark:text-emerald-400 font-medium"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingProjectKeyId(null)}
                                className="text-[#575353] dark:text-slate-500"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-[#0F172A] dark:text-slate-200">
                                  {k.google_cloud_project || 'Unassigned'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingProjectKeyId(k.id);
                                    setEditingProjectValue(k.google_cloud_project);
                                  }}
                                  className="text-[11px] text-[#2671F9] hover:underline"
                                >
                                  Edit
                                </button>
                              </div>
                              {sharedCount > 1 ? (
                                <div className="text-[11px] text-[#FEA00A] mt-0.5">
                                  Shared cooldown pool ({sharedCount} keys)
                                </div>
                              ) : !k.google_cloud_project ? (
                                <div className="text-[11px] text-[#575353] dark:text-slate-500 mt-0.5">
                                  Isolated until Project ID set
                                </div>
                              ) : null}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <div className={`font-semibold capitalize ${statusColor}`}>{k.status.replace('_', ' ')}</div>
                          {k.active_cooldowns.length > 0 && (
                            <div className="text-[11px] text-[#FEA00A] mt-0.5 font-mono">
                              Cooldown:{' '}
                              {k.active_cooldowns
                                .map((c) => `${c.model} until ${new Date(c.cooldown_until).toLocaleTimeString()}`)
                                .join(', ')}
                            </div>
                          )}
                          {k.last_error && (
                            <div className="text-[11px] text-rose-600 dark:text-rose-400 mt-0.5 max-w-[220px] break-words">
                              {k.last_error}
                            </div>
                          )}
                          {k.last_tested_at && (
                            <div className="text-[11px] text-[#575353] dark:text-slate-500 mt-0.5">
                              Tested {new Date(k.last_tested_at).toLocaleString()}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          {k.supported_models.length === 0 ? (
                            <span className="text-[#575353] dark:text-slate-500">Not tested yet</span>
                          ) : (
                            <div>
                              <div className="font-mono text-[#0F172A] dark:text-slate-300">
                                {k.supported_models.length} model(s)
                              </div>
                              <button
                                type="button"
                                onClick={() => setExpandedModelsKeyId(expandedModelsKeyId === k.id ? null : k.id)}
                                className="text-[11px] text-[#2671F9] hover:underline mt-0.5"
                              >
                                {expandedModelsKeyId === k.id ? 'Hide list' : 'View models'}
                              </button>
                              {expandedModelsKeyId === k.id && (
                                <div className="mt-1.5 max-h-28 overflow-y-auto font-mono text-[10px] text-[#575353] dark:text-slate-400 bg-[#FAFAFB] dark:bg-[#060913] border border-[#E5E8EA] dark:border-slate-800 rounded p-2 space-y-0.5">
                                  {k.supported_models.map((m) => (
                                    <div key={m}>{m}</div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">
                          <div className="text-[#0F172A] dark:text-slate-200">{k.request_count} req</div>
                          <div className="text-[11px] text-[#575353] dark:text-slate-500">
                            {k.success_count} ok ·{' '}
                            <span className={k.rate_limit_count > 0 ? 'text-[#FEA00A]' : ''}>
                              {k.rate_limit_count} 429
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right">
                          <div className="inline-flex items-center gap-2.5">
                            <button
                              type="button"
                              onClick={() => handleTestGeminiKey(k.id)}
                              disabled={testingKeyId === k.id}
                              className="text-[#2671F9] hover:underline disabled:opacity-50 inline-flex items-center gap-1"
                            >
                              <RefreshCw className={`w-3 h-3 ${testingKeyId === k.id ? 'animate-spin' : ''}`} />
                              <span>{testingKeyId === k.id ? 'Testing' : 'Test'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleGeminiKey(k)}
                              className={
                                k.is_enabled
                                  ? 'text-[#0F766E] dark:text-emerald-400 font-medium'
                                  : 'text-[#575353] dark:text-slate-500'
                              }
                            >
                              {k.is_enabled ? 'Enabled' : 'Disabled'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteGeminiKey(k)}
                              aria-label={`Remove ${k.name}`}
                              className="text-[#575353] dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-400"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
                {geminiKeysData?.envKeyConfigured && (
                  <tr className="bg-[#FAFAFB] dark:bg-[#060913]/40">
                    <td className="py-3 px-3">
                      <div className="font-semibold text-[#0F172A] dark:text-slate-200">Server Environment Key</div>
                      <div className="font-mono text-[#575353] dark:text-slate-400 mt-0.5">
                        GEMINI_API_KEY ({geminiKeysData.envKeyHint})
                      </div>
                    </td>
                    <td className="py-3 px-3 font-mono text-[#575353] dark:text-slate-400">env-default</td>
                    <td className="py-3 px-3 text-[#0F766E] dark:text-emerald-400 font-medium">Managed Secret</td>
                    <td className="py-3 px-3 text-[#575353] dark:text-slate-400">Automatic pool fallback</td>
                    <td className="py-3 px-3 text-right text-[#575353] dark:text-slate-500">Tracked in Analytics</td>
                    <td className="py-3 px-3 text-right text-[#575353] dark:text-slate-500">Env Secret</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {showSupabase && (
        <div className={`${ui.card} p-5 space-y-4 text-xs`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-[#2671F9]" />
              <h2 className="text-sm font-semibold text-[#0F172A] dark:text-white">Supabase PostgreSQL & pgvector</h2>
            </div>
            <button type="button" onClick={handleLoadSchema} className="text-[#2671F9] hover:underline font-medium">
              {showSchema ? 'Hide supabase/schema.sql' : 'View / Copy supabase/schema.sql'}
            </button>
          </div>

          <p className="text-[#575353] dark:text-slate-400 leading-relaxed">{data?.settings.database.message}</p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[#575353] dark:text-slate-400 mb-1">Supabase Project URL</label>
              <input
                value={supabaseUrl}
                onChange={(e) => setSupabaseUrl(e.target.value)}
                placeholder="https://your-project.supabase.co"
                className={`${ui.input} font-mono`}
              />
            </div>
            <div>
              <label className="block text-[#575353] dark:text-slate-400 mb-1">
                Supabase Secret Key{' '}
                {data?.settings.database.supabaseConfigured ? '(Configured — enter to replace)' : ''}
              </label>
              <input
                type="password"
                value={supabaseSecret}
                onChange={(e) => setSupabaseSecret(e.target.value)}
                placeholder="sb_secret_..."
                className={`${ui.input} font-mono`}
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button type="button" onClick={handleVerifySupabase} className={ui.btnSecondary}>
              <Play className="w-3.5 h-3.5 text-[#0F766E] dark:text-emerald-400" />
              <span>Save & Verify Supabase Connection</span>
            </button>
          </div>

          {showSchema && schemaSql && (
            <div className={`${ui.subtleCard} p-4 space-y-2`}>
              <div className="flex items-center justify-between">
                <span className="text-[#575353] dark:text-slate-400">
                  Paste this into Supabase Dashboard → SQL Editor → Run
                </span>
                <button type="button" onClick={handleCopySql} className={ui.btnSecondary}>
                  {copiedSql ? (
                    <Check className="w-3.5 h-3.5 text-[#0F766E] dark:text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedSql ? 'Copied' : 'Copy SQL'}</span>
                </button>
              </div>
              <pre className="max-h-64 overflow-y-auto text-[11px] font-mono text-[#0F172A] dark:text-slate-300 leading-relaxed">
                {schemaSql}
              </pre>
            </div>
          )}
        </div>
      )}

      {showIntegrations && (
        <form onSubmit={handleSaveGeneral} className={`${ui.card} p-5 space-y-4 text-xs`}>
          <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A] dark:text-white">
            <Webhook className="w-4 h-4 text-[#2671F9]" />
            <span>Integrations & Sending Defaults</span>
          </div>

          {crawlerDiag && (
            <div className={`${ui.subtleCard} p-4 space-y-3`}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 font-semibold text-[#0F172A] dark:text-white">
                  <Globe className="w-4 h-4 text-[#2671F9]" />
                  <span>Modular Web Research Crawler</span>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={crawlerTestProvider}
                    onChange={(e) =>
                      setCrawlerTestProvider(e.target.value as 'auto' | 'crawl4ai' | 'jina' | 'native' | 'firecrawl')
                    }
                    className={`${ui.input} w-auto font-mono`}
                  >
                    <option value="auto">auto fallback chain</option>
                    <option value="crawl4ai">crawl4ai</option>
                    <option value="jina">jina reader</option>
                    <option value="native">native html extractor</option>
                    <option value="firecrawl">firecrawl</option>
                  </select>
                  <button type="button" disabled={testingCrawler} onClick={handleTestCrawler} className={ui.btnSecondary}>
                    <RefreshCw className={`w-3.5 h-3.5 ${testingCrawler ? 'animate-spin' : ''}`} />
                    <span>{testingCrawler ? 'Testing...' : 'Test Crawler'}</span>
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-[11px]">
                <div className="p-2.5 rounded border border-[#E5E8EA] dark:border-slate-800 bg-white dark:bg-[#0B101E]">
                  <div className="text-[#575353] dark:text-slate-400">Crawl4AI (Primary)</div>
                  <div
                    className={`font-mono font-semibold mt-0.5 ${
                      crawlerDiag.providers.crawl4ai.configured ? 'text-[#0F766E] dark:text-emerald-400' : 'text-[#575353] dark:text-slate-400'
                    }`}
                  >
                    {crawlerDiag.providers.crawl4ai.configured ? crawlerDiag.providers.crawl4ai.mode : 'Not Configured'}
                  </div>
                </div>
                <div className="p-2.5 rounded border border-[#E5E8EA] dark:border-slate-800 bg-white dark:bg-[#0B101E]">
                  <div className="text-[#575353] dark:text-slate-400">Jina Reader Fallback</div>
                  <div className="font-mono font-semibold text-[#0F766E] dark:text-emerald-400 mt-0.5">
                    Ready ({crawlerDiag.providers.jina.maxCallsPerMinute}/min)
                  </div>
                </div>
                <div className="p-2.5 rounded border border-[#E5E8EA] dark:border-slate-800 bg-white dark:bg-[#0B101E]">
                  <div className="text-[#575353] dark:text-slate-400">Native HTML Engine</div>
                  <div className="font-mono font-semibold text-[#0F766E] dark:text-emerald-400 mt-0.5">
                    {crawlerDiag.providers.native.engine}
                  </div>
                </div>
                <div className="p-2.5 rounded border border-[#E5E8EA] dark:border-slate-800 bg-white dark:bg-[#0B101E]">
                  <div className="text-[#575353] dark:text-slate-400">Active Chain</div>
                  <div className="font-mono text-[#0F172A] dark:text-slate-200 mt-0.5 truncate">
                    {crawlerDiag.activeChain.join(' → ')}
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-[#575353] dark:text-slate-400 mb-1">
                Firecrawl API Key (Optional Legacy Fallback) {data?.settings.firecrawlConfigured ? '(Configured)' : '(Not Configured)'}
              </label>
              <div className="flex gap-2">
                <input
                  type="password"
                  value={firecrawlKey}
                  onChange={(e) => setFirecrawlKey(e.target.value)}
                  placeholder={data?.settings.firecrawlConfigured ? '•••••••• (saved encrypted)' : 'fc-...'}
                  className={`${ui.input} font-mono flex-1`}
                />
                <button type="button" onClick={handleTestFirecrawl} className={ui.btnSecondary}>
                  Test Firecrawl
                </button>
              </div>
            </div>

            <div>
              <label className="block text-[#575353] dark:text-slate-400 mb-1">
                Discord Webhook URL {data?.settings.discordConfigured ? '(Configured)' : '(Not Configured)'}
              </label>
              <div className="flex gap-2">
                <input
                  type="password"
                  value={discordWebhook}
                  onChange={(e) => setDiscordWebhook(e.target.value)}
                  placeholder={
                    data?.settings.discordConfigured
                      ? '•••••••• (saved encrypted)'
                      : 'https://discord.com/api/webhooks/...'
                  }
                  className={`${ui.input} font-mono flex-1`}
                />
                <button type="button" onClick={handleTestDiscord} className={ui.btnSecondary}>
                  Test Discord
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-[#E5E8EA] dark:border-slate-800/70">
            <div>
              <label className="block text-[#575353] dark:text-slate-400 mb-1">Default Timezone</label>
              <select value={defaultTz} onChange={(e) => setDefaultTz(e.target.value)} className={ui.input}>
                <option value="America/New_York">America/New_York</option>
                <option value="America/Chicago">America/Chicago</option>
                <option value="America/Denver">America/Denver</option>
                <option value="America/Los_Angeles">America/Los_Angeles</option>
                <option value="Europe/London">Europe/London</option>
              </select>
            </div>
            <div>
              <label className="block text-[#575353] dark:text-slate-400 mb-1">Default Daily Limit</label>
              <input
                type="number"
                value={defaultLimit}
                onChange={(e) => setDefaultLimit(Number(e.target.value))}
                className={`${ui.input} font-mono`}
              />
            </div>
            <div>
              <label className="block text-[#575353] dark:text-slate-400 mb-1">Window Start</label>
              <input
                type="time"
                value={winStart}
                onChange={(e) => setWinStart(e.target.value)}
                className={`${ui.input} font-mono`}
              />
            </div>
            <div>
              <label className="block text-[#575353] dark:text-slate-400 mb-1">Window End</label>
              <input
                type="time"
                value={winEnd}
                onChange={(e) => setWinEnd(e.target.value)}
                className={`${ui.input} font-mono`}
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button type="submit" className={ui.btnPrimary}>
              <Save className="w-3.5 h-3.5" />
              <span>Save Settings</span>
            </button>
          </div>
        </form>
      )}

      {showTeam && (
        <div className={`${ui.card} p-5 space-y-4 text-xs`}>
          <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A] dark:text-white">
            <UserPlus className="w-4 h-4 text-[#2671F9]" />
            <span>Team Collaboration</span>
          </div>

          <form onSubmit={handleAddTeamUser} className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
            <input
              required
              value={teamName}
              onChange={(e) => setTeamName(e.target.value)}
              placeholder="Full Name"
              className={ui.input}
            />
            <input
              type="email"
              required
              value={teamEmail}
              onChange={(e) => setTeamEmail(e.target.value)}
              placeholder="teammate@company.com"
              className={ui.input}
            />
            <input
              type="password"
              required
              minLength={8}
              value={teamPass}
              onChange={(e) => setTeamPass(e.target.value)}
              placeholder="Password (min 8)"
              className={ui.input}
            />
            <select
              value={teamRole}
              onChange={(e) => setTeamRole(e.target.value as 'member' | 'admin')}
              className={ui.input}
            >
              <option value="member">Workspace Member</option>
              <option value="admin">Workspace Owner</option>
            </select>
            <button type="submit" className={ui.btnPrimary}>
              Add User
            </button>
          </form>

          <div className={ui.tableDivider}>
            {data?.teamUsers.map((u) => (
              <div key={u.id} className="py-2.5 flex items-center justify-between">
                <div>
                  <span className="text-[#0F172A] dark:text-white font-semibold">{u.full_name}</span>
                  <span className="text-[#575353]/50 dark:text-slate-500 mx-2" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-[#575353] dark:text-slate-400 font-mono">{u.email}</span>
                </div>
                <span className="font-mono text-[11px] text-[#575353] dark:text-slate-400">
                  {u.workspace_role || u.role}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
