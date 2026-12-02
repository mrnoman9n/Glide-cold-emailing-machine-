import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Link2Off,
  Mail,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { EncryptionType, MailboxProviderType, SafeMailbox } from '../types.ts';
import { EmptyState, PageHeader, ui } from './ui/Primitives.tsx';

interface MailboxesPageProps {
  refreshSignal: number;
}

interface PresetItem {
  id: MailboxProviderType;
  label: string;
  connectionType: 'oauth2' | 'smtp_imap';
  smtpHost: string;
  smtpPort: number;
  smtpEncryption: EncryptionType;
  imapHost: string;
  imapPort: number;
  imapEncryption: EncryptionType;
  recommendedDailyLimit: number;
  notes: string;
}

interface OAuthProvidersStatus {
  google: { configured: boolean; callbackUrl: string };
  microsoft: { configured: boolean; callbackUrl: string };
}

type SmtpPresetId = Exclude<MailboxProviderType, 'google_oauth' | 'microsoft_oauth'>;

const FALLBACK_PRESETS: Record<SmtpPresetId, PresetItem> = {
  gmail_app: {
    id: 'gmail_app',
    label: 'Gmail (App Password)',
    connectionType: 'smtp_imap',
    smtpHost: 'smtp.gmail.com',
    smtpPort: 465,
    smtpEncryption: 'ssl',
    imapHost: 'imap.gmail.com',
    imapPort: 993,
    imapEncryption: 'ssl',
    recommendedDailyLimit: 25,
    notes: 'Requires 2-Step Verification and a 16-character Google App Password.',
  },
  spacemail: {
    id: 'spacemail',
    label: 'SpaceMail (Spaceship)',
    connectionType: 'smtp_imap',
    smtpHost: 'mail.spacemail.com',
    smtpPort: 465,
    smtpEncryption: 'ssl',
    imapHost: 'mail.spacemail.com',
    imapPort: 993,
    imapEncryption: 'ssl',
    recommendedDailyLimit: 30,
    notes: 'Official SpaceMail custom domain SMTP/IMAP via mail.spacemail.com.',
  },
  zoho: {
    id: 'zoho',
    label: 'Zoho Mail',
    connectionType: 'smtp_imap',
    smtpHost: 'smtp.zoho.com',
    smtpPort: 465,
    smtpEncryption: 'ssl',
    imapHost: 'imap.zoho.com',
    imapPort: 993,
    imapEncryption: 'ssl',
    recommendedDailyLimit: 25,
    notes: 'Use smtp.zoho.com (or region-specific host e.g. smtp.zoho.eu) and App Password if MFA is enabled.',
  },
  fastmail: {
    id: 'fastmail',
    label: 'Fastmail',
    connectionType: 'smtp_imap',
    smtpHost: 'smtp.fastmail.com',
    smtpPort: 465,
    smtpEncryption: 'ssl',
    imapHost: 'imap.fastmail.com',
    imapPort: 993,
    imapEncryption: 'ssl',
    recommendedDailyLimit: 30,
    notes: 'Use a Fastmail App Password created for IMAP/SMTP access.',
  },
  titan: {
    id: 'titan',
    label: 'Titan Mail',
    connectionType: 'smtp_imap',
    smtpHost: 'smtp.titan.email',
    smtpPort: 465,
    smtpEncryption: 'ssl',
    imapHost: 'imap.titan.email',
    imapPort: 993,
    imapEncryption: 'ssl',
    recommendedDailyLimit: 30,
    notes: 'Official Titan Email hosts (smtp.titan.email / imap.titan.email).',
  },
  yahoo: {
    id: 'yahoo',
    label: 'Yahoo Mail',
    connectionType: 'smtp_imap',
    smtpHost: 'smtp.mail.yahoo.com',
    smtpPort: 465,
    smtpEncryption: 'ssl',
    imapHost: 'imap.mail.yahoo.com',
    imapPort: 993,
    imapEncryption: 'ssl',
    recommendedDailyLimit: 20,
    notes: 'Requires a Yahoo App Password generated in Account Security.',
  },
  icloud: {
    id: 'icloud',
    label: 'iCloud Mail',
    connectionType: 'smtp_imap',
    smtpHost: 'smtp.mail.me.com',
    smtpPort: 587,
    smtpEncryption: 'starttls',
    imapHost: 'imap.mail.me.com',
    imapPort: 993,
    imapEncryption: 'ssl',
    recommendedDailyLimit: 20,
    notes: 'Requires an Apple App-Specific Password from appleid.apple.com.',
  },
  custom_smtp: {
    id: 'custom_smtp',
    label: 'Custom SMTP / IMAP',
    connectionType: 'smtp_imap',
    smtpHost: '',
    smtpPort: 465,
    smtpEncryption: 'ssl',
    imapHost: '',
    imapPort: 993,
    imapEncryption: 'ssl',
    recommendedDailyLimit: 30,
    notes: 'Provide your custom mail server host, port, username, password, and encryption mode.',
  },
};

const EMPTY_MB = {
  email: '',
  display_name: '',
  provider: 'gmail_app' as MailboxProviderType,
  smtp_host: 'smtp.gmail.com',
  smtp_port: 465,
  smtp_encryption: 'ssl' as EncryptionType,
  smtp_user: '',
  smtp_pass: '',
  imap_host: 'imap.gmail.com',
  imap_port: 993,
  imap_encryption: 'ssl' as EncryptionType,
  imap_user: '',
  imap_pass: '',
  daily_limit: 25,
  is_enabled: true,
};

function detectSmtpPreset(mb?: SafeMailbox): SmtpPresetId {
  if (!mb) return 'gmail_app';
  if (mb.provider && mb.provider !== 'google_oauth' && mb.provider !== 'microsoft_oauth') {
    return mb.provider;
  }
  const h = (mb.smtp_host || '').toLowerCase();
  if (h.includes('gmail.com') || h.includes('googlemail.com')) return 'gmail_app';
  if (h.includes('spacemail.com')) return 'spacemail';
  if (h.includes('zoho.')) return 'zoho';
  if (h.includes('fastmail.com')) return 'fastmail';
  if (h.includes('titan.email')) return 'titan';
  if (h.includes('yahoo.com')) return 'yahoo';
  if (h.includes('mail.me.com')) return 'icloud';
  return 'custom_smtp';
}

function providerLabel(mb: SafeMailbox): string {
  switch (mb.provider) {
    case 'google_oauth':
      return 'Google OAuth 2.0';
    case 'microsoft_oauth':
      return 'Microsoft OAuth 2.0';
    case 'gmail_app':
      return 'Personal Gmail';
    case 'spacemail':
      return 'SpaceMail';
    case 'zoho':
      return 'Zoho Mail';
    case 'fastmail':
      return 'Fastmail';
    case 'titan':
      return 'Titan Mail';
    case 'yahoo':
      return 'Yahoo Mail';
    case 'icloud':
      return 'iCloud Mail';
    default:
      return 'Custom SMTP';
  }
}

export function MailboxesPage({ refreshSignal }: MailboxesPageProps) {
  const [mailboxes, setMailboxes] = useState<SafeMailbox[]>([]);
  const [presets, setPresets] = useState<PresetItem[]>(Object.values(FALLBACK_PRESETS));
  const [oauthStatus, setOauthStatus] = useState<OAuthProvidersStatus | null>(null);
  const [showOauthNote, setShowOauthNote] = useState(false);
  const [connectingOauth, setConnectingOauth] = useState<'google' | 'microsoft' | null>(null);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<SafeMailbox | null>(null);
  const [selectedPreset, setSelectedPreset] = useState<SmtpPresetId>('gmail_app');
  const [form, setForm] = useState(EMPTY_MB);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [sendTestTarget, setSendTestTarget] = useState<SafeMailbox | null>(null);
  const [testToEmail, setTestToEmail] = useState('');
  const [testSubject, setTestSubject] = useState('');
  const [testBody, setTestBody] = useState('');
  const [sendingTest, setSendingTest] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [mbRes, presetRes, oauthRes] = await Promise.all([
        apiFetch<{ mailboxes: SafeMailbox[] }>('/api/mailboxes'),
        apiFetch<{ presets: PresetItem[] }>('/api/mailboxes/presets').catch(() => ({ presets: [] })),
        apiFetch<OAuthProvidersStatus>('/api/oauth/providers').catch(() => null),
      ]);
      setMailboxes(mbRes.mailboxes);
      if (presetRes.presets.length > 0) {
        setPresets(presetRes.presets.filter((p) => p.connectionType === 'smtp_imap'));
      }
      if (oauthRes) {
        setOauthStatus(oauthRes);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [refreshSignal]);

  // Listen for OAuth popup completion via postMessage (iframe-safe popup flow)
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const originOk =
        event.origin === window.location.origin ||
        event.origin.endsWith('.run.app') ||
        event.origin.startsWith('http://localhost');
      if (!originOk) return;
      const payload = event.data as {
        type?: string;
        provider?: string;
        email?: string;
        error?: string;
      } | null;
      if (!payload || !payload.type) return;

      if (payload.type === 'OAUTH_MAILBOX_CONNECTED') {
        setConnectingOauth(null);
        setShowModal(false);
        setBanner({
          type: 'ok',
          text: `Connected ${payload.provider === 'microsoft' ? 'Microsoft 365 / Outlook' : 'Google'} mailbox ${payload.email || ''} via OAuth 2.0.`,
        });
        void load();
      } else if (payload.type === 'OAUTH_MAILBOX_ERROR') {
        setConnectingOauth(null);
        setBanner({
          type: 'err',
          text: payload.error || 'OAuth mailbox authorization failed.',
        });
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  const startOAuthConnect = async (provider: 'google' | 'microsoft') => {
    setBanner(null);
    setConnectingOauth(provider);
    try {
      const res = await apiFetch<{ url: string }>(`/api/oauth/${provider}/url`, {
        method: 'POST',
      });
      const popup = window.open(res.url, 'glide_oauth_popup', 'width=600,height=700,noopener=no');
      if (!popup) {
        setConnectingOauth(null);
        setBanner({
          type: 'err',
          text: 'OAuth popup was blocked by your browser. Please allow popups for this site and try again.',
        });
      }
    } catch (err) {
      setConnectingOauth(null);
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : `Unable to start ${provider} OAuth flow.`,
      });
    }
  };

  const applyPreset = (presetId: SmtpPresetId) => {
    setSelectedPreset(presetId);
    const p = presets.find((item) => item.id === presetId) || FALLBACK_PRESETS[presetId];
    setForm((prev) => ({
      ...prev,
      provider: presetId,
      smtp_host: p.smtpHost,
      smtp_port: p.smtpPort,
      smtp_encryption: p.smtpEncryption,
      imap_host: p.imapHost,
      imap_port: p.imapPort,
      imap_encryption: p.imapEncryption,
      daily_limit: editing ? prev.daily_limit : p.recommendedDailyLimit,
    }));
  };

  const openAdd = (initialPreset: SmtpPresetId = 'gmail_app') => {
    setEditing(null);
    const p = presets.find((item) => item.id === initialPreset) || FALLBACK_PRESETS[initialPreset];
    setSelectedPreset(initialPreset);
    setForm({
      ...EMPTY_MB,
      provider: initialPreset,
      smtp_host: p.smtpHost,
      smtp_port: p.smtpPort,
      smtp_encryption: p.smtpEncryption,
      imap_host: p.imapHost,
      imap_port: p.imapPort,
      imap_encryption: p.imapEncryption,
      daily_limit: p.recommendedDailyLimit,
    });
    setShowModal(true);
  };

  const openEdit = (mb: SafeMailbox) => {
    setEditing(mb);
    setSelectedPreset(detectSmtpPreset(mb));
    setForm({
      email: mb.email,
      display_name: mb.display_name,
      provider: mb.provider || detectSmtpPreset(mb),
      smtp_host: mb.smtp_host,
      smtp_port: mb.smtp_port,
      smtp_encryption: mb.smtp_encryption || (mb.smtp_port === 465 ? 'ssl' : mb.smtp_port === 587 ? 'starttls' : 'none'),
      smtp_user: mb.smtp_user,
      smtp_pass: '',
      imap_host: mb.imap_host,
      imap_port: mb.imap_port,
      imap_encryption: mb.imap_encryption || (mb.imap_port === 993 ? 'ssl' : 'starttls'),
      imap_user: mb.imap_user,
      imap_pass: '',
      daily_limit: mb.daily_limit,
      is_enabled: mb.is_enabled,
    });
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    try {
      if (editing) {
        await apiFetch(`/api/mailboxes/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(
            editing.connection_type === 'oauth2'
              ? {
                  display_name: form.display_name,
                  daily_limit: form.daily_limit,
                  is_enabled: form.is_enabled,
                }
              : form
          ),
        });
        setBanner({ type: 'ok', text: `Updated mailbox ${form.email}.` });
      } else {
        await apiFetch('/api/mailboxes', {
          method: 'POST',
          body: JSON.stringify({
            ...form,
            provider: selectedPreset,
            smtp_user: form.smtp_user || form.email,
            imap_user: form.imap_user || form.email,
            imap_pass: form.imap_pass || form.smtp_pass,
          }),
        });
        const label = FALLBACK_PRESETS[selectedPreset]?.label || 'SMTP/IMAP';
        setBanner({ type: 'ok', text: `Connected ${label} account ${form.email} with encrypted credentials.` });
      }
      setShowModal(false);
      await load();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to save mailbox.' });
    }
  };

  const handleTest = async (id: string) => {
    setTestingId(id);
    setBanner(null);
    try {
      const res = await apiFetch<{
        healthy: boolean;
        smtp: { ok: boolean; message: string };
        imap: { ok: boolean; message: string };
      }>(`/api/mailboxes/${id}/test`, {
        method: 'POST',
        body: JSON.stringify({ mode: 'both' }),
      });
      setBanner({
        type: res.healthy ? 'ok' : 'err',
        text: `Outbound: ${res.smtp.message} · Inbound: ${res.imap.message}`,
      });
      await load();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Test failed.' });
    } finally {
      setTestingId(null);
    }
  };

  const handleDisconnect = async (mb: SafeMailbox) => {
    setBanner(null);
    try {
      await apiFetch(`/api/mailboxes/${mb.id}/disconnect`, { method: 'POST' });
      setBanner({ type: 'ok', text: `Disconnected ${mb.email}. Stored OAuth tokens have been cleared.` });
      await load();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to disconnect mailbox.' });
    }
  };

  const openSendTestModal = (mb: SafeMailbox) => {
    setSendTestTarget(mb);
    setTestToEmail('');
    setTestSubject(`Quick check from ${mb.display_name || mb.email}`);
    setTestBody(
      `Hi,\n\nThis is a live outreach delivery test from ${mb.email} via GLIDE.\n\nIf it landed in Primary Inbox, your sender configuration is ready.`
    );
  };

  const handleSendTestEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sendTestTarget || !testToEmail.trim()) return;
    setSendingTest(true);
    setBanner(null);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>(
        `/api/mailboxes/${sendTestTarget.id}/send-test`,
        {
          method: 'POST',
          body: JSON.stringify({
            toEmail: testToEmail.trim(),
            subject: testSubject.trim(),
            bodyText: testBody.trim(),
          }),
        }
      );
      setBanner({ type: 'ok', text: res.message });
      setSendTestTarget(null);
      await load();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to send test email.' });
    } finally {
      setSendingTest(false);
    }
  };

  const handleToggleEnabled = async (mb: SafeMailbox) => {
    await apiFetch(`/api/mailboxes/${mb.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ is_enabled: !mb.is_enabled }),
    });
    await load();
  };

  const handleDelete = async (id: string) => {
    await apiFetch(`/api/mailboxes/${id}`, { method: 'DELETE' });
    await load();
  };

  const activePresetInfo = presets.find((p) => p.id === selectedPreset) || FALLBACK_PRESETS[selectedPreset];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sending Mailboxes (OAuth 2.0, SpaceMail & SMTP/IMAP)"
        description="Connect Google or Microsoft 365 via OAuth 2.0, or configure SpaceMail, Gmail App Password, Zoho, Fastmail, Titan, Yahoo, iCloud, or Custom SMTP/IMAP."
        actions={
          <>
            <button
              type="button"
              onClick={() => startOAuthConnect('google')}
              disabled={connectingOauth === 'google'}
              className={ui.btnSecondary}
            >
              <Mail className="w-3.5 h-3.5 text-[#2671F9]" />
              <span>{connectingOauth === 'google' ? 'Opening Google...' : 'Continue with Google'}</span>
            </button>
            <button
              type="button"
              onClick={() => startOAuthConnect('microsoft')}
              disabled={connectingOauth === 'microsoft'}
              className={ui.btnSecondary}
            >
              <Mail className="w-3.5 h-3.5 text-[#5554D4]" />
              <span>{connectingOauth === 'microsoft' ? 'Opening Microsoft...' : 'Continue with Microsoft'}</span>
            </button>
            <button type="button" onClick={() => openAdd('gmail_app')} className={ui.btnPrimary}>
              <Plus className="w-3.5 h-3.5" />
              <span>Connect SMTP / App Password</span>
            </button>
          </>
        }
      />

      {banner && (
        <div
          className={`text-xs px-4 py-2.5 rounded-lg border flex items-center justify-between gap-4 ${
            banner.type === 'ok'
              ? 'bg-[#E0F7EB] border-[#0F766E]/25 text-[#0F766E] dark:bg-emerald-950/30 dark:border-emerald-500/30 dark:text-emerald-300'
              : 'bg-rose-50 border-rose-200 text-rose-700 dark:bg-rose-950/30 dark:border-rose-500/30 dark:text-rose-300'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="opacity-70 hover:opacity-100 shrink-0">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {oauthStatus && (!oauthStatus.google.configured || !oauthStatus.microsoft.configured) && (
        <div className={`${ui.card} px-4 py-3 text-xs`}>
          <button
            type="button"
            onClick={() => setShowOauthNote((v) => !v)}
            className="w-full flex items-center justify-between text-left text-[#575353] dark:text-slate-300"
          >
            <span>
              OAuth 2.0 Redirect Setup — Google: {oauthStatus.google.configured ? 'Configured' : 'Requires Client Secret'} · Microsoft:{' '}
              {oauthStatus.microsoft.configured ? 'Configured' : 'Requires Client Secret'}
            </span>
            {showOauthNote ? <ChevronUp className="w-4 h-4 shrink-0" /> : <ChevronDown className="w-4 h-4 shrink-0" />}
          </button>
          {showOauthNote && (
            <div className="mt-3 pt-3 border-t border-[#E5E8EA] dark:border-slate-800 space-y-1.5 text-[11px] font-mono text-[#575353] dark:text-slate-400">
              <div>Google Redirect URI: {oauthStatus.google.callbackUrl}</div>
              <div>Microsoft Redirect URI: {oauthStatus.microsoft.callbackUrl}</div>
            </div>
          )}
        </div>
      )}

      <div className={`${ui.card} overflow-hidden`}>
        {loading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="h-10 bg-[#F7F7F7] dark:bg-slate-900/70 rounded animate-pulse" />
            ))}
          </div>
        ) : mailboxes.length === 0 ? (
          <EmptyState
            icon={Mail}
            title="No sending mailboxes connected yet"
            description="Connect Google/Microsoft via OAuth 2.0 or add SpaceMail, Gmail App Password, Zoho, Fastmail, Titan, Yahoo, iCloud, or Custom SMTP/IMAP."
            actionLabel="Connect Mailbox"
            onAction={() => openAdd('spacemail')}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className={ui.tableHeader}>
                  <th className="py-3 px-4 font-medium">Mailbox</th>
                  <th className="py-3 px-3 font-medium">Provider & Mode</th>
                  <th className="py-3 px-3 font-medium">Transport</th>
                  <th className="py-3 px-3 font-medium">Daily Usage</th>
                  <th className="py-3 px-3 font-medium text-right">Total Sent</th>
                  <th className="py-3 px-3 font-medium">Health</th>
                  <th className="py-3 px-3 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className={ui.tableDivider}>
                {mailboxes.map((mb) => {
                  const isOAuth = mb.connection_type === 'oauth2';
                  return (
                    <tr key={mb.id} className={ui.rowHover}>
                      <td className="py-3 px-4">
                        <div className="text-[#0F172A] dark:text-white font-mono font-medium">{mb.email}</div>
                        <div className="text-[#575353] dark:text-slate-500">{mb.display_name || 'Sender'}</div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex flex-col gap-1 items-start">
                          <span
                            className={`inline-block text-[11px] font-medium px-2 py-0.5 rounded border ${
                              isOAuth
                                ? 'bg-[#2671F9]/10 border-[#2671F9]/25 text-[#2671F9]'
                                : mb.provider === 'spacemail'
                                ? 'bg-[#E0F7EB] border-[#0F766E]/25 text-[#0F766E] dark:bg-emerald-950/40 dark:text-emerald-300'
                                : 'bg-[#F7F7F7] dark:bg-slate-900 border-[#E5E8EA] dark:border-slate-700 text-[#575353] dark:text-slate-300'
                            }`}
                          >
                            {providerLabel(mb)}
                          </span>
                          <span className="text-[10px] font-mono text-[#575353] dark:text-slate-500">
                            {isOAuth ? `OAuth 2.0 (${mb.connection_status})` : `SMTP/IMAP (${mb.connection_status})`}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono text-[11px] text-[#575353] dark:text-slate-400">
                        {isOAuth ? (
                          <div>
                            {mb.provider === 'google_oauth' ? 'Gmail REST API (TLS)' : 'Microsoft Graph API (TLS)'}
                          </div>
                        ) : (
                          <>
                            <div>
                              SMTP {mb.smtp_host}:{mb.smtp_port} ({(mb.smtp_encryption || 'ssl').toUpperCase()})
                            </div>
                            <div>
                              IMAP {mb.imap_host}:{mb.imap_port} ({(mb.imap_encryption || 'ssl').toUpperCase()})
                            </div>
                          </>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-mono tabular-nums text-[#0F172A] dark:text-slate-200">
                          {mb.sent_today} / {mb.daily_limit}
                        </div>
                        <div className="w-24 h-1.5 bg-[#E5E8EA] dark:bg-slate-800 rounded mt-1 overflow-hidden">
                          <div
                            className="h-full bg-[#2671F9]"
                            style={{ width: `${Math.min(100, (mb.sent_today / Math.max(1, mb.daily_limit)) * 100)}%` }}
                          />
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-[#0F172A] dark:text-slate-300">
                        {mb.total_sent}
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`capitalize font-semibold ${
                            mb.health_status === 'healthy'
                              ? 'text-[#0F766E] dark:text-emerald-400'
                              : mb.health_status === 'error'
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-[#FEA00A]'
                          }`}
                        >
                          {mb.health_status}
                        </span>
                        {mb.last_error && (
                          <div className="text-[11px] text-rose-600 dark:text-rose-400/80 max-w-[200px] truncate" title={mb.last_error}>
                            {mb.last_error}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <button
                          type="button"
                          onClick={() => handleToggleEnabled(mb)}
                          className={`text-xs font-medium ${
                            mb.is_enabled ? 'text-[#0F766E] dark:text-emerald-400' : 'text-[#575353] dark:text-slate-500'
                          }`}
                        >
                          {mb.is_enabled ? 'Enabled' : 'Disabled'}
                        </button>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => handleTest(mb.id)}
                            disabled={testingId === mb.id}
                            className="text-[#2671F9] hover:underline inline-flex items-center gap-1"
                            title="Verify mailbox authentication & API/SMTP connectivity"
                          >
                            {testingId === mb.id ? (
                              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            )}
                            <span>Test</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openSendTestModal(mb)}
                            className="text-[#0F766E] dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
                            title="Send a real test email from this mailbox"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>Send Test</span>
                          </button>
                          {isOAuth && mb.connection_status === 'connected' && (
                            <button
                              type="button"
                              onClick={() => handleDisconnect(mb)}
                              className="text-[#FEA00A] hover:underline inline-flex items-center gap-1"
                              title="Revoke and clear OAuth tokens"
                            >
                              <Link2Off className="w-3.5 h-3.5" />
                              <span>Disconnect</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEdit(mb)}
                            className="text-[#575353] dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(mb.id)}
                            className="text-[#575353] dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
          <div className={`${ui.card} w-full max-w-2xl p-6 max-h-[90vh] overflow-y-auto space-y-4`}>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#0F172A] dark:text-white font-display">
                {editing ? 'Edit Sending Mailbox' : 'Connect Sending Mailbox'}
              </h2>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="text-[#575353] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!editing && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs pb-2 border-b border-[#E5E8EA] dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => startOAuthConnect('google')}
                  disabled={connectingOauth === 'google'}
                  className={ui.btnSecondary}
                >
                  <Mail className="w-3.5 h-3.5 text-[#2671F9]" />
                  <span>{connectingOauth === 'google' ? 'Opening Google...' : 'Continue with Google (OAuth 2.0)'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => startOAuthConnect('microsoft')}
                  disabled={connectingOauth === 'microsoft'}
                  className={ui.btnSecondary}
                >
                  <Mail className="w-3.5 h-3.5 text-[#5554D4]" />
                  <span>{connectingOauth === 'microsoft' ? 'Opening Microsoft...' : 'Continue with Microsoft (OAuth 2.0)'}</span>
                </button>
              </div>
            )}

            {(!editing || editing.connection_type !== 'oauth2') && (
              <>
                <div className="text-xs">
                  <label className="block text-[#575353] dark:text-slate-400 mb-1.5">Guided Email Provider Preset</label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {presets.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => applyPreset(p.id as SmtpPresetId)}
                        className={`py-2 px-2.5 rounded-lg border font-medium text-left truncate transition ${
                          selectedPreset === p.id
                            ? 'bg-[#2671F9]/10 border-[#2671F9] text-[#2671F9]'
                            : 'bg-[#F7F7F7] dark:bg-[#060913] border-[#E5E8EA] dark:border-slate-800 text-[#575353] dark:text-slate-400'
                        }`}
                      >
                        {p.label.replace(' (Spaceship)', '').replace(' (App Password)', ' App')}
                      </button>
                    ))}
                  </div>
                </div>

                {activePresetInfo && (
                  <div className="bg-[#2671F9]/[0.06] dark:bg-blue-950/25 border border-[#2671F9]/25 rounded-lg p-3.5 text-xs space-y-1 text-[#575353] dark:text-slate-300">
                    <div className="flex items-center gap-2 font-semibold text-[#2671F9]">
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                      <span>{activePresetInfo.label}</span>
                    </div>
                    <p className="leading-relaxed">{activePresetInfo.notes}</p>
                  </div>
                )}
              </>
            )}

            <form onSubmit={handleSave} className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
              <div>
                <label className="block text-[#575353] dark:text-slate-400 mb-1">Email Address *</label>
                <input
                  type="email"
                  required
                  disabled={editing?.connection_type === 'oauth2'}
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder={selectedPreset === 'gmail_app' ? 'yourname@gmail.com' : 'outreach@yourdomain.com'}
                  className={ui.input}
                />
              </div>
              <div>
                <label className="block text-[#575353] dark:text-slate-400 mb-1">Sender Display Name</label>
                <input
                  value={form.display_name}
                  onChange={(e) => setForm({ ...form, display_name: e.target.value })}
                  placeholder="Alex · Acme Outreach"
                  className={ui.input}
                />
              </div>

              {(!editing || editing.connection_type !== 'oauth2') && (
                <>
                  <div>
                    <label className="block text-[#575353] dark:text-slate-400 mb-1">SMTP Host *</label>
                    <input
                      required
                      value={form.smtp_host}
                      onChange={(e) => setForm({ ...form, smtp_host: e.target.value })}
                      className={`${ui.input} font-mono`}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[#575353] dark:text-slate-400 mb-1">SMTP Port</label>
                      <input
                        type="number"
                        required
                        value={form.smtp_port}
                        onChange={(e) => setForm({ ...form, smtp_port: Number(e.target.value) })}
                        className={`${ui.input} font-mono`}
                      />
                    </div>
                    <div>
                      <label className="block text-[#575353] dark:text-slate-400 mb-1">SMTP Encryption</label>
                      <select
                        value={form.smtp_encryption}
                        onChange={(e) => setForm({ ...form, smtp_encryption: e.target.value as EncryptionType })}
                        className={ui.input}
                      >
                        <option value="ssl">SSL / TLS (465)</option>
                        <option value="starttls">STARTTLS (587)</option>
                        <option value="none">None</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-[#575353] dark:text-slate-400 mb-1">SMTP Username</label>
                    <input
                      value={form.smtp_user}
                      onChange={(e) => setForm({ ...form, smtp_user: e.target.value })}
                      placeholder="Defaults to email address"
                      className={ui.input}
                    />
                  </div>
                  <div>
                    <label className="block text-[#575353] dark:text-slate-400 mb-1">
                      {editing
                        ? 'New SMTP / App Password (leave blank to keep)'
                        : selectedPreset === 'gmail_app'
                        ? 'Google 16-Char App Password *'
                        : 'SMTP Password *'}
                    </label>
                    <input
                      type="password"
                      required={!editing}
                      value={form.smtp_pass}
                      onChange={(e) => setForm({ ...form, smtp_pass: e.target.value })}
                      placeholder={editing ? '••••••••' : selectedPreset === 'gmail_app' ? 'abcd efgh ijkl mnop' : 'Mailbox password'}
                      className={`${ui.input} font-mono`}
                    />
                  </div>
                  <div>
                    <label className="block text-[#575353] dark:text-slate-400 mb-1">IMAP Host *</label>
                    <input
                      required
                      value={form.imap_host}
                      onChange={(e) => setForm({ ...form, imap_host: e.target.value })}
                      className={`${ui.input} font-mono`}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[#575353] dark:text-slate-400 mb-1">IMAP Port</label>
                      <input
                        type="number"
                        required
                        value={form.imap_port}
                        onChange={(e) => setForm({ ...form, imap_port: Number(e.target.value) })}
                        className={`${ui.input} font-mono`}
                      />
                    </div>
                    <div>
                      <label className="block text-[#575353] dark:text-slate-400 mb-1">IMAP Encryption</label>
                      <select
                        value={form.imap_encryption}
                        onChange={(e) => setForm({ ...form, imap_encryption: e.target.value as EncryptionType })}
                        className={ui.input}
                      >
                        <option value="ssl">SSL / TLS (993)</option>
                        <option value="starttls">STARTTLS (143)</option>
                        <option value="none">None</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-[#575353] dark:text-slate-400 mb-1">IMAP Username</label>
                    <input
                      value={form.imap_user}
                      onChange={(e) => setForm({ ...form, imap_user: e.target.value })}
                      placeholder="Defaults to email address"
                      className={ui.input}
                    />
                  </div>
                  <div>
                    <label className="block text-[#575353] dark:text-slate-400 mb-1">
                      {editing ? 'New IMAP Password (optional)' : 'IMAP Password (defaults to SMTP / App password)'}
                    </label>
                    <input
                      type="password"
                      value={form.imap_pass}
                      onChange={(e) => setForm({ ...form, imap_pass: e.target.value })}
                      placeholder={editing ? '••••••••' : 'Same as App/SMTP password if blank'}
                      className={`${ui.input} font-mono`}
                    />
                  </div>
                </>
              )}

              <div>
                <label className="block text-[#575353] dark:text-slate-400 mb-1">Daily Sending Limit (Warm-Up Safe Cap)</label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={form.daily_limit}
                  onChange={(e) => setForm({ ...form, daily_limit: Number(e.target.value) })}
                  className={`${ui.input} font-mono`}
                />
              </div>
              <div className="flex items-end pb-2">
                <label className="flex items-center gap-2 text-[#0F172A] dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.is_enabled}
                    onChange={(e) => setForm({ ...form, is_enabled: e.target.checked })}
                  />
                  <span>Enable for campaign sending & reply polling</span>
                </label>
              </div>
              <div className="sm:col-span-2 flex justify-end gap-3 pt-2">
                <button type="button" onClick={() => setShowModal(false)} className={ui.btnSecondary}>
                  Cancel
                </button>
                <button type="submit" className={ui.btnPrimary}>
                  {editing ? 'Save Mailbox' : 'Encrypt & Connect'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {sendTestTarget && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
          <div className={`${ui.card} w-full max-w-lg p-6 space-y-4`}>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#0F172A] dark:text-white font-display">
                Send Test Email from {sendTestTarget.email}
              </h2>
              <button
                type="button"
                onClick={() => setSendTestTarget(null)}
                className="text-[#575353] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSendTestEmail} className="space-y-3 text-xs">
              <div>
                <label className="block text-[#575353] dark:text-slate-400 mb-1">Recipient Email *</label>
                <input
                  type="email"
                  required
                  value={testToEmail}
                  onChange={(e) => setTestToEmail(e.target.value)}
                  placeholder="your-other-inbox@gmail.com"
                  className={ui.input}
                />
              </div>
              <div>
                <label className="block text-[#575353] dark:text-slate-400 mb-1">Subject</label>
                <input required value={testSubject} onChange={(e) => setTestSubject(e.target.value)} className={ui.input} />
              </div>
              <div>
                <label className="block text-[#575353] dark:text-slate-400 mb-1">Plain-Text Body</label>
                <textarea
                  rows={4}
                  required
                  value={testBody}
                  onChange={(e) => setTestBody(e.target.value)}
                  className={ui.input}
                />
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button type="button" onClick={() => setSendTestTarget(null)} className={ui.btnSecondary}>
                  Cancel
                </button>
                <button type="submit" disabled={sendingTest} className={ui.btnPrimary}>
                  {sendingTest ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  <span>{sendingTest ? 'Sending...' : 'Send Test Email'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
