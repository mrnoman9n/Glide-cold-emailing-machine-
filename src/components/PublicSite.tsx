import React, { useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  Bot,
  Check,
  ChevronDown,
  Globe,
  Inbox,
  KeyRound,
  Mail,
  Send,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { BrandMark, ThemeToggle, type ThemeMode } from './BrandMark.tsx';

export type PublicPage =
  | 'home'
  | 'features'
  | 'how-it-works'
  | 'pricing'
  | 'about'
  | 'blog'
  | 'contact'
  | 'faq'
  | 'privacy'
  | 'terms';

interface PublicSiteProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  hasUsers: boolean;
  onOpenAuth: (mode: 'login' | 'signup' | 'setup') => void;
}

const FEATURES_LIST = [
  {
    icon: Globe,
    color: 'bg-[#2671F9]',
    title: 'Verified Prospect Research',
    body: 'Crawls live company websites via Firecrawl to verify services, operational gaps, and real personalization hooks—zero fabricated facts.',
  },
  {
    icon: Sparkles,
    color: 'bg-[#3DC8E3]',
    title: '3-Variant A/B Copywriting & QC',
    body: 'Generates Hormozi Bottleneck, PAS Direct Observation, and Ultra-Short AIDA drafts with automated quality scoring and anti-slop enforcement.',
  },
  {
    icon: Mail,
    color: 'bg-[#5554D4]',
    title: 'Gmail, SpaceMail & Custom SMTP',
    body: 'Connect personal Gmail App Passwords, SpaceMail, or any SMTP/IMAP inbox with encrypted storage, warm-up daily caps, and live send testing.',
  },
  {
    icon: Inbox,
    color: 'bg-[#2671F9]',
    title: 'Unified Inbox & AI Intent Triage',
    body: 'Polls IMAP threads automatically, classifies Interested, Meeting Request, Objection, and Bounce signals, and triggers real-time Discord alerts.',
  },
  {
    icon: KeyRound,
    color: 'bg-[#3DC8E3]',
    title: 'Multi-Gemini Key Pool Rotation',
    body: 'Connect multiple Gemini API keys across projects with intelligent health-aware rotation, project-scoped 429 cooldowns, and fallback models.',
  },
  {
    icon: ShieldCheck,
    color: 'bg-[#5554D4]',
    title: 'CAN-SPAM & Suppression Ledger',
    body: 'One-click unsubscribe links, timezone-local IANA delivery windows, automatic bounce suppression, and tenant-scoped AES-256-GCM encryption.',
  },
];

const PRICING_TIERS = [
  {
    name: 'Starter',
    price: '$49',
    cadence: '/month',
    tagline: 'For solo founders launching verified outbound.',
    cta: 'Start Workspace',
    highlighted: false,
    items: [
      'Up to 3 connected sending mailboxes',
      '1,000 prospects researched per month',
      '3-variant AI copywriting & QC scoring',
      'Timezone-aware 4-step sequences',
      'Unified reply inbox & Discord webhooks',
    ],
  },
  {
    name: 'Growth',
    price: '$129',
    cadence: '/month',
    tagline: 'For revenue teams scaling multi-inbox outreach.',
    cta: 'Launch Growth Trial',
    highlighted: true,
    items: [
      'Up to 15 mailboxes (Gmail, SpaceMail, SMTP)',
      '10,000 researched prospects per month',
      'AI Auto-Decide + A/B split testing engine',
      'Auto-learning rule memory from real replies',
      'Multi-Gemini API key pool & telemetry',
    ],
  },
  {
    name: 'Scale',
    price: '$299',
    cadence: '/month',
    tagline: 'For agencies & high-volume commercial teams.',
    cta: 'Start Scale Workspace',
    highlighted: false,
    items: [
      'Unlimited mailboxes & custom SMTP pools',
      '50,000 researched prospects per month',
      'Semantic pgvector knowledge base RAG',
      'Dedicated team roles & audit controls',
      'Priority onboarding & deliverability review',
    ],
  },
];

const BLOG_ARTICLES = [
  {
    tag: 'Copywriting',
    readTime: '6 min read',
    title: 'Why Problem-First Cold Emails Outperform Generic Agency Pitches',
    summary:
      'Prospects ignore generic service menus. Demonstrating real research on operational bottlenecks, using plain business language, and closing with a low-pressure CTA lifts positive reply rates cleanly.',
    points: [
      'Open with a verified observation directly from the prospect’s own site.',
      'Quantify the operational leak before naming any service.',
      'End with a low-friction question rather than demanding a 30-minute call.',
    ],
  },
  {
    tag: 'Subject Lines',
    readTime: '4 min read',
    title: 'Writing 2–4 Word Lowercase Subject Lines That Look Internal',
    summary:
      'High-performing outbound subject lines read like a quick colleague note rather than a marketing newsletter—avoiding clickbait punctuation, urgency tricks, and over-capitalization.',
    points: [
      'Keep subjects under 4 words referencing the prospect’s city, team, or workflow.',
      'Never bait-and-switch between subject line and opening sentence.',
      'Test curiosity vs. direct operational questions with real reply telemetry.',
    ],
  },
  {
    tag: 'Deliverability',
    readTime: '5 min read',
    title: 'Multi-Mailbox Rotation & Local IANA Sending Windows Explained',
    summary:
      'Spreading daily volume across warmed SpaceMail and Gmail inboxes while delivering strictly during the recipient’s local business hours protects sender reputation.',
    points: [
      'Cap new Gmail or SpaceMail senders at 15–30 emails per day initially.',
      'Disable open-tracking pixels when prioritizing primary inbox placement.',
      'Automatically cancel follow-up sequences the instant any reply arrives.',
    ],
  },
];

const FAQ_ITEMS = [
  {
    q: 'Which email providers can I connect to GLIDE?',
    a: 'You can connect personal Gmail accounts (using a 16-character Google App Password), SpaceMail mailboxes, or any standard SMTP/IMAP domain mailbox. All credentials are encrypted server-side with AES-256-GCM.',
  },
  {
    q: 'How does Multi-Gemini API key rotation work?',
    a: 'You can add multiple Gemini API keys across separate Google Cloud projects in Settings → Gemini API Key Management. GLIDE rotates requests across healthy keys, tracks per-agent telemetry, and puts rate-limited project scopes into automatic cooldown.',
  },
  {
    q: 'Does GLIDE ever fabricate prospect statistics or claims?',
    a: 'No. GLIDE enforces strict anti-hallucination rules across both the Research Agent and Quality Control Agent. Only verified facts directly observed on the prospect’s website are permitted in outbound drafts.',
  },
  {
    q: 'How is multi-tenant customer data separated?',
    a: 'Every user belongs to a workspace organization ID enforced on authenticated API routes, with support for both local persistent SQLite and cloud PostgreSQL + pgvector via Supabase.',
  },
];

export function PublicSite({ theme, onToggleTheme, hasUsers, onOpenAuth }: PublicSiteProps) {
  const [page, setPage] = useState<PublicPage>('home');
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [contactForm, setContactForm] = useState({ name: '', email: '', company: '', subject: 'Product Demo', message: '' });
  const [contactStatus, setContactStatus] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [sendingContact, setSendingContact] = useState(false);

  const primaryAuthMode: 'signup' | 'setup' = hasUsers ? 'signup' : 'setup';

  const handleContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendingContact(true);
    setContactStatus(null);
    try {
      const res = await apiFetch<{ ok: boolean; ticketId: string }>('/api/public/contact', {
        method: 'POST',
        body: JSON.stringify(contactForm),
      });
      setContactStatus({
        type: 'ok',
        text: `Inquiry received (${res.ticketId}). Our team will follow up at ${contactForm.email}.`,
      });
      setContactForm({ name: '', email: '', company: '', subject: 'Product Demo', message: '' });
    } catch (err) {
      setContactStatus({ type: 'err', text: err instanceof Error ? err.message : 'Unable to send message.' });
    } finally {
      setSendingContact(false);
    }
  };

  const navLinkClass = (target: PublicPage) =>
    `text-xs font-medium transition-colors whitespace-nowrap ${
      page === target
        ? 'text-[#2671F9]'
        : 'text-[#575353] dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white'
    }`;

  return (
    <div className="min-h-screen bg-[#F7F7F7] dark:bg-[#060913] text-[#0F172A] dark:text-slate-100 flex flex-col">
      {/* Top Bar — 3 elements: Brand — Links — Actions */}
      <header className="sticky top-0 z-40 bg-white/95 dark:bg-[#0B101E]/95 backdrop-blur border-b border-[#E5E8EA] dark:border-slate-800/80">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <button type="button" onClick={() => setPage('home')} className="text-left shrink-0">
            <BrandMark size="md" />
          </button>

          <nav className="hidden md:flex items-center gap-6">
            <button type="button" onClick={() => setPage('features')} className={navLinkClass('features')}>
              Features
            </button>
            <button type="button" onClick={() => setPage('how-it-works')} className={navLinkClass('how-it-works')}>
              How It Works
            </button>
            <button type="button" onClick={() => setPage('pricing')} className={navLinkClass('pricing')}>
              Pricing
            </button>
            <button type="button" onClick={() => setPage('blog')} className={navLinkClass('blog')}>
              Playbooks
            </button>
            <button type="button" onClick={() => setPage('contact')} className={navLinkClass('contact')}>
              Contact
            </button>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <ThemeToggle theme={theme} onToggle={onToggleTheme} compact />
            <button
              type="button"
              onClick={() => onOpenAuth(hasUsers ? 'login' : 'setup')}
              className="px-3.5 py-2 text-xs font-medium text-[#0F172A] dark:text-slate-200 hover:bg-[#F7F7F7] dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => onOpenAuth(primaryAuthMode)}
              className="px-4 py-2 text-xs font-medium bg-[#2671F9] hover:bg-[#1E5EDB] text-white rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <span>{hasUsers ? 'Get Started' : 'Claim Workspace'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1">
        {page === 'home' && (
          <>
            {/* Hero Section */}
            <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-16 pb-14 lg:pt-20 lg:pb-16">
              <div className="max-w-3xl">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-[#E0F7EB] dark:bg-emerald-950/50 text-[#0F766E] dark:text-emerald-300 text-xs font-medium mb-6">
                  <span>AI-Powered Cold Outreach Workspace</span>
                </div>
                <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-[#0F172A] dark:text-white leading-[1.1]">
                  Cold outreach built on real prospect research, not guesswork.
                </h1>
                <p className="mt-5 text-base sm:text-lg text-[#575353] dark:text-slate-300 leading-relaxed max-w-2xl">
                  GLIDE crawls prospect websites, generates three A/B-scored outreach variations grounded in verified facts, delivers across your Gmail or SpaceMail inboxes in recipient-local business hours, and notifies your team the moment a prospect replies.
                </p>
                <div className="mt-8 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onOpenAuth(primaryAuthMode)}
                    className="px-5 py-3 text-sm font-medium bg-[#2671F9] hover:bg-[#1E5EDB] text-white rounded-xl inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                  >
                    <span>{hasUsers ? 'Create Free Workspace' : 'Initialize Owner Workspace'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPage('how-it-works')}
                    className="px-5 py-3 text-sm font-medium bg-white dark:bg-[#0B101E] hover:bg-[#FAFAFA] dark:hover:bg-slate-800 border border-[#E5E8EA] dark:border-slate-700 text-[#0F172A] dark:text-slate-200 rounded-xl transition-colors whitespace-nowrap"
                  >
                    See How It Works
                  </button>
                </div>
              </div>

              {/* Clean Product Workspace Preview (Architecture Showcase — strictly labeled example workflow) */}
              <div className="mt-12 bg-white dark:bg-[#0B101E] border border-[#E5E8EA] dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-[0_12px_36px_rgba(15,23,42,0.05)] dark:shadow-none">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#E5E8EA] dark:border-slate-800">
                  <div className="flex items-center gap-3">
                    <BrandMark size="sm" />
                    <span className="text-xs text-[#575353] dark:text-slate-400">
                      Workspace Architecture · 5 Autonomous Agents
                    </span>
                  </div>
                  <span className="text-xs font-mono text-[#2671F9]">Live Pipeline Preview</span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-5">
                  <div className="rounded-xl border border-[#E5E8EA] dark:border-slate-800 bg-[#FAFAFA] dark:bg-[#060913] p-4 space-y-2">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-full bg-[#2671F9] text-white flex items-center justify-center">
                        <Globe className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-xs font-semibold text-[#0F172A] dark:text-white">1. Research Agent</div>
                        <div className="text-[11px] text-[#575353] dark:text-slate-400">Firecrawl + Gemini</div>
                      </div>
                    </div>
                    <p className="text-xs text-[#575353] dark:text-slate-300 leading-relaxed">
                      Extracts verified services, service area, booking gaps, and selects the strongest copywriting framework (Variant A, B, or C).
                    </p>
                  </div>

                  <div className="rounded-xl border border-[#E5E8EA] dark:border-slate-800 bg-[#FAFAFA] dark:bg-[#060913] p-4 space-y-2">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-full bg-[#3DC8E3] text-white flex items-center justify-center">
                        <Bot className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-xs font-semibold text-[#0F172A] dark:text-white">2. Copywriter & QC</div>
                        <div className="text-[11px] text-[#575353] dark:text-slate-400">Semantic KB + Auto-Learn</div>
                      </div>
                    </div>
                    <p className="text-xs text-[#575353] dark:text-slate-300 leading-relaxed">
                      Drafts 3 problem-first variations, scores readability and factual grounding, and rejects spam trigger phrasing automatically.
                    </p>
                  </div>

                  <div className="rounded-xl border border-[#E5E8EA] dark:border-slate-800 bg-[#FAFAFA] dark:bg-[#060913] p-4 space-y-2">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-full bg-[#5554D4] text-white flex items-center justify-center">
                        <Send className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-xs font-semibold text-[#0F172A] dark:text-white">3. Inbox & Delivery</div>
                        <div className="text-[11px] text-[#575353] dark:text-slate-400">SMTP/IMAP + Discord</div>
                      </div>
                    </div>
                    <p className="text-xs text-[#575353] dark:text-slate-300 leading-relaxed">
                      Sends inside recipient local windows, stops sequences on reply, classifies intent, and pushes instant alerts to Discord.
                    </p>
                  </div>
                </div>
              </div>
            </section>

            {/* Core Capabilities Grid */}
            <section className="max-w-6xl mx-auto px-4 sm:px-6 py-12">
              <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
                <div>
                  <h2 className="font-display text-2xl font-bold text-[#0F172A] dark:text-white tracking-tight">
                    Everything required for commercial cold outreach
                  </h2>
                  <p className="text-sm text-[#575353] dark:text-slate-400 mt-1">
                    One unified workspace connecting lead intelligence, multi-key Gemini AI, and mailbox infrastructure.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPage('features')}
                  className="text-xs font-semibold text-[#2671F9] hover:underline inline-flex items-center gap-1"
                >
                  <span>Explore all features</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {FEATURES_LIST.map((f) => {
                  const Icon = f.icon;
                  return (
                    <div
                      key={f.title}
                      className="bg-white dark:bg-[#0B101E] border border-[#E5E8EA] dark:border-slate-800 rounded-xl p-5 space-y-3"
                    >
                      <div className={`w-9 h-9 rounded-full ${f.color} text-white flex items-center justify-center`}>
                        <Icon className="w-4 h-4" />
                      </div>
                      <h3 className="text-sm font-semibold text-[#0F172A] dark:text-white font-display">{f.title}</h3>
                      <p className="text-xs text-[#575353] dark:text-slate-400 leading-relaxed">{f.body}</p>
                    </div>
                  );
                })}
              </div>
            </section>
          </>
        )}

        {page === 'features' && (
          <section className="max-w-6xl mx-auto px-4 sm:px-6 py-14 space-y-10">
            <div className="max-w-2xl">
              <h1 className="font-display text-3xl font-bold text-[#0F172A] dark:text-white tracking-tight">
                Platform Capabilities
              </h1>
              <p className="mt-2 text-sm text-[#575353] dark:text-slate-400 leading-relaxed">
                Every workflow inside GLIDE is built to protect domain reputation while keeping outbound messaging natural, specific, and measurable.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {FEATURES_LIST.map((f) => {
                const Icon = f.icon;
                return (
                  <div
                    key={f.title}
                    className="bg-white dark:bg-[#0B101E] border border-[#E5E8EA] dark:border-slate-800 rounded-xl p-6 space-y-3"
                  >
                    <div className={`w-10 h-10 rounded-full ${f.color} text-white flex items-center justify-center`}>
                      <Icon className="w-4 h-4" />
                    </div>
                    <h2 className="text-base font-semibold text-[#0F172A] dark:text-white font-display">{f.title}</h2>
                    <p className="text-xs text-[#575353] dark:text-slate-400 leading-relaxed">{f.body}</p>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {page === 'how-it-works' && (
          <section className="max-w-5xl mx-auto px-4 sm:px-6 py-14 space-y-8">
            <div className="max-w-2xl">
              <h1 className="font-display text-3xl font-bold text-[#0F172A] dark:text-white tracking-tight">
                How GLIDE Works
              </h1>
              <p className="mt-2 text-sm text-[#575353] dark:text-slate-400 leading-relaxed">
                Five structured stages take a raw prospect spreadsheet to verified, human-sounding conversations.
              </p>
            </div>
            <div className="space-y-4">
              {[
                {
                  step: '01',
                  title: 'Connect Sending Mailboxes & Gemini API Keys',
                  desc: 'Link Gmail App Passwords, SpaceMail, or custom SMTP/IMAP accounts plus one or more Gemini API keys with automatic 429 cooldown protection.',
                },
                {
                  step: '02',
                  title: 'Import Leads & Crawl Live Websites',
                  desc: 'Upload a CSV or add prospects individually. Firecrawl inspects public company pages and produces structured bottleneck hypotheses and verified facts.',
                },
                {
                  step: '03',
                  title: 'Generate & Score 3 Copywriting Variants',
                  desc: 'The Copywriter Agent pairs prospect research with your semantic Knowledge Base to write Variants A, B, and C, while the QC Agent enforces factual accuracy.',
                },
                {
                  step: '04',
                  title: 'Schedule Across Recipient-Local Business Windows',
                  desc: 'Emails dispatch within each prospect’s IANA timezone window using round-robin mailbox limits and built-in one-click unsubscribe headers.',
                },
                {
                  step: '05',
                  title: 'Classify Replies, Trigger Discord Alerts & Auto-Learn',
                  desc: 'IMAP polling detects replies immediately, cancels remaining follow-ups, alerts Discord, and feeds real outcomes back into the Auto-Learn optimizer.',
                },
              ].map((item) => (
                <div
                  key={item.step}
                  className="bg-white dark:bg-[#0B101E] border border-[#E5E8EA] dark:border-slate-800 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center gap-5"
                >
                  <div className="w-11 h-11 rounded-full bg-[#2671F9]/10 text-[#2671F9] font-mono font-bold text-sm flex items-center justify-center shrink-0">
                    {item.step}
                  </div>
                  <div>
                    <h2 className="text-base font-semibold text-[#0F172A] dark:text-white font-display">{item.title}</h2>
                    <p className="text-xs text-[#575353] dark:text-slate-400 mt-1 leading-relaxed">{item.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {page === 'pricing' && (
          <section className="max-w-6xl mx-auto px-4 sm:px-6 py-14 space-y-10">
            <div className="max-w-2xl">
              <h1 className="font-display text-3xl font-bold text-[#0F172A] dark:text-white tracking-tight">
                Transparent Workspace Plans
              </h1>
              <p className="mt-2 text-sm text-[#575353] dark:text-slate-400 leading-relaxed">
                Start your workspace now with full bring-your-own Gemini API keys and SMTP mailboxes. Commercial Stripe subscription checkout activates in Batch 2.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {PRICING_TIERS.map((tier) => (
                <div
                  key={tier.name}
                  className={`bg-white dark:bg-[#0B101E] rounded-2xl p-6 flex flex-col justify-between border ${
                    tier.highlighted
                      ? 'border-[#2671F9] shadow-[0_8px_28px_rgba(38,113,249,0.12)]'
                      : 'border-[#E5E8EA] dark:border-slate-800'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <h2 className="text-base font-semibold text-[#0F172A] dark:text-white font-display">{tier.name}</h2>
                      {tier.highlighted && (
                        <span className="px-2.5 py-0.5 rounded-md bg-[#E0F7EB] dark:bg-emerald-950/50 text-[#0F766E] dark:text-emerald-300 text-[11px] font-medium">
                          Popular
                        </span>
                      )}
                    </div>
                    <div className="mt-4 flex items-baseline gap-1">
                      <span className="text-3xl font-bold font-display tabular-nums text-[#0F172A] dark:text-white">
                        {tier.price}
                      </span>
                      <span className="text-xs text-[#575353] dark:text-slate-400">{tier.cadence}</span>
                    </div>
                    <p className="text-xs text-[#575353] dark:text-slate-400 mt-2">{tier.tagline}</p>

                    <ul className="mt-6 space-y-2.5 text-xs text-[#0F172A] dark:text-slate-300">
                      {tier.items.map((pt) => (
                        <li key={pt} className="flex items-start gap-2">
                          <Check className="w-4 h-4 text-[#2671F9] shrink-0 mt-0.5" />
                          <span>{pt}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenAuth(primaryAuthMode)}
                    className={`mt-8 w-full py-2.5 text-xs font-medium rounded-xl transition-colors ${
                      tier.highlighted
                        ? 'bg-[#2671F9] hover:bg-[#1E5EDB] text-white'
                        : 'bg-[#F7F7F7] dark:bg-slate-800 hover:bg-[#E5E8EA] dark:hover:bg-slate-700 text-[#0F172A] dark:text-white'
                    }`}
                  >
                    {tier.cta}
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {page === 'about' && (
          <section className="max-w-4xl mx-auto px-4 sm:px-6 py-14 space-y-6">
            <h1 className="font-display text-3xl font-bold text-[#0F172A] dark:text-white tracking-tight">About GLIDE</h1>
            <div className="bg-white dark:bg-[#0B101E] border border-[#E5E8EA] dark:border-slate-800 rounded-2xl p-7 space-y-4 text-sm text-[#575353] dark:text-slate-300 leading-relaxed">
              <p>
                GLIDE began as an internal outbound engineering system built to solve a practical problem: automated cold email tools make it easy to send thousands of messages, yet generic AI templates destroy sender reputation and earn few genuine replies.
              </p>
              <p>
                We built GLIDE around research-first copywriting—requiring every email draft to trace back to live website findings, plain-spoken operational insights, multi-variant quality scoring, and human-in-the-loop reply triage.
              </p>
              <p>
                Today GLIDE gives founders, agencies, and B2B revenue teams an isolated workspace combining AI prospect research, multi-key Gemini rotation, deliverability protection, and real-time reply analytics.
              </p>
            </div>
          </section>
        )}

        {page === 'blog' && (
          <section className="max-w-5xl mx-auto px-4 sm:px-6 py-14 space-y-8">
            <div className="max-w-2xl">
              <h1 className="font-display text-3xl font-bold text-[#0F172A] dark:text-white tracking-tight">
                Outreach & Copywriting Playbooks
              </h1>
              <p className="mt-2 text-sm text-[#575353] dark:text-slate-400">
                Field-tested frameworks embedded directly inside GLIDE’s Copywriter and Quality Control agents.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {BLOG_ARTICLES.map((art) => (
                <article
                  key={art.title}
                  className="bg-white dark:bg-[#0B101E] border border-[#E5E8EA] dark:border-slate-800 rounded-2xl p-6 flex flex-col justify-between space-y-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between text-[11px] font-mono text-[#2671F9]">
                      <span>{art.tag}</span>
                      <span className="text-[#575353] dark:text-slate-400">{art.readTime}</span>
                    </div>
                    <h2 className="text-base font-semibold text-[#0F172A] dark:text-white font-display leading-snug">
                      {art.title}
                    </h2>
                    <p className="text-xs text-[#575353] dark:text-slate-400 leading-relaxed">{art.summary}</p>
                    <ul className="space-y-1.5 text-xs text-[#0F172A] dark:text-slate-300 pt-2 border-t border-[#E5E8EA] dark:border-slate-800">
                      {art.points.map((pt) => (
                        <li key={pt} className="flex items-start gap-2">
                          <BookOpen className="w-3.5 h-3.5 text-[#3DC8E3] shrink-0 mt-0.5" />
                          <span>{pt}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {page === 'faq' && (
          <section className="max-w-4xl mx-auto px-4 sm:px-6 py-14 space-y-6">
            <h1 className="font-display text-3xl font-bold text-[#0F172A] dark:text-white tracking-tight">
              Frequently Asked Questions
            </h1>
            <div className="space-y-3">
              {FAQ_ITEMS.map((item, i) => (
                <div
                  key={item.q}
                  className="bg-white dark:bg-[#0B101E] border border-[#E5E8EA] dark:border-slate-800 rounded-xl overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => setOpenFaq(openFaq === i ? null : i)}
                    className="w-full px-5 py-4 flex items-center justify-between text-left text-sm font-semibold text-[#0F172A] dark:text-white"
                  >
                    <span>{item.q}</span>
                    <ChevronDown
                      className={`w-4 h-4 text-[#575353] transition-transform ${openFaq === i ? 'rotate-180' : ''}`}
                    />
                  </button>
                  {openFaq === i && (
                    <div className="px-5 pb-4 text-xs text-[#575353] dark:text-slate-400 leading-relaxed border-t border-[#E5E8EA] dark:border-slate-800 pt-3">
                      {item.a}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {page === 'contact' && (
          <section className="max-w-3xl mx-auto px-4 sm:px-6 py-14 space-y-6">
            <div>
              <h1 className="font-display text-3xl font-bold text-[#0F172A] dark:text-white tracking-tight">
                Contact GLIDE
              </h1>
              <p className="mt-2 text-sm text-[#575353] dark:text-slate-400">
                Questions about onboarding, multi-mailbox infrastructure, or team accounts? Send us a note.
              </p>
            </div>
            <form
              onSubmit={handleContactSubmit}
              className="bg-white dark:bg-[#0B101E] border border-[#E5E8EA] dark:border-slate-800 rounded-2xl p-6 space-y-4 text-xs"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-medium text-[#0F172A] dark:text-slate-300 mb-1">Full Name *</label>
                  <input
                    required
                    value={contactForm.name}
                    onChange={(e) => setContactForm({ ...contactForm, name: e.target.value })}
                    className="w-full bg-[#FAFAFA] dark:bg-[#060913] border border-[#E5E8EA] dark:border-slate-800 rounded-lg px-3 py-2.5 text-[#0F172A] dark:text-white"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#0F172A] dark:text-slate-300 mb-1">Work Email *</label>
                  <input
                    type="email"
                    required
                    value={contactForm.email}
                    onChange={(e) => setContactForm({ ...contactForm, email: e.target.value })}
                    className="w-full bg-[#FAFAFA] dark:bg-[#060913] border border-[#E5E8EA] dark:border-slate-800 rounded-lg px-3 py-2.5 text-[#0F172A] dark:text-white"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-medium text-[#0F172A] dark:text-slate-300 mb-1">Company</label>
                  <input
                    value={contactForm.company}
                    onChange={(e) => setContactForm({ ...contactForm, company: e.target.value })}
                    className="w-full bg-[#FAFAFA] dark:bg-[#060913] border border-[#E5E8EA] dark:border-slate-800 rounded-lg px-3 py-2.5 text-[#0F172A] dark:text-white"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#0F172A] dark:text-slate-300 mb-1">Topic</label>
                  <select
                    value={contactForm.subject}
                    onChange={(e) => setContactForm({ ...contactForm, subject: e.target.value })}
                    className="w-full bg-[#FAFAFA] dark:bg-[#060913] border border-[#E5E8EA] dark:border-slate-800 rounded-lg px-3 py-2.5 text-[#0F172A] dark:text-white"
                  >
                    <option value="Product Demo">Product Demo</option>
                    <option value="Team Onboarding">Team Onboarding</option>
                    <option value="Deliverability Question">Deliverability Question</option>
                    <option value="Support">Technical Support</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-medium text-[#0F172A] dark:text-slate-300 mb-1">Message *</label>
                <textarea
                  required
                  rows={4}
                  value={contactForm.message}
                  onChange={(e) => setContactForm({ ...contactForm, message: e.target.value })}
                  className="w-full bg-[#FAFAFA] dark:bg-[#060913] border border-[#E5E8EA] dark:border-slate-800 rounded-lg px-3 py-2.5 text-[#0F172A] dark:text-white"
                />
              </div>
              {contactStatus && (
                <div
                  className={`px-3.5 py-2.5 rounded-lg border text-xs ${
                    contactStatus.type === 'ok'
                      ? 'bg-[#E0F7EB] border-[#0F766E]/20 text-[#0F766E] dark:bg-emerald-950/30 dark:text-emerald-300'
                      : 'bg-rose-50 border-rose-200 text-rose-700 dark:bg-rose-950/30 dark:text-rose-300'
                  }`}
                >
                  {contactStatus.text}
                </div>
              )}
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={sendingContact}
                  className="px-5 py-2.5 bg-[#2671F9] hover:bg-[#1E5EDB] disabled:opacity-50 text-white font-medium rounded-xl"
                >
                  {sendingContact ? 'Sending...' : 'Send Message'}
                </button>
              </div>
            </form>
          </section>
        )}

        {page === 'privacy' && (
          <section className="max-w-4xl mx-auto px-4 sm:px-6 py-14 space-y-5">
            <h1 className="font-display text-3xl font-bold text-[#0F172A] dark:text-white tracking-tight">
              Privacy Policy
            </h1>
            <div className="bg-white dark:bg-[#0B101E] border border-[#E5E8EA] dark:border-slate-800 rounded-2xl p-7 space-y-4 text-xs text-[#575353] dark:text-slate-300 leading-relaxed">
              <p>
                GLIDE processes workspace account information, uploaded prospect leads, and encrypted mailbox or API credentials strictly to deliver user-initiated outbound campaigns and reply synchronization.
              </p>
              <p>
                Sensitive integration secrets (SMTP/IMAP passwords, Gemini API keys, Firecrawl keys, and Discord webhooks) are encrypted server-side using AES-256-GCM and never returned in plaintext to browser clients.
              </p>
              <p>
                Every outbound campaign message supports automated one-click opt-out via CAN-SPAM, UK GDPR, and PECR compliant suppression records.
              </p>
            </div>
          </section>
        )}

        {page === 'terms' && (
          <section className="max-w-4xl mx-auto px-4 sm:px-6 py-14 space-y-5">
            <h1 className="font-display text-3xl font-bold text-[#0F172A] dark:text-white tracking-tight">
              Terms of Service
            </h1>
            <div className="bg-white dark:bg-[#0B101E] border border-[#E5E8EA] dark:border-slate-800 rounded-2xl p-7 space-y-4 text-xs text-[#575353] dark:text-slate-300 leading-relaxed">
              <p>
                Customers using GLIDE agree to send lawful commercial B2B communications, honor suppression and unsubscribe requests immediately, and maintain accurate sender identity information on all connected mailboxes.
              </p>
              <p>
                You retain full ownership of all uploaded prospect lists, knowledge base materials, API keys, and conversation histories stored inside your workspace.
              </p>
            </div>
          </section>
        )}
      </main>

      {/* Footer */}
      <footer className="bg-white dark:bg-[#0B101E] border-t border-[#E5E8EA] dark:border-slate-800/80 py-10 mt-12">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div>
            <BrandMark size="sm" showTagline />
            <p className="text-xs text-[#575353] dark:text-slate-400 mt-2">
              AI-Powered Cold Outreach Workspace · Research-backed B2B outreach
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-5 text-xs text-[#575353] dark:text-slate-400">
            <button type="button" onClick={() => setPage('features')} className="hover:text-[#2671F9]">Features</button>
            <button type="button" onClick={() => setPage('how-it-works')} className="hover:text-[#2671F9]">How It Works</button>
            <button type="button" onClick={() => setPage('pricing')} className="hover:text-[#2671F9]">Pricing</button>
            <button type="button" onClick={() => setPage('about')} className="hover:text-[#2671F9]">About</button>
            <button type="button" onClick={() => setPage('blog')} className="hover:text-[#2671F9]">Blog</button>
            <button type="button" onClick={() => setPage('faq')} className="hover:text-[#2671F9]">FAQ</button>
            <button type="button" onClick={() => setPage('contact')} className="hover:text-[#2671F9]">Contact</button>
            <button type="button" onClick={() => setPage('privacy')} className="hover:text-[#2671F9]">Privacy Policy</button>
            <button type="button" onClick={() => setPage('terms')} className="hover:text-[#2671F9]">Terms of Service</button>
          </div>
        </div>
      </footer>
    </div>
  );
}
