import React, { useEffect, useMemo, useState } from 'react';
import { Archive, Bell, MailOpen, RefreshCw, Search, Send } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { Conversation, Lead, LeadResearch, Message } from '../types.ts';
import { PageHeader, ui } from './ui/Primitives.tsx';

interface InboxPageProps {
  refreshSignal: number;
}

const FILTER_TABS = [
  'All',
  'Interested',
  'Meeting request',
  'Positive',
  'Question',
  'Objection',
  'Archived',
];

export function InboxPage({ refreshSignal }: InboxPageProps) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [thread, setThread] = useState<{
    conversation: Conversation;
    messages: Message[];
    lead: Lead | null;
    research: LeadResearch | null;
  } | null>(null);
  const [filter, setFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [testingDiscord, setTestingDiscord] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);

  const loadConversations = async () => {
    const res = await apiFetch<{ conversations: Conversation[] }>('/api/inbox/conversations');
    setConversations(res.conversations);
    if (!selectedId && res.conversations.length > 0) {
      setSelectedId(res.conversations[0].id);
    }
  };

  const loadThread = async (id: string) => {
    const res = await apiFetch<{
      conversation: Conversation;
      messages: Message[];
      lead: Lead | null;
      research: LeadResearch | null;
    }>(`/api/inbox/conversations/${id}`);
    setThread(res);
    if (!res.conversation.is_read) {
      await apiFetch(`/api/inbox/conversations/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_read: true }),
      });
      setConversations((prev) => prev.map((c) => (c.id === id ? { ...c, is_read: true } : c)));
    }
  };

  useEffect(() => {
    loadConversations().catch(() => {});
  }, [refreshSignal]);

  useEffect(() => {
    if (selectedId) {
      loadThread(selectedId).catch(() => {});
    }
  }, [selectedId, refreshSignal]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return conversations.filter((c) => {
      if (filter === 'Archived') {
        if (!c.is_archived) return false;
      } else {
        if (c.is_archived) return false;
        if (filter !== 'All' && c.classification !== filter) return false;
      }
      if (!q) return true;
      return [c.prospect_name, c.prospect_email, c.subject, c.classification]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [conversations, filter, search]);

  const handleSyncImap = async () => {
    setSyncing(true);
    setBanner(null);
    try {
      const res = await apiFetch<{ ok: boolean; ingested: number; errors: string[] }>('/api/inbox/sync', {
        method: 'POST',
      });
      setBanner(
        res.errors.length > 0
          ? `Sync finished with errors: ${res.errors.join('; ')}`
          : `IMAP synced. ${res.ingested} new message(s) ingested.`
      );
      await loadConversations();
      if (selectedId) await loadThread(selectedId);
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'IMAP sync failed.');
    } finally {
      setSyncing(false);
    }
  };

  const handleTestDiscord = async () => {
    setTestingDiscord(true);
    setBanner(null);
    try {
      const res = await apiFetch<{ sent: boolean; error?: string }>('/api/settings/test-discord', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setBanner(
        res.sent
          ? 'Test notification delivered to your Discord webhook channel.'
          : `Discord alert skipped: ${res.error || 'Add your Discord Webhook URL in Settings first.'}`
      );
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Discord test failed.');
    } finally {
      setTestingDiscord(false);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId || !replyText.trim()) return;
    setSending(true);
    setBanner(null);
    try {
      await apiFetch(`/api/inbox/conversations/${selectedId}/reply`, {
        method: 'POST',
        body: JSON.stringify({ bodyText: replyText }),
      });
      setReplyText('');
      await loadThread(selectedId);
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Failed to send reply.');
    } finally {
      setSending(false);
    }
  };

  const toggleArchive = async (conv: Conversation) => {
    await apiFetch(`/api/inbox/conversations/${conv.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ is_archived: !conv.is_archived }),
    });
    await loadConversations();
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Unified Reply Inbox"
        description="All IMAP prospect replies, AI intent classifications, and real-time Discord reply alerts."
        actions={
          <>
            <button type="button" onClick={handleTestDiscord} disabled={testingDiscord} className={ui.btnSecondary}>
              <Bell className="w-3.5 h-3.5 text-[#5554D4]" />
              <span>{testingDiscord ? 'Sending Alert...' : 'Test Discord Alert'}</span>
            </button>
            <button type="button" onClick={handleSyncImap} disabled={syncing} className={ui.btnPrimary}>
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? 'Polling IMAP...' : 'Sync Inbox Now'}</span>
            </button>
          </>
        }
      />

      {banner && (
        <div className={`${ui.card} px-4 py-2.5 text-xs text-[#0F172A] dark:text-slate-200`}>{banner}</div>
      )}

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-white dark:bg-[#0B101E] border border-[#E5E8EA] dark:border-slate-800/80 rounded-lg">
          {FILTER_TABS.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setFilter(t)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                filter === t
                  ? 'bg-[#2671F9] text-white'
                  : 'text-[#575353] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-slate-200'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
        <div className="relative w-64">
          <Search className="w-3.5 h-3.5 text-[#575353] dark:text-slate-500 absolute left-3 top-2.5" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search conversations..."
            className={`${ui.input} pl-8`}
          />
        </div>
      </div>

      {/* 3-Pane Inbox Workspace */}
      <div className={`grid grid-cols-1 lg:grid-cols-12 ${ui.card} overflow-hidden min-h-[580px]`}>
        {/* Left List */}
        <div className={`lg:col-span-4 border-b lg:border-b-0 lg:border-r border-[#E5E8EA] dark:border-slate-800/80 ${ui.tableDivider} max-h-[640px] overflow-y-auto`}>
          {filtered.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#575353] dark:text-slate-500">
              No conversations in this view. Outbound emails and IMAP replies appear here automatically.
            </div>
          ) : (
            filtered.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedId(c.id)}
                className={`w-full text-left p-4 transition-colors ${
                  selectedId === c.id
                    ? 'bg-[#2671F9]/[0.07] dark:bg-blue-950/25'
                    : 'hover:bg-[#F7F7F7] dark:hover:bg-slate-900/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span
                    className={`font-semibold truncate ${
                      c.is_read ? 'text-[#575353] dark:text-slate-200' : 'text-[#0F172A] dark:text-white'
                    }`}
                  >
                    {c.prospect_name || c.prospect_email}
                  </span>
                  <span className="text-[11px] font-mono text-[#575353] dark:text-slate-500 shrink-0">
                    {new Date(c.last_message_at).toLocaleDateString()}
                  </span>
                </div>
                <div className="text-xs text-[#575353] dark:text-slate-400 truncate mt-1">{c.subject}</div>
                <div className="mt-1.5 text-[11px] flex items-center gap-2">
                  <span
                    className={
                      ['Interested', 'Positive', 'Meeting request'].includes(c.classification)
                        ? 'text-[#0F766E] dark:text-emerald-400 font-semibold'
                        : ['Bounce', 'Unsubscribe', 'Not interested'].includes(c.classification)
                        ? 'text-rose-600 dark:text-rose-400 font-medium'
                        : 'text-[#2671F9] font-medium'
                    }
                  >
                    {c.classification}
                  </span>
                  <span className="text-[#575353]/40 dark:text-slate-600" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-[#575353] dark:text-slate-500 truncate">{c.campaign_name || 'Outreach'}</span>
                </div>
              </button>
            ))
          )}
        </div>

        {/* Center Thread */}
        <div className="lg:col-span-5 border-b lg:border-b-0 lg:border-r border-[#E5E8EA] dark:border-slate-800/80 flex flex-col max-h-[640px]">
          {!thread ? (
            <div className="flex-1 flex items-center justify-center p-8 text-xs text-[#575353] dark:text-slate-500">
              Select a conversation to view full thread and reply.
            </div>
          ) : (
            <>
              <div className="p-4 border-b border-[#E5E8EA] dark:border-slate-800/80 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#0F172A] dark:text-white truncate">
                    {thread.conversation.subject}
                  </div>
                  <div className="text-xs text-[#575353] dark:text-slate-400 font-mono truncate">
                    {thread.conversation.prospect_email}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      apiFetch(`/api/inbox/conversations/${thread.conversation.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ is_read: !thread.conversation.is_read }),
                      }).then(() => loadConversations())
                    }
                    className="p-1.5 text-[#575353] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white"
                    title="Toggle Read"
                  >
                    <MailOpen className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleArchive(thread.conversation)}
                    className="p-1.5 text-[#575353] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white"
                    title="Archive"
                  >
                    <Archive className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {thread.messages.map((m) => (
                  <div
                    key={m.id}
                    className={`p-3.5 rounded-lg border text-xs space-y-1.5 ${
                      m.direction === 'outbound'
                        ? 'bg-[#FAFAFB] dark:bg-[#060913] border-[#E5E8EA] dark:border-slate-800/80 ml-4'
                        : 'bg-[#2671F9]/[0.05] dark:bg-slate-900/70 border-[#2671F9]/20 dark:border-slate-700/80 mr-4'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px] text-[#575353] dark:text-slate-400">
                      <span className="font-mono">
                        {m.direction === 'outbound' ? `Sent from ${m.from_email}` : `From ${m.from_email}`}
                      </span>
                      <span className="font-mono">{new Date(m.received_at).toLocaleString()}</span>
                    </div>
                    <div className="text-[#0F172A] dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                      {m.body_text}
                    </div>
                  </div>
                ))}
              </div>

              <form onSubmit={handleSendReply} className="p-4 border-t border-[#E5E8EA] dark:border-slate-800/80 space-y-2.5">
                <textarea
                  rows={3}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Write a manual reply via connected mailbox..."
                  className={ui.input}
                />
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-[#575353] dark:text-slate-500">
                    Auto-reply disabled by policy · Manual approval required
                  </span>
                  <button type="submit" disabled={sending || !replyText.trim()} className={ui.btnPrimary}>
                    <Send className="w-3.5 h-3.5" />
                    <span>{sending ? 'Sending...' : 'Send Reply'}</span>
                  </button>
                </div>
              </form>
            </>
          )}
        </div>

        {/* Right Prospect Intelligence */}
        <div className="lg:col-span-3 p-4 space-y-4 text-xs overflow-y-auto max-h-[640px]">
          {!thread ? (
            <div className="text-[#575353] dark:text-slate-500">
              Prospect details and AI classification appear here.
            </div>
          ) : (
            <>
              <div>
                <h3 className="font-semibold text-[#0F172A] dark:text-white mb-1">AI Reply Classification</h3>
                <div className="text-[#2671F9] font-semibold">
                  {thread.conversation.classification} ({thread.conversation.classification_confidence}%)
                </div>
                {thread.conversation.classification_reason && (
                  <p className="text-[#575353] dark:text-slate-400 mt-1 leading-relaxed">
                    {thread.conversation.classification_reason}
                  </p>
                )}
              </div>

              {thread.lead && (
                <div className="pt-3 border-t border-[#E5E8EA] dark:border-slate-800/70 space-y-1.5">
                  <h3 className="font-semibold text-[#0F172A] dark:text-white">Prospect Info</h3>
                  <div className="text-[#0F172A] dark:text-slate-300 font-medium">
                    {thread.lead.company_name || 'Unknown Company'}
                  </div>
                  <div className="text-[#575353] dark:text-slate-400">
                    {thread.lead.industry} · {thread.lead.location || thread.lead.country}
                  </div>
                  {thread.lead.phone && (
                    <div className="text-[#575353] dark:text-slate-400 font-mono">{thread.lead.phone}</div>
                  )}
                  {thread.lead.website && (
                    <div className="text-[#2671F9] truncate">{thread.lead.website}</div>
                  )}
                </div>
              )}

              {thread.research && (
                <div className="pt-3 border-t border-[#E5E8EA] dark:border-slate-800/70 space-y-2">
                  <h3 className="font-semibold text-[#0F172A] dark:text-white">Research Summary</h3>
                  <p className="text-[#575353] dark:text-slate-400 leading-relaxed">
                    {thread.research.company_overview}
                  </p>
                  {thread.research.main_services.length > 0 && (
                    <div className="text-[#0F172A] dark:text-slate-300">
                      Services: {thread.research.main_services.slice(0, 4).join(', ')}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
