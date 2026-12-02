import React, { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Building2, CheckCircle2, KeyRound, Lock, Mail, ShieldCheck, User } from 'lucide-react';
import { apiFetch, setAuthToken } from '../lib/api.ts';
import type { SafeUser } from '../types.ts';
import { BrandMark, ThemeToggle, type ThemeMode } from './BrandMark.tsx';

export type AuthMode = 'login' | 'signup' | 'setup' | 'forgot' | 'reset' | 'verify';

interface AuthGateProps {
  initialMode?: AuthMode;
  initialVerifyToken?: string;
  initialResetToken?: string;
  hasUsersKnown?: boolean;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onBackToSite: () => void;
  onAuthenticated: (token: string, user: SafeUser) => void;
}

export function AuthGate({
  initialMode = 'login',
  initialVerifyToken = '',
  initialResetToken = '',
  hasUsersKnown,
  theme,
  onToggleTheme,
  onBackToSite,
  onAuthenticated,
}: AuthGateProps) {
  const [loadingStatus, setLoadingStatus] = useState(hasUsersKnown === undefined);
  const [hasUsers, setHasUsers] = useState(hasUsersKnown ?? true);
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [orgName, setOrgName] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resetToken, setResetToken] = useState(initialResetToken);
  const [newPassword, setNewPassword] = useState('');
  const [verifyToken, setVerifyToken] = useState(initialVerifyToken);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    if (initialResetToken) setResetToken(initialResetToken);
  }, [initialResetToken]);

  useEffect(() => {
    if (initialVerifyToken) setVerifyToken(initialVerifyToken);
  }, [initialVerifyToken]);

  useEffect(() => {
    if (hasUsersKnown !== undefined) {
      setHasUsers(hasUsersKnown);
      setLoadingStatus(false);
      if (!hasUsersKnown && initialMode !== 'verify' && initialMode !== 'reset') {
        setMode('setup');
      }
      return;
    }
    apiFetch<{ hasUsers: boolean }>('/api/auth/status')
      .then((res) => {
        setHasUsers(res.hasUsers);
        if (!res.hasUsers && initialMode !== 'verify' && initialMode !== 'reset') {
          setMode('setup');
        }
      })
      .catch(() => {
        setHasUsers(true);
      })
      .finally(() => setLoadingStatus(false));
  }, [hasUsersKnown, initialMode]);

  // Automatically process email verification token when arriving from verification email link
  useEffect(() => {
    if (mode !== 'verify' || !initialVerifyToken) return;
    let cancelled = false;
    setSubmitting(true);
    setError('');
    setInfoMsg('');
    apiFetch<{ ok: boolean; message: string }>('/api/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify({ token: initialVerifyToken }),
    })
      .then((res) => {
        if (!cancelled) {
          setInfoMsg(res.message || 'Your email address has been verified.');
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Email verification failed.');
        }
      })
      .finally(() => {
        if (!cancelled) setSubmitting(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mode, initialVerifyToken]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');
    setSubmitting(true);
    try {
      if (mode === 'forgot') {
        const res = await apiFetch<{ ok: boolean; message: string }>('/api/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ email }),
        });
        setInfoMsg(res.message);
        return;
      }

      if (mode === 'reset') {
        const res = await apiFetch<{ ok: boolean; message: string }>('/api/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({ token: resetToken.trim(), newPassword }),
        });
        setInfoMsg(res.message || 'Password updated successfully. Please sign in with your new password.');
        setNewPassword('');
        setResetToken('');
        return;
      }

      if (mode === 'verify') {
        const res = await apiFetch<{ ok: boolean; message: string }>('/api/auth/verify-email', {
          method: 'POST',
          body: JSON.stringify({ token: verifyToken.trim() }),
        });
        setInfoMsg(res.message || 'Your email address has been verified.');
        return;
      }

      const endpoint =
        mode === 'setup'
          ? '/api/auth/setup'
          : mode === 'signup'
          ? '/api/auth/register'
          : '/api/auth/login';

      const body =
        mode === 'login' ? { email, password } : { orgName: orgName.trim(), fullName, email, password };

      const res = await apiFetch<{ token: string; user: SafeUser }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setAuthToken(res.token);
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loadingStatus) {
    return (
      <div className="min-h-screen bg-[#F7F7F7] dark:bg-[#060913] flex items-center justify-center">
        <div className="text-sm text-[#575353] dark:text-slate-400">Loading GLIDE workspace...</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F7F7F7] dark:bg-[#060913] text-[#0F172A] dark:text-slate-100 flex flex-col">
      <div className="max-w-6xl w-full mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
        <button
          type="button"
          onClick={onBackToSite}
          className="inline-flex items-center gap-2 text-xs font-medium text-[#575353] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to GLIDE Home</span>
        </button>
        <ThemeToggle theme={theme} onToggle={onToggleTheme} compact />
      </div>

      <div className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md border border-[#E5E8EA] dark:border-slate-800/80 bg-white dark:bg-[#0B101E] rounded-2xl p-8 shadow-[0_8px_30px_rgba(15,23,42,0.05)] dark:shadow-none">
          <div className="mb-7">
            <BrandMark size="md" showTagline />
            <h1 className="mt-5 text-xl font-bold font-display text-[#0F172A] dark:text-white tracking-tight">
              {mode === 'setup'
                ? 'Initialize Owner Workspace'
                : mode === 'signup'
                ? 'Create your GLIDE Workspace'
                : mode === 'forgot'
                ? 'Reset Workspace Password'
                : mode === 'reset'
                ? 'Choose a New Password'
                : mode === 'verify'
                ? 'Email Address Verification'
                : 'Sign in to GLIDE'}
            </h1>
            <p className="mt-1.5 text-xs text-[#575353] dark:text-slate-400 leading-relaxed">
              {mode === 'setup'
                ? 'Set up the primary administrator account for this GLIDE instance.'
                : mode === 'signup'
                ? 'Launch your isolated cold outreach workspace in under a minute.'
                : mode === 'forgot'
                ? 'Enter your account email to request a single-use password reset link.'
                : mode === 'reset'
                ? 'Enter your reset token and choose a strong password (8–128 characters).'
                : mode === 'verify'
                ? 'Confirming your single-use account verification token.'
                : 'Access your outreach campaigns, prospect intelligence, and unified reply inbox.'}
            </p>
          </div>

          {hasUsers && mode !== 'forgot' && mode !== 'reset' && mode !== 'verify' && (
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#F7F7F7] dark:bg-[#060913] border border-[#E5E8EA] dark:border-slate-800 mb-5 text-xs">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                  setInfoMsg('');
                }}
                className={`py-2 rounded-lg font-medium transition-colors ${
                  mode === 'login'
                    ? 'bg-white dark:bg-[#0B101E] text-[#0F172A] dark:text-white shadow-sm'
                    : 'text-[#575353] dark:text-slate-400'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setError('');
                  setInfoMsg('');
                }}
                className={`py-2 rounded-lg font-medium transition-colors ${
                  mode === 'signup'
                    ? 'bg-white dark:bg-[#0B101E] text-[#0F172A] dark:text-white shadow-sm'
                    : 'text-[#575353] dark:text-slate-400'
                }`}
              >
                Sign Up
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {(mode === 'setup' || mode === 'signup') && (
              <>
                <div>
                  <label className="block text-xs font-medium text-[#0F172A] dark:text-slate-300 mb-1.5">
                    Workspace / Company Name
                  </label>
                  <div className="relative">
                    <Building2 className="w-4 h-4 text-[#575353]/60 dark:text-slate-500 absolute left-3.5 top-3" />
                    <input
                      type="text"
                      required
                      value={orgName}
                      onChange={(e) => setOrgName(e.target.value)}
                      className="w-full bg-[#FAFAFA] dark:bg-[#060913] border border-[#E5E8EA] dark:border-slate-800 rounded-lg pl-10 pr-3.5 py-2.5 text-sm text-[#0F172A] dark:text-white focus:outline-none focus:border-[#2671F9]"
                      placeholder="Northlight Outreach"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#0F172A] dark:text-slate-300 mb-1.5">
                    Your Full Name
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-[#575353]/60 dark:text-slate-500 absolute left-3.5 top-3" />
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="w-full bg-[#FAFAFA] dark:bg-[#060913] border border-[#E5E8EA] dark:border-slate-800 rounded-lg pl-10 pr-3.5 py-2.5 text-sm text-[#0F172A] dark:text-white focus:outline-none focus:border-[#2671F9]"
                      placeholder="Alex Morgan"
                    />
                  </div>
                </div>
              </>
            )}

            {(mode === 'login' || mode === 'signup' || mode === 'setup' || mode === 'forgot') && (
              <div>
                <label className="block text-xs font-medium text-[#0F172A] dark:text-slate-300 mb-1.5">
                  Work Email
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[#575353]/60 dark:text-slate-500 absolute left-3.5 top-3" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full bg-[#FAFAFA] dark:bg-[#060913] border border-[#E5E8EA] dark:border-slate-800 rounded-lg pl-10 pr-3.5 py-2.5 text-sm text-[#0F172A] dark:text-white focus:outline-none focus:border-[#2671F9]"
                    placeholder="you@company.com"
                  />
                </div>
              </div>
            )}

            {(mode === 'login' || mode === 'signup' || mode === 'setup') && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-[#0F172A] dark:text-slate-300">Password</label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => {
                        setMode('forgot');
                        setError('');
                        setInfoMsg('');
                      }}
                      className="text-[11px] font-medium text-[#2671F9] hover:underline"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#575353]/60 dark:text-slate-500 absolute left-3.5 top-3" />
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full bg-[#FAFAFA] dark:bg-[#060913] border border-[#E5E8EA] dark:border-slate-800 rounded-lg pl-10 pr-3.5 py-2.5 text-sm text-[#0F172A] dark:text-white focus:outline-none focus:border-[#2671F9]"
                    placeholder="Minimum 8 characters"
                  />
                </div>
              </div>
            )}

            {mode === 'reset' && (
              <>
                <div>
                  <label className="block text-xs font-medium text-[#0F172A] dark:text-slate-300 mb-1.5">
                    Reset Token
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-[#575353]/60 dark:text-slate-500 absolute left-3.5 top-3" />
                    <input
                      type="text"
                      required
                      value={resetToken}
                      onChange={(e) => setResetToken(e.target.value)}
                      className="w-full bg-[#FAFAFA] dark:bg-[#060913] border border-[#E5E8EA] dark:border-slate-800 rounded-lg pl-10 pr-3.5 py-2.5 text-sm font-mono text-[#0F172A] dark:text-white focus:outline-none focus:border-[#2671F9]"
                      placeholder="Paste single-use reset token"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#0F172A] dark:text-slate-300 mb-1.5">
                    New Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#575353]/60 dark:text-slate-500 absolute left-3.5 top-3" />
                    <input
                      type="password"
                      required
                      minLength={8}
                      maxLength={128}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full bg-[#FAFAFA] dark:bg-[#060913] border border-[#E5E8EA] dark:border-slate-800 rounded-lg pl-10 pr-3.5 py-2.5 text-sm text-[#0F172A] dark:text-white focus:outline-none focus:border-[#2671F9]"
                      placeholder="Minimum 8 characters"
                    />
                  </div>
                </div>
              </>
            )}

            {mode === 'verify' && !initialVerifyToken && (
              <div>
                <label className="block text-xs font-medium text-[#0F172A] dark:text-slate-300 mb-1.5">
                  Verification Token
                </label>
                <div className="relative">
                  <CheckCircle2 className="w-4 h-4 text-[#575353]/60 dark:text-slate-500 absolute left-3.5 top-3" />
                  <input
                    type="text"
                    required
                    value={verifyToken}
                    onChange={(e) => setVerifyToken(e.target.value)}
                    className="w-full bg-[#FAFAFA] dark:bg-[#060913] border border-[#E5E8EA] dark:border-slate-800 rounded-lg pl-10 pr-3.5 py-2.5 text-sm font-mono text-[#0F172A] dark:text-white focus:outline-none focus:border-[#2671F9]"
                    placeholder="Paste verification token"
                  />
                </div>
              </div>
            )}

            {error && (
              <div className="text-xs text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-950/30 rounded-lg px-3 py-2.5">
                {error}
              </div>
            )}

            {infoMsg && (
              <div className="text-xs text-[#0F766E] dark:text-emerald-300 border border-[#0F766E]/20 dark:border-emerald-500/30 bg-[#E0F7EB] dark:bg-emerald-950/30 rounded-lg px-3 py-2.5">
                {infoMsg}
              </div>
            )}

            {(mode !== 'verify' || !initialVerifyToken) && (
              <button
                type="submit"
                disabled={submitting}
                className="w-full mt-2 bg-[#2671F9] hover:bg-[#1E5EDB] disabled:opacity-50 text-white text-sm font-medium rounded-xl px-4 py-2.5 flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
              >
                <span>
                  {submitting
                    ? 'Processing...'
                    : mode === 'setup'
                    ? 'Create Owner Workspace'
                    : mode === 'signup'
                    ? 'Create Workspace'
                    : mode === 'forgot'
                    ? 'Send Recovery Request'
                    : mode === 'reset'
                    ? 'Update Password'
                    : mode === 'verify'
                    ? 'Verify Email'
                    : 'Sign In'}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>
            )}

            {(mode === 'forgot' || mode === 'reset' || mode === 'verify') && (
              <div className="flex items-center justify-between pt-1 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError('');
                    setInfoMsg('');
                  }}
                  className="font-medium text-[#575353] dark:text-slate-400 hover:text-[#2671F9]"
                >
                  Return to Sign In
                </button>
                {mode === 'forgot' && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('reset');
                      setError('');
                      setInfoMsg('');
                    }}
                    className="font-medium text-[#2671F9] hover:underline"
                  >
                    Have a reset token?
                  </button>
                )}
              </div>
            )}
          </form>

          <div className="mt-6 pt-5 border-t border-[#E5E8EA] dark:border-slate-800/80 flex items-center gap-2 text-xs text-[#575353] dark:text-slate-500">
            <ShieldCheck className="w-4 h-4 text-[#2671F9] shrink-0" />
            <span>AES-256-GCM encrypted secrets · Scoped tenant isolation</span>
          </div>
        </div>
      </div>
    </div>
  );
}
