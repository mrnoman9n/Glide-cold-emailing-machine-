import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  BookOpen,
  Bot,
  Building2,
  CreditCard,
  DollarSign,
  FileText,
  Globe,
  HelpCircle,
  Inbox,
  Layers,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Mail,
  Menu,
  Play,
  Plug,
  Plus,
  Search,
  Send,
  Server,
  Settings,
  ShieldBan,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { AgentStudioPage } from './components/AgentStudioPage.tsx';
import { AnalyticsPage, SuppressionPage } from './components/AnalyticsSuppressionPage.tsx';
import { AuthGate, type AuthMode } from './components/AuthGate.tsx';
import { BrandMark, ThemeToggle, type ThemeMode } from './components/BrandMark.tsx';
import { CampaignsPage } from './components/CampaignsPage.tsx';
import { InboxPage } from './components/InboxPage.tsx';
import { KnowledgeBasePage } from './components/KnowledgeBasePage.tsx';
import { LeadsPage } from './components/LeadsPage.tsx';
import { MailboxesPage } from './components/MailboxesPage.tsx';
import { OverviewPage } from './components/OverviewPage.tsx';
import { PublicSite } from './components/PublicSite.tsx';
import { SettingsPage } from './components/SettingsPage.tsx';
import { SuperAdminView } from './components/SuperAdminViews.tsx';
import { ui } from './components/ui/Primitives.tsx';
import {
  AIAssistantPage,
  AIResearchPage,
  EmailSequencesPage,
  HelpSupportPage,
  SubscriptionPage,
  TemplatesPage,
} from './components/WorkspaceViews.tsx';
import { apiFetch, setAuthToken } from './lib/api.ts';
import { useRealtimeSocket, type RealtimeEvent } from './lib/ws.ts';
import type { OverviewResponse, PageKey, SafeUser } from './types.ts';

interface NavSection {
  title: string;
  items: Array<{ key: PageKey; label: string; icon: React.ComponentType<{ className?: string }> }>;
}

const CUSTOMER_NAV_SECTIONS: NavSection[] = [
  {
    title: 'Overview',
    items: [{ key: 'overview', label: 'Dashboard', icon: LayoutDashboard }],
  },
  {
    title: 'Outreach',
    items: [
      { key: 'leads', label: 'Leads', icon: Users },
      { key: 'ai_research', label: 'AI Research', icon: Globe },
      { key: 'campaigns', label: 'Campaigns', icon: Send },
      { key: 'sequences', label: 'Email Sequences', icon: Layers },
      { key: 'mailboxes', label: 'Mailboxes', icon: Mail },
      { key: 'inbox', label: 'Reply Inbox', icon: Inbox },
    ],
  },
  {
    title: 'Intelligence',
    items: [
      { key: 'ai_assistant', label: 'AI Assistant', icon: Bot },
      { key: 'templates', label: 'Templates', icon: FileText },
      { key: 'analytics', label: 'Analytics', icon: BarChart3 },
    ],
  },
  {
    title: 'Workspace',
    items: [
      { key: 'team', label: 'Team Members', icon: Users },
      { key: 'integrations', label: 'Integrations', icon: Plug },
      { key: 'suppression', label: 'Suppression', icon: ShieldBan },
    ],
  },
  {
    title: 'Account',
    items: [
      { key: 'subscription', label: 'Subscription', icon: CreditCard },
      { key: 'settings', label: 'Settings', icon: Settings },
      { key: 'support', label: 'Help & Support', icon: HelpCircle },
    ],
  },
];

const SUPER_ADMIN_SECTION: NavSection = {
  title: 'Super Admin',
  items: [
    { key: 'admin_dashboard', label: 'Admin Dashboard', icon: ShieldCheck },
    { key: 'admin_users', label: 'Users & Orgs', icon: Building2 },
    { key: 'admin_subscriptions', label: 'Subscriptions', icon: CreditCard },
    { key: 'admin_revenue', label: 'Revenue', icon: DollarSign },
    { key: 'admin_usage', label: 'Usage Analytics', icon: Activity },
    { key: 'admin_monitoring', label: 'System Monitoring', icon: Server },
    { key: 'admin_support', label: 'Support', icon: LifeBuoy },
    { key: 'admin_settings', label: 'Platform Settings', icon: Settings },
  ],
};

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>('light');
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<SafeUser | null>(null);
  const [hasUsers, setHasUsers] = useState<boolean>(true);
  const [showAuth, setShowAuth] = useState(false);
  const [authMode, setAuthMode] = useState<AuthMode>('login');
  const [initialVerifyToken, setInitialVerifyToken] = useState('');
  const [initialResetToken, setInitialResetToken] = useState('');

  const [activePage, setActivePage] = useState<PageKey>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [quickSearch, setQuickSearch] = useState('');

  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [runningTick, setRunningTick] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const vToken = params.get('verifyToken');
    const rToken = params.get('resetToken');
    if (vToken) {
      setInitialVerifyToken(vToken);
      setAuthMode('verify');
      setShowAuth(true);
      window.history.replaceState({}, '', window.location.pathname);
    } else if (rToken) {
      setInitialResetToken(rToken);
      setAuthMode('reset');
      setShowAuth(true);
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  useEffect(() => {
    if (!token) {
      apiFetch<{ hasUsers: boolean }>('/api/auth/status')
        .then((res) => setHasUsers(res.hasUsers))
        .catch(() => setHasUsers(true));
    }
  }, [token]);

  const toggleTheme = () => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));

  const loadOverview = useCallback(async () => {
    if (!token) return;
    setOverviewLoading(true);
    try {
      const data = await apiFetch<OverviewResponse>('/api/analytics/overview');
      setOverview(data);
    } catch {
      // handled gracefully
    } finally {
      setOverviewLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (token) {
      loadOverview();
    }
  }, [token, refreshSignal, loadOverview]);

  const handleRealtimeEvent = useCallback((evt: RealtimeEvent) => {
    if (evt.event === 'ws:connected') return;
    setRefreshSignal((s) => s + 1);
    if (evt.event === 'reply:received') {
      const p = evt.payload as { classification?: string };
      setToast(`New reply received (${p.classification || 'Classified'})`);
      setTimeout(() => setToast(null), 5000);
    } else if (evt.event === 'email:sent') {
      setToast('Scheduled email sent via connected mailbox');
      setTimeout(() => setToast(null), 4000);
    } else if (evt.event === 'lead:researched') {
      setToast('Prospect website research completed');
      setTimeout(() => setToast(null), 4000);
    }
  }, []);

  const { status: wsStatus } = useRealtimeSocket(token, handleRealtimeEvent);

  const handleAuthenticated = (newToken: string, loggedUser: SafeUser) => {
    setAuthToken(newToken);
    setToken(newToken);
    setUser(loggedUser);
    setShowAuth(false);
    setActivePage('overview');
  };

  const handleLogout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setToken(null);
    setUser(null);
    setOverview(null);
    setShowAuth(false);
  };

  const handleRunWorkerTick = async () => {
    setRunningTick(true);
    try {
      const res = await apiFetch<{ jobsProcessed: number; emailsSent: number }>('/api/worker/tick', {
        method: 'POST',
      });
      setToast(`Worker processed ${res.jobsProcessed} job(s), sent ${res.emailsSent} email(s).`);
      setTimeout(() => setToast(null), 4000);
      setRefreshSignal((s) => s + 1);
    } finally {
      setRunningTick(false);
    }
  };

  if (!token || !user) {
    if (showAuth) {
      return (
        <AuthGate
          initialMode={authMode}
          initialVerifyToken={initialVerifyToken}
          initialResetToken={initialResetToken}
          hasUsersKnown={hasUsers}
          theme={theme}
          onToggleTheme={toggleTheme}
          onBackToSite={() => setShowAuth(false)}
          onAuthenticated={handleAuthenticated}
        />
      );
    }
    return (
      <PublicSite
        theme={theme}
        onToggleTheme={toggleTheme}
        hasUsers={hasUsers}
        onOpenAuth={(mode) => {
          setAuthMode(mode);
          setShowAuth(true);
        }}
      />
    );
  }

  const isSuperAdmin = user.platform_role === 'super_admin';
  const sections: NavSection[] = isSuperAdmin
    ? [...CUSTOMER_NAV_SECTIONS, SUPER_ADMIN_SECTION]
    : CUSTOMER_NAV_SECTIONS;

  const extraRoutes: Array<{ key: PageKey; label: string }> = [
    { key: 'knowledge', label: 'Knowledge Base' },
    { key: 'agents', label: 'AI Agent Studio' },
  ];
  const allItems = [...sections.flatMap((s) => s.items), ...extraRoutes];
  const currentNav = allItems.find((n) => n.key === activePage);

  const getBadgeCount = (key: PageKey): number => {
    if (!overview) return 0;
    if (key === 'leads') return overview.kpis.totalLeads;
    if (key === 'campaigns') return overview.kpis.activeCampaigns;
    if (key === 'inbox') return overview.kpis.interestedProspects;
    return 0;
  };

  const handleQuickSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = quickSearch.trim().toLowerCase();
    if (!q) return;
    const matchedNav = allItems.find((item) => item.label.toLowerCase().includes(q));
    if (matchedNav) {
      setActivePage(matchedNav.key);
      return;
    }
    setActivePage('leads');
  };

  const renderSidebarNav = (closeDrawer?: () => void) => (
    <nav className="flex-1 px-3 py-4 space-y-5 overflow-y-auto">
      {sections.map((section) => (
        <div key={section.title} className="space-y-1">
          <div className="px-3 pb-1 text-[11px] font-semibold tracking-wider uppercase text-[#575353]/80 dark:text-slate-500">
            {section.title}
          </div>
          {section.items.map((item) => {
            const Icon = item.icon;
            const active =
              activePage === item.key ||
              (item.key === 'ai_assistant' && (activePage === 'agents' || activePage === 'knowledge'));
            const count = getBadgeCount(item.key);
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  setActivePage(item.key);
                  closeDrawer?.();
                }}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium rounded-lg transition-all whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2671F9]/40 ${
                  active
                    ? 'bg-white dark:bg-[#0F1629] border border-[#E5E8EA] dark:border-slate-700/80 text-[#0F172A] dark:text-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]'
                    : 'border border-transparent text-[#575353] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-slate-100 hover:bg-[#F7F7F7] dark:hover:bg-slate-900/60'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      active ? 'text-[#2671F9]' : 'text-[#575353] dark:text-slate-400'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                {count > 0 && (
                  <span className="font-mono tabular-nums text-[11px] px-1.5 py-0.5 rounded bg-[#F7F7F7] dark:bg-slate-800 text-[#575353] dark:text-slate-400">
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      ))}
    </nav>
  );

  const initials = user.full_name
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="min-h-screen bg-[#F7F7F7] dark:bg-[#060913] text-[#0F172A] dark:text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-[252px] md:flex-col md:fixed md:inset-y-0 bg-white dark:bg-[#080C18] border-r border-[#E5E8EA] dark:border-slate-800/80">
        <div className="h-16 px-5 flex items-center justify-between border-b border-[#E5E8EA] dark:border-slate-800/80">
          <BrandMark size="sm" />
          <span className="text-[10px] font-medium px-2 py-0.5 rounded bg-[#F7F7F7] dark:bg-slate-900 border border-[#E5E8EA] dark:border-slate-800 text-[#575353] dark:text-slate-400">
            Workspace
          </span>
        </div>

        {renderSidebarNav()}

        <div className="p-4 border-t border-[#E5E8EA] dark:border-slate-800/80 flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-full bg-[#2671F9] text-white font-semibold flex items-center justify-center shrink-0 text-[11px]">
              {initials || 'GL'}
            </div>
            <div className="min-w-0">
              <div className="font-semibold text-[#0F172A] dark:text-slate-200 truncate">{user.full_name}</div>
              <div className="text-[11px] text-[#575353] dark:text-slate-500 truncate">
                {user.organization_name} · {user.workspace_role === 'workspace_owner' ? 'owner' : 'member'}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            title="Sign out"
            aria-label="Sign out"
            className="p-1.5 text-[#575353] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white rounded-lg hover:bg-[#F7F7F7] dark:hover:bg-slate-800 shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div className="w-68 bg-white dark:bg-[#080C18] border-r border-[#E5E8EA] dark:border-slate-800 flex flex-col">
            <div className="h-16 px-4 flex items-center justify-between border-b border-[#E5E8EA] dark:border-slate-800">
              <BrandMark size="sm" />
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-[#575353] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {renderSidebarNav(() => setMobileMenuOpen(false))}
            <div className="p-4 border-t border-[#E5E8EA] dark:border-slate-800 flex items-center justify-between text-xs">
              <span className="truncate font-medium">{user.email}</span>
              <button
                type="button"
                onClick={handleLogout}
                className="text-[#575353] dark:text-slate-400 hover:text-rose-600 inline-flex items-center gap-1"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign out</span>
              </button>
            </div>
          </div>
          <div className="flex-1 bg-black/50" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Main Content Viewport */}
      <div className="flex-1 md:pl-[252px] flex flex-col min-w-0">
        <header className="h-16 px-6 border-b border-[#E5E8EA] dark:border-slate-800/80 bg-white/95 dark:bg-[#080C18]/90 backdrop-blur sticky top-0 z-30 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="md:hidden p-1.5 text-[#575353] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white"
              aria-label="Open navigation"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-base font-semibold text-[#0F172A] dark:text-white font-display truncate">
                {currentNav?.label || 'Dashboard'}
              </span>
              <span className="hidden lg:inline text-xs text-[#575353] dark:text-slate-500">
                · {user.organization_name}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <form onSubmit={handleQuickSearchSubmit} className="hidden lg:block relative w-56">
              <Search className="w-3.5 h-3.5 text-[#575353] dark:text-slate-500 absolute left-3 top-2.5" />
              <input
                type="text"
                value={quickSearch}
                onChange={(e) => setQuickSearch(e.target.value)}
                placeholder="Jump or search leads..."
                className="w-full bg-[#F7F7F7] dark:bg-[#0F1629] border border-[#E5E8EA] dark:border-slate-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-[#0F172A] dark:text-white placeholder:text-[#575353]/70 focus:outline-none focus:border-[#2671F9]"
              />
            </form>

            <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-medium text-[#575353] dark:text-slate-400 px-2.5 py-1 rounded-lg bg-[#F7F7F7] dark:bg-[#0F1629] border border-[#E5E8EA] dark:border-slate-800 whitespace-nowrap">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  wsStatus === 'connected'
                    ? 'bg-emerald-500'
                    : wsStatus === 'connecting'
                    ? 'bg-[#FEA00A]'
                    : 'bg-slate-400'
                }`}
              />
              {wsStatus === 'connected' ? 'Live' : wsStatus === 'connecting' ? 'Syncing' : 'Offline'}
            </span>

            <ThemeToggle theme={theme} onToggle={toggleTheme} compact />

            {activePage !== 'leads' && (
              <button
                type="button"
                onClick={() => setActivePage('leads')}
                className={`hidden sm:inline-flex ${ui.btnSecondary}`}
              >
                <Plus className="w-3.5 h-3.5 text-[#2671F9]" />
                <span>Add Leads</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleRunWorkerTick}
              disabled={runningTick}
              className={ui.btnPrimary}
            >
              <Play className="w-3 h-3" />
              <span>{runningTick ? 'Running...' : 'Process Queue'}</span>
            </button>
          </div>
        </header>

        {toast && (
          <div className="fixed bottom-5 right-5 z-50 bg-white dark:bg-[#0F1629] border border-[#2671F9]/40 text-xs text-[#0F172A] dark:text-slate-100 px-4 py-2.5 rounded-lg shadow-lg">
            {toast}
          </div>
        )}

        <main className="flex-1 p-6 max-w-[1440px] w-full mx-auto">
          {activePage === 'overview' && (
            <OverviewPage
              data={overview}
              loading={overviewLoading}
              onRefresh={loadOverview}
              onNavigate={setActivePage}
            />
          )}
          {activePage === 'leads' && (
            <LeadsPage refreshSignal={refreshSignal} initialSearch={quickSearch} />
          )}
          {activePage === 'ai_research' && (
            <AIResearchPage refreshSignal={refreshSignal} onNavigate={setActivePage} />
          )}
          {activePage === 'campaigns' && <CampaignsPage refreshSignal={refreshSignal} />}
          {activePage === 'sequences' && (
            <EmailSequencesPage refreshSignal={refreshSignal} onNavigate={setActivePage} />
          )}
          {activePage === 'mailboxes' && <MailboxesPage refreshSignal={refreshSignal} />}
          {activePage === 'inbox' && <InboxPage refreshSignal={refreshSignal} />}
          {activePage === 'ai_assistant' && <AIAssistantPage />}
          {activePage === 'knowledge' && <KnowledgeBasePage />}
          {activePage === 'agents' && <AgentStudioPage />}
          {activePage === 'templates' && <TemplatesPage onNavigate={setActivePage} />}
          {activePage === 'analytics' && <AnalyticsPage data={overview} />}
          {activePage === 'suppression' && <SuppressionPage />}
          {activePage === 'team' && (
            <SettingsPage
              focusSection="team"
              user={user}
              onUserUpdated={(updated) => {
                setUser(updated);
                setRefreshSignal((s) => s + 1);
              }}
              onAccountDeleted={handleLogout}
            />
          )}
          {activePage === 'integrations' && (
            <SettingsPage
              focusSection="integrations"
              user={user}
              onUserUpdated={(updated) => {
                setUser(updated);
                setRefreshSignal((s) => s + 1);
              }}
              onAccountDeleted={handleLogout}
            />
          )}
          {activePage === 'subscription' && (
            <SubscriptionPage user={user} overview={overview} onNavigate={setActivePage} />
          )}
          {activePage === 'settings' && (
            <SettingsPage
              focusSection="all"
              user={user}
              onUserUpdated={(updated) => {
                setUser(updated);
                setRefreshSignal((s) => s + 1);
              }}
              onAccountDeleted={handleLogout}
            />
          )}
          {activePage === 'support' && <HelpSupportPage user={user} onNavigate={setActivePage} />}
          {activePage.startsWith('admin_') && isSuperAdmin && (
            <SuperAdminView activePage={activePage} currentUserId={user.id} />
          )}
          {activePage.startsWith('admin_') && !isSuperAdmin && (
            <OverviewPage
              data={overview}
              loading={overviewLoading}
              onRefresh={loadOverview}
              onNavigate={setActivePage}
            />
          )}
        </main>
      </div>
    </div>
  );
}
