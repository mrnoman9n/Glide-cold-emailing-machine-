import React, { useEffect, useState } from 'react';
import { Check, Copy, Database, Play, Save, ShieldCheck, UserPlus, Webhook } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';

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
    created_at: string;
  }>;
}

export function SettingsPage() {
  const [data, setData] = useState<SettingsPayload | null>(null);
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

  const load = async () => {
    const res = await apiFetch<SettingsPayload>('/api/settings');
    setData(res);
    setDefaultTz(res.settings.default_timezone);
    setDefaultLimit(res.settings.default_daily_limit);
    setWinStart(res.settings.sending_window_start);
    setWinEnd(res.settings.sending_window_end);
    setSupabaseUrl(res.settings.database.supabaseUrl || '');
  };

  useEffect(() => {
    load();
  }, []);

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
      await load();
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
    await load();
    setBanner({ type: res.ok ? 'ok' : 'err', text: res.message });
  };

  const handleTestDiscord = async () => {
    setBanner(null);
    const res = await apiFetch<{ sent: boolean; error?: string }>('/api/settings/test-discord', {
      method: 'POST',
      body: JSON.stringify({ webhookUrl: discordWebhook.trim() || undefined }),
    });
    setDiscordWebhook('');
    await load();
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
    await load();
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
      await load();
      setBanner({ type: 'ok', text: `Team member ${teamEmail} added.` });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to add member.' });
    }
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <h1 className="text-xl font-semibold text-white tracking-tight">Settings & Infrastructure</h1>
        <p className="text-sm text-slate-400 mt-0.5">
          Configure Supabase PostgreSQL, Firecrawl website research, Discord webhooks, sending defaults, and team access.
        </p>
      </div>

      {banner && (
        <div
          className={`text-xs px-4 py-2.5 rounded-lg border ${
            banner.type === 'ok'
              ? 'bg-emerald-950/30 border-emerald-500/30 text-emerald-300'
              : 'bg-rose-950/30 border-rose-500/30 text-rose-300'
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* Environment & Security Overview */}
      <div className="bg-[#0B101E] border border-slate-800/80 rounded-lg p-5 space-y-3 text-xs">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <ShieldCheck className="w-4 h-4 text-blue-400" />
          <span>Server Runtime & Security Status</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
          <div className="border border-slate-800/70 rounded-lg p-3.5">
            <div className="text-slate-400">Google Gemini API</div>
            <div className={`mt-1 font-medium ${data?.settings.geminiConfigured ? 'text-emerald-400' : 'text-amber-400'}`}>
              {data?.settings.geminiConfigured ? 'Ready via server secret' : 'Missing GEMINI_API_KEY secret'}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              Swap or upgrade keys anytime in AI Studio Settings → Secrets.
            </div>
          </div>
          <div className="border border-slate-800/70 rounded-lg p-3.5">
            <div className="text-slate-400">Credential Encryption</div>
            <div className={`mt-1 font-medium ${data?.settings.encryptionConfigured ? 'text-emerald-400' : 'text-amber-400'}`}>
              {data?.settings.encryptionConfigured ? 'ENCRYPTION_KEY active (AES-256-GCM)' : 'Using local runtime key (set ENCRYPTION_KEY)'}
            </div>
          </div>
          <div className="border border-slate-800/70 rounded-lg p-3.5">
            <div className="text-slate-400">Active Persistence Driver</div>
            <div className="mt-1 font-mono text-slate-200">
              {data?.settings.database.driver === 'supabase' ? 'Supabase PostgreSQL + pgvector' : 'Local SQLite (Persistent)'}
            </div>
          </div>
        </div>
      </div>

      {/* Supabase Configuration */}
      <div className="bg-[#0B101E] border border-slate-800/80 rounded-lg p-5 space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-blue-400" />
            <h2 className="text-sm font-semibold text-white">Supabase PostgreSQL & pgvector</h2>
          </div>
          <button
            onClick={handleLoadSchema}
            className="text-blue-400 hover:text-blue-300 font-medium"
          >
            {showSchema ? 'Hide supabase/schema.sql' : 'View / Copy supabase/schema.sql'}
          </button>
        </div>

        <p className="text-slate-400 leading-relaxed">{data?.settings.database.message}</p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-slate-400 mb-1">Supabase Project URL</label>
            <input
              value={supabaseUrl}
              onChange={(e) => setSupabaseUrl(e.target.value)}
              placeholder="https://your-project.supabase.co"
              className="w-full bg-[#060913] border border-slate-800 rounded-lg px-3 py-2 text-white font-mono"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">
              Supabase Secret Key {data?.settings.database.supabaseConfigured ? '(Configured — enter to replace)' : ''}
            </label>
            <input
              type="password"
              value={supabaseSecret}
              onChange={(e) => setSupabaseSecret(e.target.value)}
              placeholder="sb_secret_..."
              className="w-full bg-[#060913] border border-slate-800 rounded-lg px-3 py-2 text-white font-mono"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            onClick={handleVerifySupabase}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white font-medium rounded-lg inline-flex items-center gap-2"
          >
            <Play className="w-3.5 h-3.5 text-emerald-400" />
            <span>Save & Verify Supabase Connection</span>
          </button>
        </div>

        {showSchema && schemaSql && (
          <div className="border border-slate-800 rounded-lg bg-[#060913] p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Paste this into Supabase Dashboard → SQL Editor → Run</span>
              <button
                onClick={handleCopySql}
                className="px-3 py-1 bg-slate-800 hover:bg-slate-700 text-white rounded inline-flex items-center gap-1.5"
              >
                {copiedSql ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedSql ? 'Copied' : 'Copy SQL'}</span>
              </button>
            </div>
            <pre className="max-h-64 overflow-y-auto text-[11px] font-mono text-slate-300 leading-relaxed">
              {schemaSql}
            </pre>
          </div>
        )}
      </div>

      {/* Firecrawl, Discord & Sending Defaults */}
      <form onSubmit={handleSaveGeneral} className="bg-[#0B101E] border border-slate-800/80 rounded-lg p-5 space-y-4 text-xs">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <Webhook className="w-4 h-4 text-blue-400" />
          <span>Integrations & Sending Defaults</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-slate-400 mb-1">
              Firecrawl API Key {data?.settings.firecrawlConfigured ? '(Configured)' : '(Not Configured)'}
            </label>
            <div className="flex gap-2">
              <input
                type="password"
                value={firecrawlKey}
                onChange={(e) => setFirecrawlKey(e.target.value)}
                placeholder={data?.settings.firecrawlConfigured ? '•••••••• (saved encrypted)' : 'fc-...'}
                className="flex-1 bg-[#060913] border border-slate-800 rounded-lg px-3 py-2 text-white font-mono"
              />
              <button
                type="button"
                onClick={handleTestFirecrawl}
                className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg whitespace-nowrap"
              >
                Test Firecrawl
              </button>
            </div>
          </div>

          <div>
            <label className="block text-slate-400 mb-1">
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
                className="flex-1 bg-[#060913] border border-slate-800 rounded-lg px-3 py-2 text-white font-mono"
              />
              <button
                type="button"
                onClick={handleTestDiscord}
                className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg whitespace-nowrap"
              >
                Test Discord
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-800/70">
          <div>
            <label className="block text-slate-400 mb-1">Default Timezone</label>
            <select
              value={defaultTz}
              onChange={(e) => setDefaultTz(e.target.value)}
              className="w-full bg-[#060913] border border-slate-800 rounded-lg px-3 py-2 text-white"
            >
              <option value="America/New_York">America/New_York</option>
              <option value="America/Chicago">America/Chicago</option>
              <option value="America/Denver">America/Denver</option>
              <option value="America/Los_Angeles">America/Los_Angeles</option>
              <option value="Europe/London">Europe/London</option>
            </select>
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Default Daily Limit</label>
            <input
              type="number"
              value={defaultLimit}
              onChange={(e) => setDefaultLimit(Number(e.target.value))}
              className="w-full bg-[#060913] border border-slate-800 rounded-lg px-3 py-2 text-white font-mono"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Window Start</label>
            <input
              type="time"
              value={winStart}
              onChange={(e) => setWinStart(e.target.value)}
              className="w-full bg-[#060913] border border-slate-800 rounded-lg px-3 py-2 text-white font-mono"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Window End</label>
            <input
              type="time"
              value={winEnd}
              onChange={(e) => setWinEnd(e.target.value)}
              className="w-full bg-[#060913] border border-slate-800 rounded-lg px-3 py-2 text-white font-mono"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white font-medium rounded-lg inline-flex items-center gap-2"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save Settings</span>
          </button>
        </div>
      </form>

      {/* Team Collaboration */}
      <div className="bg-[#0B101E] border border-slate-800/80 rounded-lg p-5 space-y-4 text-xs">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <UserPlus className="w-4 h-4 text-blue-400" />
          <span>Team Collaboration</span>
        </div>

        <form onSubmit={handleAddTeamUser} className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
          <input
            required
            value={teamName}
            onChange={(e) => setTeamName(e.target.value)}
            placeholder="Full Name"
            className="bg-[#060913] border border-slate-800 rounded-lg px-3 py-2 text-white"
          />
          <input
            type="email"
            required
            value={teamEmail}
            onChange={(e) => setTeamEmail(e.target.value)}
            placeholder="teammate@glidemedia.co"
            className="bg-[#060913] border border-slate-800 rounded-lg px-3 py-2 text-white"
          />
          <input
            type="password"
            required
            minLength={8}
            value={teamPass}
            onChange={(e) => setTeamPass(e.target.value)}
            placeholder="Password (min 8)"
            className="bg-[#060913] border border-slate-800 rounded-lg px-3 py-2 text-white"
          />
          <select
            value={teamRole}
            onChange={(e) => setTeamRole(e.target.value as 'member' | 'admin')}
            className="bg-[#060913] border border-slate-800 rounded-lg px-3 py-2 text-white"
          >
            <option value="member">Member</option>
            <option value="admin">Admin</option>
          </select>
          <button type="submit" className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-white font-medium rounded-lg">
            Add User
          </button>
        </form>

        <div className="divide-y divide-slate-800/60">
          {data?.teamUsers.map((u) => (
            <div key={u.id} className="py-2.5 flex items-center justify-between">
              <div>
                <span className="text-white font-medium">{u.full_name}</span>
                <span className="text-slate-500 mx-2" aria-hidden="true">·</span>
                <span className="text-slate-400 font-mono">{u.email}</span>
              </div>
              <span className="capitalize text-slate-400">{u.role}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
