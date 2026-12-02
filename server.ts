import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {
  ALLOWED_MODELS,
  ENV_GEMINI_KEY_ID,
  generateAndScoreVariations,
  generateCampaignInsights,
  generateQuickEmailDraft,
  hasAvailableGeminiKey,
  indexKnowledgeEntry,
  retrieveRelevantKnowledge,
  runAutoLearnCycle,
  testAgentPrompt,
  testGeminiApiKey,
  toSafeGeminiKey,
  verifyAgentModels,
} from './server/ai.ts';
import {
  decryptSecret,
  encryptSecret,
  generateSessionToken,
  hashPassword,
  hashToken,
  isEncryptionKeyConfigured,
  newId,
  verifyPassword,
} from './server/crypto.ts';
import { db, getDatabaseStatus, initSupabaseIfAvailable, saveRuntimeSupabaseConfig } from './server/db.ts';
import { getDiscordWebhookUrl, sendDiscordNotification } from './server/discord.ts';
import {
  normalizeMailboxPassword,
  pollMailboxImap,
  sendMailViaProvider,
} from './server/mailer.ts';
import {
  buildGoogleAuthUrl,
  buildMicrosoftAuthUrl,
  exchangeGoogleAuthCode,
  exchangeMicrosoftAuthCode,
  fetchGoogleUserProfile,
  fetchMicrosoftUserProfile,
  getEmailProvider,
  GUIDED_PROVIDER_PRESETS,
  inferMailboxProvider,
  isGoogleOAuthConfigured,
  isMicrosoftOAuthConfigured,
} from './server/providers/index.ts';
import {
  getCrawlerDiagnostics,
  getFirecrawlApiKey,
  researchLeadWebsite,
  testCrawlerConnection,
  testFirecrawlConnection,
} from './server/research.ts';
import {
  aiEndpointLimiter,
  authLoginLimiter,
  authRecoveryLimiter,
  authRegisterLimiter,
  corsProtectionMiddleware,
  getCanonicalBaseUrl,
  isValidEmailFormat,
  oauthEndpointLimiter,
  publicContactLimiter,
  sanitizeMultiline,
  sanitizeSingleLine,
  securityHeadersMiddleware,
} from './server/security.ts';
import {
  getTransactionalEmailStatus,
  sendPasswordResetEmail,
  sendVerificationEmail,
} from './server/transactionalEmail.ts';
import type {
  AiOperationType,
  AiUsageMode,
  EncryptionType,
  MailboxConnectionType,
  MailboxProviderType,
  SafeMailbox,
  SafeUser,
  User,
  VariantCode,
} from './server/types.ts';
import { attachWebSocketServer, broadcastToOrg, getConnectedClientCount } from './server/ws.ts';
import { launchCampaignLeads, runWorkerTick, startAutonomousWorker, triggerAsyncWorkerTick } from './server/worker.ts';

function getErrorStatus(err: unknown, fallback = 500): number {
  if (typeof err === 'object' && err !== null && 'statusCode' in err) {
    const code = Number((err as { statusCode?: unknown }).statusCode);
    if (Number.isFinite(code) && code >= 400 && code < 600) return code;
  }
  return fallback;
}

interface AuthedRequest extends Request {
  user?: User & { organization_name: string };
  sessionTokenHash?: string;
}

function toSafeUser(u: User & { organization_name: string }): SafeUser {
  return {
    id: u.id,
    organization_id: u.organization_id,
    email: u.email,
    full_name: u.full_name,
    role: u.role,
    workspace_role: u.workspace_role,
    platform_role: u.platform_role,
    status: u.status,
    email_verified: u.email_verified,
    email_verified_at: u.email_verified_at,
    organization_name: u.organization_name,
    created_at: u.created_at,
  };
}

function toSafeMailbox(m: Awaited<ReturnType<typeof db.listMailboxes>>[number]): SafeMailbox {
  const {
    smtp_pass_enc,
    imap_pass_enc,
    encrypted_access_token,
    encrypted_refresh_token,
    ...rest
  } = m;
  return {
    ...rest,
    has_smtp_password: Boolean(smtp_pass_enc),
    has_imap_password: Boolean(imap_pass_enc),
    has_oauth_tokens: Boolean(encrypted_access_token || encrypted_refresh_token),
  };
}

function renderOAuthPopupHtml(params: {
  ok: boolean;
  provider: 'google' | 'microsoft';
  email?: string;
  error?: string;
}): string {
  const payload = JSON.stringify(
    params.ok
      ? { type: 'OAUTH_MAILBOX_CONNECTED', provider: params.provider, email: params.email || '' }
      : { type: 'OAUTH_MAILBOX_ERROR', provider: params.provider, error: params.error || 'OAuth authorization failed.' }
  );
  const safeMsg = (params.ok
    ? `Connected ${params.email || 'mailbox'} via ${params.provider === 'google' ? 'Google' : 'Microsoft'}. You can close this window.`
    : params.error || 'OAuth authorization failed.'
  )
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return `<!doctype html>
<html>
  <head><meta charset="utf-8"><title>GLIDE Mailbox OAuth</title></head>
  <body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;padding:40px;max-width:460px;margin:0 auto;color:#0F172A;background:#F7F7F7;">
    <div style="background:#ffffff;border:1px solid #E5E8EA;border-radius:12px;padding:24px;">
      <h2 style="margin:0 0 8px 0;font-size:17px;">${params.ok ? 'Mailbox Connected' : 'Connection Incomplete'}</h2>
      <p style="margin:0;font-size:13px;line-height:1.6;color:#575353;">${safeMsg}</p>
    </div>
    <script>
      (function() {
        var payload = ${payload};
        try {
          if (window.opener) {
            window.opener.postMessage(payload, '*');
            setTimeout(function() { window.close(); }, 350);
          }
        } catch (e) {}
      })();
    </script>
  </body>
</html>`;
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const tokenHash = hashToken(token);
    const user = await db.findSessionUser(tokenHash);
    if (!user) {
      res.status(401).json({ error: 'Session expired or invalid.' });
      return;
    }
    if (user.status === 'suspended' || !user.is_active) {
      res.status(403).json({ error: 'Your account has been suspended.' });
      return;
    }
    req.user = user;
    req.sessionTokenHash = tokenHash;
    next();
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Authentication check failed.' });
  }
}

function requireAdminOrOwner(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (
    !req.user ||
    (req.user.workspace_role !== 'workspace_owner' && req.user.role !== 'owner' && req.user.role !== 'admin')
  ) {
    res.status(403).json({ error: 'Workspace owner or administrator access required.' });
    return;
  }
  next();
}

function requireSuperAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user || req.user.platform_role !== 'super_admin') {
    res.status(403).json({ error: 'Super Admin access required.' });
    return;
  }
  next();
}

async function startServer() {
  await initSupabaseIfAvailable(decryptSecret);

  const app = express();
  app.set('trust proxy', true);
  app.use(securityHeadersMiddleware);
  app.use(corsProtectionMiddleware);
  app.use(express.json({ limit: '2mb' }));

  const server = http.createServer(app);
  attachWebSocketServer(server);

  // ===== Public Endpoints =====
  app.get('/api/health', async (_req, res) => {
    const dbStatus = getDatabaseStatus();
    res.json({
      ok: true,
      service: 'GLIDE AI',
      database: dbStatus,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      encryptionConfigured: isEncryptionKeyConfigured(),
      timestamp: new Date().toISOString(),
    });
  });

  // One-click CAN-SPAM / UK GDPR / PECR unsubscribe endpoint
  app.get('/api/unsubscribe/:token', async (req, res) => {
    try {
      const token = String(req.params.token || '').trim();
      const scheduled = await db.findScheduledEmailByUnsubscribeToken(token);
      if (!scheduled) {
        res.status(404).send('<html><body style="font-family:sans-serif;padding:40px;background:#060913;color:#e2e8f0;"><h2>Unsubscribe link invalid or expired.</h2></body></html>');
        return;
      }
      const lead = await db.getLead(scheduled.organization_id, scheduled.lead_id);
      if (lead) {
        await db.updateLead(scheduled.organization_id, lead.id, { outreach_status: 'unsubscribed' });
        await db.markLeadCampaignsStatusByLead(scheduled.organization_id, lead.id, 'unsubscribed');
        await db.cancelPendingEmailsForLead(scheduled.organization_id, lead.id);
        await db.addSuppressionRecord(scheduled.organization_id, {
          email: lead.email,
          scope: 'global',
          campaign_id: null,
          reason: 'unsubscribe',
          source: 'one_click_link',
          notes: `Unsubscribed via Campaign ${scheduled.campaign_id}`,
        });
        await db.recordEmailEvent({
          organization_id: scheduled.organization_id,
          scheduled_email_id: scheduled.id,
          campaign_id: scheduled.campaign_id,
          lead_id: lead.id,
          mailbox_id: scheduled.mailbox_id,
          event_type: 'unsubscribed',
          metadata: { step_number: scheduled.step_number },
        });
        broadcastToOrg(scheduled.organization_id, 'lead:updated', { leadId: lead.id, outreach_status: 'unsubscribed' });
      }
      res.send(
        '<html><body style="font-family:sans-serif;padding:48px;max-width:520px;margin:0 auto;background:#060913;color:#e2e8f0;"><h2>You have been unsubscribed</h2><p style="color:#94a3b8;line-height:1.6;">Your email address has been added to our suppression list and you will not receive any further outreach messages.</p></body></html>'
      );
    } catch {
      res.status(500).send('Unable to process unsubscribe request.');
    }
  });

  // Optional 1x1 open tracking pixel (only embedded when campaign.track_opens === true)
  const TRANSPARENT_PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
    'base64'
  );
  app.get('/api/track/open/:id.png', async (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const scheduled = await db.findScheduledEmailById(id);
      if (scheduled) {
        const campaign = await db.getCampaign(scheduled.organization_id, scheduled.campaign_id);
        if (campaign?.track_opens) {
          await db.recordEmailEvent({
            organization_id: scheduled.organization_id,
            scheduled_email_id: scheduled.id,
            campaign_id: scheduled.campaign_id,
            lead_id: scheduled.lead_id,
            mailbox_id: scheduled.mailbox_id,
            event_type: 'opened',
            metadata: { step_number: scheduled.step_number },
          });
          broadcastToOrg(scheduled.organization_id, 'analytics:updated', { event: 'opened', campaignId: scheduled.campaign_id });
        }
      }
    } catch {
      // Never fail pixel response
    }
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.send(TRANSPARENT_PNG);
  });

  // Vercel / external cron hook
  app.post('/api/cron/tick', async (req, res) => {
    const cronSecret = process.env.CRON_SECRET?.trim();
    if (cronSecret) {
      const provided = req.headers.authorization?.replace('Bearer ', '').trim();
      if (provided !== cronSecret) {
        res.status(401).json({ error: 'Unauthorized cron tick.' });
        return;
      }
    }
    const result = await runWorkerTick(true);
    res.json({ ok: true, ...result });
  });

  // ===== Authentication, Verification, Password Recovery & Workspaces =====
  app.get('/api/auth/status', async (_req, res) => {
    const hasUsers = await db.hasAnyUsers();
    res.json({
      hasUsers,
      passcodeConfigured: Boolean(process.env.ADMIN_PASSCODE?.trim()),
      transactionalEmailConfigured: getTransactionalEmailStatus().configured,
    });
  });

  app.post('/api/auth/setup', authRegisterLimiter, async (req, res) => {
    try {
      const hasUsers = await db.hasAnyUsers();
      if (hasUsers) {
        res.status(403).json({ error: 'Workspace already initialized. Please sign in.' });
        return;
      }
      const { orgName, fullName, email, password } = req.body as {
        orgName?: string;
        fullName?: string;
        email?: string;
        password?: string;
      };
      const cleanEmail = String(email || '').trim().toLowerCase();
      const cleanName = sanitizeSingleLine(fullName, 120);
      const cleanOrg = sanitizeSingleLine(orgName, 120);

      if (!isValidEmailFormat(cleanEmail) || !password || password.length < 8 || password.length > 128 || !cleanName) {
        res.status(400).json({ error: 'Provide full name, valid email, and password (8–128 characters).' });
        return;
      }

      const { org, user } = await db.createOrganizationWithOwner({
        orgName: cleanOrg || 'GLIDE Media',
        fullName: cleanName,
        email: cleanEmail,
        passwordHash: hashPassword(password),
        platformRole: 'super_admin',
        emailVerified: false,
      });

      const { rawToken: verifyToken, tokenHash: verifyHash } = generateSessionToken();
      await db.createEmailVerificationToken(
        user.id,
        user.email,
        verifyHash,
        new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
      );
      const baseUrl = getCanonicalBaseUrl(req);
      const verifyDispatch = await sendVerificationEmail({
        to: user.email,
        fullName: user.full_name,
        verifyUrl: `${baseUrl}/?verifyToken=${encodeURIComponent(verifyToken)}`,
      });

      const { rawToken, tokenHash } = generateSessionToken();
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      await db.createSession(user.id, org.id, tokenHash, expiresAt);

      const workspaces = await db.listUserWorkspaces(user.id);
      res.json({
        token: rawToken,
        user: toSafeUser({ ...user, organization_name: org.name }),
        workspaces,
        verificationEmailSent: verifyDispatch.sent,
        transactionalConfigured: verifyDispatch.configured,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Workspace setup failed.' });
    }
  });

  app.post('/api/auth/register', authRegisterLimiter, async (req, res) => {
    try {
      const { orgName, fullName, email, password } = req.body as {
        orgName?: string;
        fullName?: string;
        email?: string;
        password?: string;
      };
      const cleanEmail = String(email || '').trim().toLowerCase();
      const cleanName = sanitizeSingleLine(fullName, 120);
      const cleanOrg = sanitizeSingleLine(orgName, 120);

      if (!cleanName || !isValidEmailFormat(cleanEmail) || !password || password.length < 8 || password.length > 128) {
        res.status(400).json({ error: 'Provide full name, valid work email, and password (8–128 characters).' });
        return;
      }

      const existing = await db.findUserByEmail(cleanEmail);
      if (existing) {
        res.status(409).json({ error: 'An account with this email already exists. Please sign in instead.' });
        return;
      }

      const { org, user } = await db.createOrganizationWithOwner({
        orgName: cleanOrg || `${cleanName.split(' ')[0]}'s Workspace`,
        fullName: cleanName,
        email: cleanEmail,
        passwordHash: hashPassword(password),
        platformRole: 'user',
        emailVerified: false,
      });

      const { rawToken: verifyToken, tokenHash: verifyHash } = generateSessionToken();
      await db.createEmailVerificationToken(
        user.id,
        user.email,
        verifyHash,
        new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
      );
      const baseUrl = getCanonicalBaseUrl(req);
      const verifyDispatch = await sendVerificationEmail({
        to: user.email,
        fullName: user.full_name,
        verifyUrl: `${baseUrl}/?verifyToken=${encodeURIComponent(verifyToken)}`,
      });

      const { rawToken, tokenHash } = generateSessionToken();
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      await db.createSession(user.id, org.id, tokenHash, expiresAt);

      const workspaces = await db.listUserWorkspaces(user.id);
      res.status(201).json({
        token: rawToken,
        user: toSafeUser({ ...user, organization_name: org.name }),
        workspaces,
        verificationEmailSent: verifyDispatch.sent,
        transactionalConfigured: verifyDispatch.configured,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Account registration failed.' });
    }
  });

  app.post('/api/auth/verify-email', authRecoveryLimiter, async (req, res) => {
    try {
      const token = String((req.body as { token?: string })?.token || '').trim();
      if (!token) {
        res.status(400).json({ error: 'Verification token is required.' });
        return;
      }
      const outcome = await db.consumeEmailVerificationToken(hashToken(token));
      if (!outcome.ok || !outcome.userId) {
        res.status(400).json({ error: outcome.reason || 'Invalid or expired verification token.' });
        return;
      }
      const updatedUser = await db.findUserById(outcome.userId);
      if (updatedUser) {
        await db.logActivity({
          organization_id: updatedUser.organization_id,
          actor_id: updatedUser.id,
          entity_type: 'user',
          entity_id: updatedUser.id,
          action: 'email_verified',
          summary: `Verified account email ${updatedUser.email}`,
          level: 'info',
        });
      }
      res.json({
        ok: true,
        message: 'Your email address has been verified.',
        user: updatedUser ? toSafeUser(updatedUser) : null,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Email verification failed.' });
    }
  });

  app.post('/api/auth/resend-verification', requireAuth, authRecoveryLimiter, async (req: AuthedRequest, res) => {
    try {
      const user = req.user!;
      if (user.email_verified) {
        res.json({ ok: true, alreadyVerified: true, message: 'Email address is already verified.' });
        return;
      }
      const { rawToken, tokenHash } = generateSessionToken();
      await db.createEmailVerificationToken(
        user.id,
        user.email,
        tokenHash,
        new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
      );
      const baseUrl = getCanonicalBaseUrl(req);
      const dispatch = await sendVerificationEmail({
        to: user.email,
        fullName: user.full_name,
        verifyUrl: `${baseUrl}/?verifyToken=${encodeURIComponent(rawToken)}`,
      });
      res.json({
        ok: dispatch.sent,
        sent: dispatch.sent,
        configured: dispatch.configured,
        message: dispatch.sent
          ? `Verification link sent to ${user.email}.`
          : dispatch.error || 'Transactional email service is not configured.',
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to send verification email.' });
    }
  });

  app.post('/api/auth/forgot-password', authRecoveryLimiter, async (req, res) => {
    try {
      const email = String((req.body as { email?: string })?.email || '').trim().toLowerCase();
      if (!isValidEmailFormat(email)) {
        res.status(400).json({ error: 'Enter a valid email address.' });
        return;
      }

      const txStatus = getTransactionalEmailStatus();
      const user = await db.findUserByEmail(email);
      if (user && user.is_active && user.status === 'active') {
        const { rawToken, tokenHash } = generateSessionToken();
        const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
        await db.createPasswordResetToken(user.id, user.email, tokenHash, expiresAt);
        const baseUrl = getCanonicalBaseUrl(req);
        await sendPasswordResetEmail({
          to: user.email,
          fullName: user.full_name,
          resetUrl: `${baseUrl}/?resetToken=${encodeURIComponent(rawToken)}`,
        });
        await db.logActivity({
          organization_id: user.organization_id,
          actor_id: user.id,
          entity_type: 'user',
          entity_id: user.id,
          action: 'password_reset_requested',
          summary: `Password reset token generated for ${user.email}`,
          level: 'info',
        });
      }

      res.status(202).json({
        ok: true,
        transactionalConfigured: txStatus.configured,
        message: txStatus.configured
          ? 'If an account matches this email, a single-use password reset link has been sent (valid for 30 minutes).'
          : 'Recovery request recorded. Configure TRANSACTIONAL_SMTP_* or RESEND_API_KEY on the server to deliver reset emails automatically.',
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Password recovery request failed.' });
    }
  });

  app.post('/api/auth/reset-password', authRecoveryLimiter, async (req, res) => {
    try {
      const { token, newPassword } = req.body as { token?: string; newPassword?: string };
      if (!token?.trim() || !newPassword || newPassword.length < 8 || newPassword.length > 128) {
        res.status(400).json({ error: 'Provide a valid reset token and a new password (8–128 characters).' });
        return;
      }
      const outcome = await db.consumePasswordResetToken(hashToken(token.trim()));
      if (!outcome.ok || !outcome.userId) {
        res.status(400).json({ error: outcome.reason || 'Invalid or expired password reset token.' });
        return;
      }

      await db.updateUserPassword(outcome.userId, hashPassword(newPassword));
      await db.revokeUserSessions(outcome.userId);
      const user = await db.findUserById(outcome.userId);
      if (user) {
        await db.logActivity({
          organization_id: user.organization_id,
          actor_id: user.id,
          entity_type: 'user',
          entity_id: user.id,
          action: 'password_reset_completed',
          summary: `Password reset completed and active sessions revoked for ${user.email}`,
          level: 'info',
        });
      }
      res.json({ ok: true, message: 'Password updated successfully. Please sign in with your new password.' });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Password reset failed.' });
    }
  });

  app.post('/api/public/contact', publicContactLimiter, async (req: AuthedRequest, res) => {
    try {
      const { name, email, company, subject, message } = req.body as {
        name?: string;
        email?: string;
        company?: string;
        subject?: string;
        message?: string;
      };
      const cleanName = sanitizeSingleLine(name, 120);
      const cleanEmail = String(email || '').trim().toLowerCase();
      const cleanMessage = sanitizeMultiline(message, 4000);
      if (!cleanName || !isValidEmailFormat(cleanEmail) || !cleanMessage) {
        res.status(400).json({ error: 'Please complete your name, valid email address, and message.' });
        return;
      }

      let authedUser: (User & { organization_name: string }) | null = null;
      const authHeader = req.headers.authorization || '';
      const rawToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (rawToken) {
        authedUser = await db.findSessionUser(hashToken(rawToken));
      }

      const ticket = await db.createSupportTicket({
        organization_id: authedUser?.organization_id || null,
        user_id: authedUser?.id || null,
        name: cleanName,
        email: cleanEmail,
        company: sanitizeSingleLine(company, 140),
        subject: sanitizeSingleLine(subject || 'General Inquiry', 160),
        message: cleanMessage,
      });

      res.status(201).json({
        ok: true,
        ticketId: ticket.ticket_code,
        subject: ticket.subject,
        company: ticket.company,
        receivedAt: ticket.created_at,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to submit support request.' });
    }
  });

  app.post('/api/auth/login', authLoginLimiter, async (req, res) => {
    try {
      const { email, password } = req.body as { email?: string; password?: string };
      if (!email || !password) {
        res.status(400).json({ error: 'Email and password are required.' });
        return;
      }
      const user = await db.findUserByEmail(email);
      if (!user) {
        res.status(401).json({ error: 'Invalid credentials.' });
        return;
      }
      const envPasscode = process.env.ADMIN_PASSCODE?.trim();
      const passcodeMatch = Boolean(envPasscode && user.platform_role === 'super_admin' && password === envPasscode);
      if (!passcodeMatch && !verifyPassword(password, user.password_hash)) {
        res.status(401).json({ error: 'Invalid credentials.' });
        return;
      }
      if (!user.is_active || user.status === 'suspended') {
        res.status(403).json({ error: 'This account has been suspended. Contact support for assistance.' });
        return;
      }

      const { rawToken, tokenHash } = generateSessionToken();
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      await db.createSession(user.id, user.organization_id, tokenHash, expiresAt);
      const workspaces = await db.listUserWorkspaces(user.id);

      res.json({
        token: rawToken,
        user: toSafeUser(user),
        workspaces,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Sign-in failed.' });
    }
  });

  app.post('/api/auth/logout', async (req, res) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (token) {
      await db.deleteSession(hashToken(token));
    }
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, async (req: AuthedRequest, res) => {
    const workspaces = await db.listUserWorkspaces(req.user!.id);
    res.json({ user: toSafeUser(req.user!), workspaces });
  });

  // ===== Account Lifecycle & Multi-Workspace Switching =====
  app.get('/api/account/profile', requireAuth, async (req: AuthedRequest, res) => {
    const [workspaces, subscription] = await Promise.all([
      db.listUserWorkspaces(req.user!.id),
      db.getSubscription(req.user!.organization_id),
    ]);
    res.json({
      user: toSafeUser(req.user!),
      workspaces,
      subscription,
      transactionalConfigured: getTransactionalEmailStatus().configured,
    });
  });

  app.patch('/api/account/profile', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const { full_name, email } = req.body as { full_name?: string; email?: string };
      const patch: { full_name?: string; email?: string; email_verified?: boolean; email_verified_at?: string | null } = {};
      if (typeof full_name === 'string') {
        const clean = sanitizeSingleLine(full_name, 120);
        if (!clean) {
          res.status(400).json({ error: 'Full name cannot be empty.' });
          return;
        }
        patch.full_name = clean;
      }
      let verificationEmailSent = false;
      if (typeof email === 'string') {
        const cleanEmail = email.trim().toLowerCase();
        if (!isValidEmailFormat(cleanEmail)) {
          res.status(400).json({ error: 'Enter a valid email address.' });
          return;
        }
        if (cleanEmail !== req.user!.email) {
          const conflict = await db.findUserByEmail(cleanEmail);
          if (conflict && conflict.id !== req.user!.id) {
            res.status(409).json({ error: 'Another account is already using this email address.' });
            return;
          }
          patch.email = cleanEmail;
          patch.email_verified = false;
          patch.email_verified_at = null;
        }
      }

      const updated = await db.updateUserProfile(req.user!.id, patch);
      if (!updated) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }
      if (patch.email) {
        const { rawToken, tokenHash } = generateSessionToken();
        await db.createEmailVerificationToken(
          updated.id,
          updated.email,
          tokenHash,
          new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
        );
        const dispatch = await sendVerificationEmail({
          to: updated.email,
          fullName: updated.full_name,
          verifyUrl: `${getCanonicalBaseUrl(req)}/?verifyToken=${encodeURIComponent(rawToken)}`,
        });
        verificationEmailSent = dispatch.sent;
      }

      res.json({ user: toSafeUser(updated), verificationEmailSent });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Profile update failed.' });
    }
  });

  app.post('/api/account/change-password', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const { currentPassword, newPassword } = req.body as { currentPassword?: string; newPassword?: string };
      if (!currentPassword || !newPassword || newPassword.length < 8 || newPassword.length > 128) {
        res.status(400).json({ error: 'Provide your current password and a new password (8–128 characters).' });
        return;
      }
      if (!verifyPassword(currentPassword, req.user!.password_hash)) {
        res.status(401).json({ error: 'Current password is incorrect.' });
        return;
      }
      await db.updateUserPassword(req.user!.id, hashPassword(newPassword));
      await db.revokeUserSessions(req.user!.id, req.sessionTokenHash);
      await db.logActivity({
        organization_id: req.user!.organization_id,
        actor_id: req.user!.id,
        entity_type: 'user',
        entity_id: req.user!.id,
        action: 'password_changed',
        summary: `Account password updated by ${req.user!.email}`,
        level: 'info',
      });
      res.json({ ok: true, message: 'Password updated and other active sessions signed out.' });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Password change failed.' });
    }
  });

  app.delete('/api/account', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const { password } = req.body as { password?: string };
      if (!password || !verifyPassword(password, req.user!.password_hash)) {
        res.status(401).json({ error: 'Confirm your current password to delete your account.' });
        return;
      }
      await db.deleteUserAccount(req.user!.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Account deletion failed.' });
    }
  });

  app.get('/api/workspaces', requireAuth, async (req: AuthedRequest, res) => {
    const workspaces = await db.listUserWorkspaces(req.user!.id);
    res.json({
      activeWorkspaceId: req.user!.organization_id,
      workspaces,
    });
  });

  app.post('/api/workspaces', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const name = sanitizeSingleLine((req.body as { name?: string })?.name, 120);
      if (!name) {
        res.status(400).json({ error: 'Workspace name is required.' });
        return;
      }
      const workspace = await db.createWorkspaceForUser(req.user!.id, name, req.user!.email);
      const workspaces = await db.listUserWorkspaces(req.user!.id);
      res.status(201).json({ workspace, workspaces });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create workspace.' });
    }
  });

  app.post('/api/workspaces/switch', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const workspaceId = String((req.body as { workspaceId?: string })?.workspaceId || '').trim();
      if (!workspaceId) {
        res.status(400).json({ error: 'workspaceId is required.' });
        return;
      }
      const switched = await db.switchActiveSessionWorkspace(req.sessionTokenHash!, req.user!.id, workspaceId);
      if (!switched) {
        res.status(403).json({ error: 'You do not have membership access to this workspace.' });
        return;
      }
      const updatedUser = await db.findSessionUser(req.sessionTokenHash!);
      const workspaces = await db.listUserWorkspaces(req.user!.id);
      res.json({
        user: updatedUser ? toSafeUser(updatedUser) : toSafeUser(req.user!),
        workspaces,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Workspace switch failed.' });
    }
  });

  // ===== Overview & Analytics =====
  app.get('/api/analytics/overview', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const orgId = req.user!.organization_id;
      const [leads, campaigns, mailboxes, events, scheduled, conversations, activity, jobs, notifications, variantPerformance] =
        await Promise.all([
          db.listLeads(orgId),
          db.listCampaigns(orgId),
          db.listMailboxes(orgId),
          db.listEmailEvents(orgId, 2000),
          db.listScheduledEmails(orgId),
          db.listConversations(orgId),
          db.listActivityLogs(orgId, 25),
          db.listRecentJobs(orgId, 20),
          db.listNotifications(orgId, 20),
          db.getVariantPerformance(orgId),
        ]);

      const sentEvents = events.filter((e) => e.event_type === 'sent');
      const failedEvents = events.filter((e) => e.event_type === 'failed');
      const openEvents = events.filter((e) => e.event_type === 'opened');
      const replyEvents = events.filter((e) => e.event_type === 'replied');
      const bounceEvents = events.filter((e) => e.event_type === 'bounced');

      const emailsSent = sentEvents.length;
      const emailsBounced = bounceEvents.length;
      const emailsDelivered = Math.max(0, emailsSent - emailsBounced);
      const uniqueOpened = new Set(openEvents.map((e) => e.scheduled_email_id || e.lead_id)).size;
      const uniqueReplied = Math.max(
        new Set(replyEvents.map((e) => e.lead_id)).size,
        conversations.filter((c) => !['Bounce', 'Out of office'].includes(c.classification)).length
      );
      const positiveConversations = conversations.filter((c) =>
        ['Interested', 'Positive', 'Meeting request'].includes(c.classification)
      );
      const meetingsRequested = conversations.filter((c) => c.classification === 'Meeting request').length;

      const openRate = emailsDelivered > 0 ? Number(((uniqueOpened / emailsDelivered) * 100).toFixed(1)) : 0;
      const replyRate = emailsDelivered > 0 ? Number(((uniqueReplied / emailsDelivered) * 100).toFixed(1)) : 0;
      const positiveReplyRate =
        emailsDelivered > 0 ? Number(((positiveConversations.length / emailsDelivered) * 100).toFixed(1)) : 0;
      const bounceRate = emailsSent > 0 ? Number(((emailsBounced / emailsSent) * 100).toFixed(1)) : 0;

      // Build 14-day time series strictly from actual DB events
      const dayBuckets = new Map<string, { date: string; sent: number; opens: number; replies: number; bounces: number }>();
      for (let d = 13; d >= 0; d--) {
        const dt = new Date(Date.now() - d * 86_400_000).toISOString().slice(0, 10);
        dayBuckets.set(dt, { date: dt.slice(5), sent: 0, opens: 0, replies: 0, bounces: 0 });
      }
      for (const ev of events) {
        const day = ev.created_at.slice(0, 10);
        const bucket = dayBuckets.get(day);
        if (!bucket) continue;
        if (ev.event_type === 'sent') bucket.sent++;
        if (ev.event_type === 'opened') bucket.opens++;
        if (ev.event_type === 'replied') bucket.replies++;
        if (ev.event_type === 'bounced') bucket.bounces++;
      }

      const campaignBreakdown = await Promise.all(
        campaigns.map(async (c) => {
          const cLeads = await db.listCampaignLeads(orgId, c.id);
          const cSent = sentEvents.filter((e) => e.campaign_id === c.id).length;
          const cOpens = openEvents.filter((e) => e.campaign_id === c.id).length;
          const cReplies = conversations.filter((cv) => cv.campaign_id === c.id).length;
          const cPositive = conversations.filter(
            (cv) => cv.campaign_id === c.id && ['Interested', 'Positive', 'Meeting request'].includes(cv.classification)
          ).length;
          const cBounced = bounceEvents.filter((e) => e.campaign_id === c.id).length;
          return {
            id: c.id,
            name: c.name,
            status: c.status,
            leadsCount: cLeads.length,
            sent: cSent,
            opens: cOpens,
            replies: cReplies,
            positiveReplies: cPositive,
            bounces: cBounced,
            replyRate: cSent > 0 ? Number(((cReplies / cSent) * 100).toFixed(1)) : 0,
          };
        })
      );

      const mailboxBreakdown = mailboxes.map((m) => ({
        id: m.id,
        email: m.email,
        health_status: m.health_status,
        is_enabled: m.is_enabled,
        sent_today: m.sent_today,
        daily_limit: m.daily_limit,
        total_sent: m.total_sent,
        bounces: bounceEvents.filter((e) => e.mailbox_id === m.id).length,
        replies: conversations.filter((cv) => cv.mailbox_id === m.id).length,
      }));

      const classificationCounts: Record<string, number> = {};
      for (const c of conversations) {
        classificationCounts[c.classification] = (classificationCounts[c.classification] || 0) + 1;
      }

      const sevenDaysAgoIso = new Date(Date.now() - 7 * 86_400_000).toISOString();
      const todayPrefix = new Date().toISOString().slice(0, 10);
      const usageLogs7d = await db.listGeminiUsageLogs(orgId, sevenDaysAgoIso, 2000);
      const usageToday = usageLogs7d.filter((l) => l.created_at.startsWith(todayPrefix));

      const leadMap = new Map(leads.map((l) => [l.id, l]));
      const campaignMap = new Map(campaigns.map((c) => [c.id, c]));

      const upcomingFollowups = scheduled
        .filter((s) => s.status === 'pending')
        .sort((a, b) => a.scheduled_for_utc.localeCompare(b.scheduled_for_utc))
        .slice(0, 6)
        .map((s) => {
          const lead = leadMap.get(s.lead_id);
          const camp = campaignMap.get(s.campaign_id);
          return {
            id: s.id,
            lead_name: lead ? `${lead.first_name} ${lead.last_name}`.trim() || lead.company_name || lead.email : 'Prospect',
            lead_email: lead?.email || '',
            campaign_name: camp?.name || 'Campaign',
            step_number: s.step_number,
            variant_code: s.variant_code,
            subject: s.subject,
            scheduled_for_utc: s.scheduled_for_utc,
          };
        });

      const recentReplies = conversations.slice(0, 6).map((c) => ({
        id: c.id,
        prospect_name: c.prospect_name || c.prospect_email,
        prospect_email: c.prospect_email,
        subject: c.subject,
        classification: c.classification,
        last_message_at: c.last_message_at,
        is_read: c.is_read,
      }));

      res.json({
        kpis: {
          totalLeads: leads.length,
          researchedLeads: leads.filter((l) => l.research_status === 'completed').length,
          totalCampaigns: campaigns.length,
          activeCampaigns: campaigns.filter((c) => c.status === 'active').length,
          emailsSent,
          emailsDelivered,
          deliveryFailures: failedEvents.length,
          repliesReceived: uniqueReplied,
          openRate,
          replyRate,
          positiveReplyRate,
          bounceRate,
          interestedProspects: positiveConversations.length,
          meetingsRequested,
          activeMailboxes: mailboxes.filter((m) => m.is_enabled).length,
          totalMailboxes: mailboxes.length,
          scheduledEmails: scheduled.filter((s) => s.status === 'pending').length,
        },
        aiUsageToday: {
          requestsToday: usageToday.length,
          successToday: usageToday.filter((l) => l.status === 'success').length,
          rateLimits429Today: usageToday.filter((l) => l.status === 'rate_limited').length,
          total7d: usageLogs7d.length,
        },
        dailyChart: Array.from(dayBuckets.values()),
        campaignBreakdown,
        mailboxBreakdown,
        variantPerformance,
        classificationBreakdown: Object.entries(classificationCounts).map(([name, value]) => ({ name, value })),
        recentActivity: activity,
        recentReplies,
        upcomingFollowups,
        recentJobs: jobs,
        notifications,
        systemHealth: {
          databaseDriver: getDatabaseStatus().driver,
          wsClients: getConnectedClientCount(orgId),
          geminiConfigured: await hasAvailableGeminiKey(orgId),
          pendingJobs: jobs.filter((j) => j.status === 'pending' || j.status === 'running').length,
          failedJobs: jobs.filter((j) => j.status === 'failed').length,
        },
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load analytics.' });
    }
  });

  app.get('/api/admin/overview', requireAuth, requireSuperAdmin, async (_req: AuthedRequest, res) => {
    try {
      const platformOverview = await db.getPlatformAdminOverview();
      res.json({
        ...platformOverview,
        database: getDatabaseStatus(),
        encryptionConfigured: isEncryptionKeyConfigured(),
        envGeminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
        transactionalEmail: getTransactionalEmailStatus(),
        oauthReadiness: {
          googleConfigured: isGoogleOAuthConfigured(),
          microsoftConfigured: isMicrosoftOAuthConfigured(),
        },
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load platform admin metrics.' });
    }
  });

  app.patch('/api/admin/users/:id/status', requireAuth, requireSuperAdmin, async (req: AuthedRequest, res) => {
    try {
      const targetId = String(req.params.id);
      if (targetId === req.user!.id) {
        res.status(400).json({ error: 'You cannot suspend your own Super Admin account.' });
        return;
      }
      const { status } = req.body as { status?: 'active' | 'suspended' };
      if (status !== 'active' && status !== 'suspended') {
        res.status(400).json({ error: "Status must be 'active' or 'suspended'." });
        return;
      }
      const updated = await db.updateUserAdminStatus(targetId, { status });
      if (!updated) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }
      await db.logActivity({
        organization_id: updated.organization_id,
        actor_id: req.user!.id,
        entity_type: 'admin_user',
        entity_id: updated.id,
        action: status === 'suspended' ? 'user_suspended' : 'user_reactivated',
        summary: `Super Admin ${req.user!.email} set user ${updated.email} status to ${status}`,
        level: status === 'suspended' ? 'warning' : 'info',
      });
      res.json({ user: toSafeUser(updated) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update user status.' });
    }
  });

  app.patch('/api/admin/workspaces/:id/subscription', requireAuth, requireSuperAdmin, async (req: AuthedRequest, res) => {
    try {
      const workspaceId = String(req.params.id);
      const b = req.body as {
        plan_tier?: 'starter' | 'growth' | 'agency' | 'byok_preview';
        status?: 'active' | 'trialing' | 'past_due' | 'suspended' | 'cancelled';
        monthly_price_cents?: number;
        lead_limit?: number;
        mailbox_limit?: number;
        daily_email_limit?: number;
      };
      const updated = await db.updateSubscription(workspaceId, {
        ...(b.plan_tier ? { plan_tier: b.plan_tier } : {}),
        ...(b.status ? { status: b.status } : {}),
        ...(b.monthly_price_cents !== undefined ? { monthly_price_cents: Math.max(0, Number(b.monthly_price_cents)) } : {}),
        ...(b.lead_limit !== undefined ? { lead_limit: Math.max(10, Number(b.lead_limit)) } : {}),
        ...(b.mailbox_limit !== undefined ? { mailbox_limit: Math.max(1, Number(b.mailbox_limit)) } : {}),
        ...(b.daily_email_limit !== undefined ? { daily_email_limit: Math.max(10, Number(b.daily_email_limit)) } : {}),
      });
      await db.logActivity({
        organization_id: workspaceId,
        actor_id: req.user!.id,
        entity_type: 'subscription',
        entity_id: updated.id,
        action: 'subscription_updated',
        summary: `Super Admin updated plan to ${updated.plan_tier} (${updated.status})`,
        level: 'info',
      });
      res.json({ subscription: updated });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update workspace subscription.' });
    }
  });

  app.patch('/api/admin/support/:id', requireAuth, requireSuperAdmin, async (req: AuthedRequest, res) => {
    try {
      const b = req.body as { status?: 'open' | 'in_progress' | 'resolved'; admin_note?: string };
      const updated = await db.updateSupportTicket(String(req.params.id), {
        ...(b.status ? { status: b.status } : {}),
        ...(b.admin_note !== undefined ? { admin_note: sanitizeMultiline(b.admin_note, 1000) } : {}),
      });
      if (!updated) {
        res.status(404).json({ error: 'Support ticket not found.' });
        return;
      }
      await db.logActivity({
        organization_id: updated.organization_id || req.user!.organization_id,
        actor_id: req.user!.id,
        entity_type: 'support_ticket',
        entity_id: updated.id,
        action: 'support_ticket_updated',
        summary: `Support ticket ${updated.ticket_code} marked ${updated.status}`,
        level: 'info',
      });
      res.json({ ticket: updated });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update support ticket.' });
    }
  });

  app.get('/api/admin/ai-overview', requireAuth, requireSuperAdmin, async (_req: AuthedRequest, res) => {
    try {
      const overview = await db.getPlatformAiOverview();
      res.json({
        ...overview,
        managedPoolKeyConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load AI control telemetry.' });
    }
  });

  app.put('/api/admin/ai-config', requireAuth, requireSuperAdmin, async (req: AuthedRequest, res) => {
    try {
      const b = req.body as Record<string, unknown>;
      const patch: Record<string, unknown> = {};
      if (typeof b.managed_ai_enabled === 'boolean') patch.managed_ai_enabled = b.managed_ai_enabled;
      if (typeof b.default_model === 'string' && ALLOWED_MODELS.has(b.default_model)) patch.default_model = b.default_model;
      if (b.default_monthly_credits !== undefined) patch.default_monthly_credits = Math.max(0, Math.floor(Number(b.default_monthly_credits)));
      if (b.default_daily_credit_limit !== undefined) patch.default_daily_credit_limit = Math.max(1, Math.floor(Number(b.default_daily_credit_limit)));
      if (b.global_daily_usd_cap_cents !== undefined) patch.global_daily_usd_cap_cents = Math.max(10, Math.floor(Number(b.global_daily_usd_cap_cents)));
      if (b.global_monthly_usd_cap_cents !== undefined) patch.global_monthly_usd_cap_cents = Math.max(50, Math.floor(Number(b.global_monthly_usd_cap_cents)));
      if (b.max_output_tokens !== undefined) patch.max_output_tokens = Math.min(8192, Math.max(256, Math.floor(Number(b.max_output_tokens))));
      if (b.max_input_chars !== undefined) patch.max_input_chars = Math.min(80000, Math.max(2000, Math.floor(Number(b.max_input_chars))));
      if (b.request_timeout_ms !== undefined) patch.request_timeout_ms = Math.min(60000, Math.max(5000, Math.floor(Number(b.request_timeout_ms))));
      if (b.max_retries !== undefined) patch.max_retries = Math.min(4, Math.max(0, Math.floor(Number(b.max_retries))));

      if (b.credit_costs && typeof b.credit_costs === 'object') {
        const cleanCosts: Partial<Record<AiOperationType, number>> = {};
        const ops: AiOperationType[] = [
          'quick_email',
          'three_variations',
          'followup_sequence',
          'deep_research',
          'reply_analysis',
          'knowledge_embedding',
          'optimizer',
          'assistant',
        ];
        for (const op of ops) {
          const val = (b.credit_costs as Record<string, unknown>)[op];
          if (val !== undefined && Number.isFinite(Number(val))) {
            cleanCosts[op] = Math.min(50, Math.max(1, Math.floor(Number(val))));
          }
        }
        patch.credit_costs = cleanCosts;
      }

      const config = await db.updatePlatformAiConfig(patch);
      await db.logActivity({
        organization_id: req.user!.organization_id,
        actor_id: req.user!.id,
        entity_type: 'platform_ai_config',
        entity_id: 'default',
        action: 'ai_config_updated',
        summary: `Super Admin updated global AI guardrails (managed=${config.managed_ai_enabled}, model=${config.default_model})`,
        level: 'info',
      });
      res.json({ config });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update platform AI config.' });
    }
  });

  app.patch('/api/admin/workspaces/:id/ai-limits', requireAuth, requireSuperAdmin, async (req: AuthedRequest, res) => {
    try {
      const workspaceId = String(req.params.id);
      const b = req.body as Record<string, unknown>;
      const settingsPatch: Record<string, unknown> = {};
      if (b.ai_mode === 'byok' || b.ai_mode === 'managed') settingsPatch.ai_mode = b.ai_mode;
      if (typeof b.preferred_model === 'string' && ALLOWED_MODELS.has(b.preferred_model)) {
        settingsPatch.preferred_model = b.preferred_model;
      }
      if (b.monthly_credit_limit !== undefined) settingsPatch.monthly_credit_limit = Math.max(0, Math.floor(Number(b.monthly_credit_limit)));
      if (b.daily_credit_limit !== undefined) settingsPatch.daily_credit_limit = Math.max(0, Math.floor(Number(b.daily_credit_limit)));
      if (b.monthly_usd_cap_cents !== undefined) settingsPatch.monthly_usd_cap_cents = Math.max(0, Math.floor(Number(b.monthly_usd_cap_cents)));
      if (b.daily_usd_cap_cents !== undefined) settingsPatch.daily_usd_cap_cents = Math.max(0, Math.floor(Number(b.daily_usd_cap_cents)));
      if (typeof b.ai_restricted === 'boolean') settingsPatch.ai_restricted = b.ai_restricted;
      if (typeof b.restriction_reason === 'string') settingsPatch.restriction_reason = sanitizeSingleLine(b.restriction_reason, 240);

      const settings = await db.updateWorkspaceAiSettings(workspaceId, settingsPatch);

      let balance = await db.getOrCreateCreditBalance(workspaceId);
      const shouldAdjustBalance =
        b.allocated_credits !== undefined ||
        b.bonus_credits !== undefined ||
        b.used_credits !== undefined ||
        b.monthly_credit_limit !== undefined;

      if (shouldAdjustBalance) {
        balance = await db.adjustWorkspaceCreditBalance(workspaceId, {
          allocated_credits:
            b.allocated_credits !== undefined
              ? Number(b.allocated_credits)
              : b.monthly_credit_limit !== undefined
              ? Number(b.monthly_credit_limit)
              : undefined,
          bonus_credits: b.bonus_credits !== undefined ? Number(b.bonus_credits) : undefined,
          used_credits: b.used_credits !== undefined ? Number(b.used_credits) : undefined,
          reason: typeof b.reason === 'string' && b.reason.trim() ? sanitizeSingleLine(b.reason, 200) : 'Super Admin quota update',
          userId: req.user!.id,
        });
      }

      await db.logActivity({
        organization_id: workspaceId,
        actor_id: req.user!.id,
        entity_type: 'workspace_ai_settings',
        entity_id: workspaceId,
        action: 'workspace_ai_limits_updated',
        summary: `Super Admin updated AI controls (mode=${settings.ai_mode}, limit=${settings.monthly_credit_limit}, bonus=${balance.bonus_credits}, restricted=${settings.ai_restricted})`,
        level: settings.ai_restricted ? 'warning' : 'info',
      });

      res.json({ settings, balance });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update workspace AI limits.' });
    }
  });

  app.post('/api/analytics/optimize', requireAuth, aiEndpointLimiter, async (req: AuthedRequest, res) => {
    try {
      const orgId = req.user!.organization_id;
      const [leads, campaigns, events, conversations, mailboxes] = await Promise.all([
        db.listLeads(orgId),
        db.listCampaigns(orgId),
        db.listEmailEvents(orgId, 1000),
        db.listConversations(orgId),
        db.listMailboxes(orgId),
      ]);

      const snapshot = {
        totalLeads: leads.length,
        researchedLeads: leads.filter((l) => l.research_status === 'completed').length,
        campaigns: campaigns.map((c) => ({
          name: c.name,
          status: c.status,
          services: c.selected_services,
          sent: events.filter((e) => e.campaign_id === c.id && e.event_type === 'sent').length,
          replies: conversations.filter((cv) => cv.campaign_id === c.id).length,
          positive: conversations.filter(
            (cv) => cv.campaign_id === c.id && ['Interested', 'Positive', 'Meeting request'].includes(cv.classification)
          ).length,
          bounces: events.filter((e) => e.campaign_id === c.id && e.event_type === 'bounced').length,
        })),
        mailboxes: mailboxes.map((m) => ({
          email: m.email,
          health: m.health_status,
          sentToday: m.sent_today,
          dailyLimit: m.daily_limit,
          totalSent: m.total_sent,
        })),
        replyClassifications: conversations.reduce<Record<string, number>>((acc, c) => {
          acc[c.classification] = (acc[c.classification] || 0) + 1;
          return acc;
        }, {}),
      };

      const analysis = await generateCampaignInsights(orgId, snapshot, { userId: req.user!.id });
      res.json(analysis);
    } catch (err) {
      res.status(getErrorStatus(err, 500)).json({ error: err instanceof Error ? err.message : 'Optimization analysis failed.' });
    }
  });

  // ===== Auto-Learning & A/B Variant Performance =====
  app.get('/api/learning', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const orgId = req.user!.organization_id;
      const [insights, variantStats] = await Promise.all([
        db.listLearningInsights(orgId, false),
        db.getVariantPerformance(orgId),
      ]);
      res.json({ insights, variantStats });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load learning rules.' });
    }
  });

  app.post('/api/learning/run', requireAuth, aiEndpointLimiter, async (req: AuthedRequest, res) => {
    try {
      const orgId = req.user!.organization_id;
      const result = await runAutoLearnCycle(orgId, { userId: req.user!.id });
      const variantStats = await db.getVariantPerformance(orgId);
      const log = await db.logActivity({
        organization_id: orgId,
        actor_id: req.user!.id,
        entity_type: 'learning',
        entity_id: 'auto_learn',
        action: 'auto_learn_cycle',
        summary: `Auto-Learning cycle extracted ${result.createdCount} new optimization rule(s)`,
        level: 'info',
      });
      broadcastToOrg(orgId, 'activity:logged', log);
      res.json({ ...result, variantStats });
    } catch (err) {
      res.status(getErrorStatus(err, 500)).json({ error: err instanceof Error ? err.message : 'Auto-learning cycle failed.' });
    }
  });

  app.patch('/api/learning/:id', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const orgId = req.user!.organization_id;
      const updated = await db.updateLearningInsight(orgId, String(req.params.id), req.body);
      if (!updated) {
        res.status(404).json({ error: 'Learning insight not found.' });
        return;
      }
      broadcastToOrg(orgId, 'learning:updated', { id: updated.id });
      res.json({ insight: updated });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update learning rule.' });
    }
  });

  app.delete('/api/learning/:id', requireAuth, async (req: AuthedRequest, res) => {
    const ok = await db.deleteLearningInsight(req.user!.organization_id, String(req.params.id));
    res.json({ ok });
  });

  // ===== Leads & Research =====
  app.get('/api/leads', requireAuth, async (req: AuthedRequest, res) => {
    const leads = await db.listLeads(req.user!.organization_id);
    res.json({ leads });
  });

  app.post('/api/leads', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const orgId = req.user!.organization_id;
      const body = req.body as Record<string, string>;
      if (!body.email || !body.email.includes('@')) {
        res.status(400).json({ error: 'A valid lead email address is required.' });
        return;
      }
      const { lead, duplicate } = await db.createLead(orgId, { ...body, email: body.email });
      if (duplicate) {
        res.status(409).json({ error: `Duplicate lead detected for ${lead.email}.`, lead });
        return;
      }
      if (lead.website) {
        await db.enqueueJob(orgId, 'research_lead', { leadId: lead.id });
        triggerAsyncWorkerTick();
      }
      const log = await db.logActivity({
        organization_id: orgId,
        actor_id: req.user!.id,
        entity_type: 'lead',
        entity_id: lead.id,
        action: 'lead_created',
        summary: `Added lead ${lead.company_name || lead.email}`,
        level: 'info',
      });
      broadcastToOrg(orgId, 'lead:created', lead);
      broadcastToOrg(orgId, 'activity:logged', log);
      res.status(201).json({ lead });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create lead.' });
    }
  });

  app.post('/api/leads/import', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const orgId = req.user!.organization_id;
      const { rows, campaignId } = req.body as {
        rows?: Array<Record<string, string>>;
        campaignId?: string;
      };
      if (!Array.isArray(rows) || rows.length === 0) {
        res.status(400).json({ error: 'No lead rows provided for import.' });
        return;
      }

      let createdCount = 0;
      let duplicateCount = 0;
      let invalidCount = 0;
      const importedLeads = [];

      for (const raw of rows) {
        const email = (raw.email || '').trim().toLowerCase();
        if (!email || !email.includes('@')) {
          invalidCount++;
          continue;
        }
        const { lead, duplicate } = await db.createLead(orgId, { ...raw, email });
        if (duplicate) {
          duplicateCount++;
        } else {
          createdCount++;
          importedLeads.push(lead);
          if (lead.website) {
            await db.enqueueJob(orgId, 'research_lead', { leadId: lead.id });
          }
        }
        if (campaignId) {
          await db.addLeadToCampaign(orgId, campaignId, lead.id);
        }
      }

      if (createdCount > 0) {
        triggerAsyncWorkerTick();
      }

      const log = await db.logActivity({
        organization_id: orgId,
        actor_id: req.user!.id,
        entity_type: 'lead',
        entity_id: campaignId || 'bulk',
        action: 'leads_imported',
        summary: `Imported ${createdCount} leads (${duplicateCount} duplicates skipped, ${invalidCount} invalid)`,
        level: 'info',
      });
      broadcastToOrg(orgId, 'leads:imported', { createdCount, duplicateCount });
      broadcastToOrg(orgId, 'activity:logged', log);

      res.json({ createdCount, duplicateCount, invalidCount, leads: importedLeads });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Bulk lead import failed.' });
    }
  });

  app.patch('/api/leads/:id', requireAuth, async (req: AuthedRequest, res) => {
    const updated = await db.updateLead(req.user!.organization_id, String(req.params.id), req.body);
    if (!updated) {
      res.status(404).json({ error: 'Lead not found.' });
      return;
    }
    broadcastToOrg(req.user!.organization_id, 'lead:updated', updated);
    res.json({ lead: updated });
  });

  app.delete('/api/leads/:id', requireAuth, async (req: AuthedRequest, res) => {
    const ok = await db.deleteLead(req.user!.organization_id, String(req.params.id));
    if (!ok) {
      res.status(404).json({ error: 'Lead not found.' });
      return;
    }
    broadcastToOrg(req.user!.organization_id, 'lead:deleted', { leadId: req.params.id });
    res.json({ ok: true });
  });

  app.get('/api/leads/:id/research', requireAuth, async (req: AuthedRequest, res) => {
    const orgId = req.user!.organization_id;
    const lead = await db.getLead(orgId, String(req.params.id));
    if (!lead) {
      res.status(404).json({ error: 'Lead not found.' });
      return;
    }
    const research = await db.getLeadResearch(orgId, lead.id);
    res.json({ lead, research });
  });

  app.post('/api/leads/:id/research', requireAuth, aiEndpointLimiter, async (req: AuthedRequest, res) => {
    try {
      const force = Boolean((req.body as { force?: boolean } | undefined)?.force);
      const research = await researchLeadWebsite(req.user!.organization_id, String(req.params.id), {
        force,
        userId: req.user!.id,
      });
      res.json({ research });
    } catch (err) {
      res.status(getErrorStatus(err, 400)).json({ error: err instanceof Error ? err.message : 'Lead research failed.' });
    }
  });

  // ===== Campaigns, Sequences & 3-Variation AI Copywriting =====
  app.get('/api/campaigns', requireAuth, async (req: AuthedRequest, res) => {
    const orgId = req.user!.organization_id;
    const [campaigns, events, conversations] = await Promise.all([
      db.listCampaigns(orgId),
      db.listEmailEvents(orgId, 2000),
      db.listConversations(orgId),
    ]);
    const enriched = await Promise.all(
      campaigns.map(async (c) => {
        const leads = await db.listCampaignLeads(orgId, c.id);
        const sent = events.filter((e) => e.campaign_id === c.id && e.event_type === 'sent').length;
        const replies = conversations.filter((cv) => cv.campaign_id === c.id).length;
        const positive = conversations.filter(
          (cv) => cv.campaign_id === c.id && ['Interested', 'Positive', 'Meeting request'].includes(cv.classification)
        ).length;
        return {
          ...c,
          leads_count: leads.length,
          sent_count: sent,
          replies_count: replies,
          positive_count: positive,
        };
      })
    );
    res.json({ campaigns: enriched });
  });

  app.post('/api/campaigns', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const orgId = req.user!.organization_id;
      const { name, sequences, ...rest } = req.body as {
        name?: string;
        sequences?: Array<{ step_number: number; delay_days: number; subject_guidance: string; angle_guidance: string }>;
      };
      if (!name?.trim()) {
        res.status(400).json({ error: 'Campaign name is required.' });
        return;
      }
      const campaign = await db.createCampaign(orgId, { name: name.trim(), ...rest }, sequences);
      const log = await db.logActivity({
        organization_id: orgId,
        actor_id: req.user!.id,
        entity_type: 'campaign',
        entity_id: campaign.id,
        action: 'campaign_created',
        summary: `Created campaign "${campaign.name}"`,
        level: 'info',
      });
      broadcastToOrg(orgId, 'campaign:updated', campaign);
      broadcastToOrg(orgId, 'activity:logged', log);
      res.status(201).json({ campaign });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create campaign.' });
    }
  });

  app.get('/api/campaigns/:id', requireAuth, async (req: AuthedRequest, res) => {
    const orgId = req.user!.organization_id;
    const campaign = await db.getCampaign(orgId, String(req.params.id));
    if (!campaign) {
      res.status(404).json({ error: 'Campaign not found.' });
      return;
    }
    const [sequences, campaignLeads, allLeads, scheduledEmails] = await Promise.all([
      db.listCampaignSequences(orgId, campaign.id),
      db.listCampaignLeads(orgId, campaign.id),
      db.listLeads(orgId),
      db.listScheduledEmails(orgId, campaign.id),
    ]);

    const leadMap = new Map(allLeads.map((l) => [l.id, l]));
    const enrichedLeads = await Promise.all(
      campaignLeads.map(async (cl) => ({
        ...cl,
        lead: leadMap.get(cl.lead_id) || null,
        variations: await db.listEmailVariations(orgId, cl.id),
      }))
    );

    res.json({ campaign, sequences, campaignLeads: enrichedLeads, scheduledEmails });
  });

  app.patch('/api/campaigns/:id', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const orgId = req.user!.organization_id;
      const campaignId = String(req.params.id);
      const updated = await db.updateCampaign(orgId, campaignId, req.body);
      if (!updated) {
        res.status(404).json({ error: 'Campaign not found.' });
        return;
      }

      if (req.body.status === 'active') {
        await launchCampaignLeads(orgId, campaignId);
      } else if (req.body.status === 'stopped') {
        await db.cancelPendingEmailsForCampaign(orgId, campaignId);
      }

      const log = await db.logActivity({
        organization_id: orgId,
        actor_id: req.user!.id,
        entity_type: 'campaign',
        entity_id: campaignId,
        action: 'campaign_updated',
        summary: `Updated campaign "${updated.name}" (status: ${updated.status})`,
        level: 'info',
      });
      broadcastToOrg(orgId, 'campaign:updated', updated);
      broadcastToOrg(orgId, 'activity:logged', log);
      res.json({ campaign: updated });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update campaign.' });
    }
  });

  app.delete('/api/campaigns/:id', requireAuth, async (req: AuthedRequest, res) => {
    const ok = await db.deleteCampaign(req.user!.organization_id, String(req.params.id));
    if (!ok) {
      res.status(404).json({ error: 'Campaign not found.' });
      return;
    }
    broadcastToOrg(req.user!.organization_id, 'campaign:deleted', { campaignId: req.params.id });
    res.json({ ok: true });
  });

  app.put('/api/campaigns/:id/sequences', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const orgId = req.user!.organization_id;
      const steps = req.body.sequences as Array<{
        step_number: number;
        delay_days: number;
        subject_guidance: string;
        angle_guidance: string;
      }>;
      const updated = await db.upsertCampaignSequences(orgId, String(req.params.id), steps);
      res.json({ sequences: updated });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update sequence.' });
    }
  });

  app.post('/api/campaigns/:id/leads', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const orgId = req.user!.organization_id;
      const campaignId = String(req.params.id);
      const { leadIds } = req.body as { leadIds?: string[] };
      if (!Array.isArray(leadIds) || leadIds.length === 0) {
        res.status(400).json({ error: 'Select at least one lead.' });
        return;
      }
      const campaign = await db.getCampaign(orgId, campaignId);
      if (!campaign) {
        res.status(404).json({ error: 'Campaign not found.' });
        return;
      }

      let added = 0;
      for (const leadId of leadIds) {
        const lead = await db.getLead(orgId, leadId);
        if (!lead) continue;
        if (await db.isSuppressed(orgId, lead.email, campaignId)) continue;
        const result = await db.addLeadToCampaign(orgId, campaignId, leadId);
        if (result.created) {
          added++;
          if (campaign.status === 'active') {
            await db.enqueueJob(orgId, 'generate_sequence', {
              campaignId,
              campaignLeadId: result.record.id,
              stepNumber: 1,
              scheduleSend: true,
            });
          }
        }
      }

      if (campaign.status === 'active' && added > 0) {
        triggerAsyncWorkerTick();
      }
      broadcastToOrg(orgId, 'campaign:updated', { campaignId });
      res.json({ added });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to enroll leads.' });
    }
  });

  app.post('/api/campaigns/:id/leads/:campaignLeadId/generate', requireAuth, aiEndpointLimiter, async (req: AuthedRequest, res) => {
    try {
      const orgId = req.user!.organization_id;
      const campaignId = String(req.params.id);
      const campaignLeadId = String(req.params.campaignLeadId);
      const stepNumber = Number(req.body.stepNumber || 1);
      const mode = (req.body as { mode?: 'quick' | 'variations' } | undefined)?.mode === 'quick' ? 'quick' : 'variations';

      const campaign = await db.getCampaign(orgId, campaignId);
      const campLead = await db.getCampaignLead(orgId, campaignLeadId);
      if (!campaign || !campLead) {
        res.status(404).json({ error: 'Campaign or enrolled lead not found.' });
        return;
      }
      const lead = await db.getLead(orgId, campLead.lead_id);
      if (!lead) {
        res.status(404).json({ error: 'Lead not found.' });
        return;
      }

      const research = await db.getLeadResearch(orgId, lead.id);
      const sequences = await db.listCampaignSequences(orgId, campaignId);
      const step = sequences.find((s) => s.step_number === stepNumber);
      if (!step) {
        res.status(404).json({ error: 'Sequence step not found.' });
        return;
      }

      const existingVars = await db.listEmailVariations(orgId, campaignLeadId);
      const previousEmails = [];
      for (let s = 1; s < stepNumber; s++) {
        const win = existingVars.find((v) => v.step_number === s && v.is_selected);
        if (win) previousEmails.push({ step_number: s, subject: win.subject, body: win.body });
      }

      const variations =
        mode === 'quick'
          ? await generateQuickEmailDraft(
              orgId,
              { lead, research, campaign, step, previousEmails },
              { userId: req.user!.id }
            )
          : await generateAndScoreVariations(
              orgId,
              { lead, research, campaign, step, previousEmails },
              { userId: req.user!.id }
            );

      const saved = await db.saveEmailVariations(orgId, campaignLeadId, stepNumber, variations);
      res.json({ variations: saved });
    } catch (err) {
      res.status(getErrorStatus(err, 500)).json({ error: err instanceof Error ? err.message : 'Copy generation failed.' });
    }
  });

  app.post('/api/campaigns/:id/leads/:campaignLeadId/manual-draft', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const orgId = req.user!.organization_id;
      const campaignId = String(req.params.id);
      const campaignLeadId = String(req.params.campaignLeadId);
      const body = req.body as {
        stepNumber?: number;
        subject?: string;
        body?: string;
        variantCode?: VariantCode;
      };
      const stepNumber = Math.min(4, Math.max(1, Number(body.stepNumber || 1)));
      const cleanSubject = sanitizeSingleLine(body.subject, 240);
      const cleanBody = sanitizeMultiline(body.body, 8000);
      if (!cleanSubject || !cleanBody) {
        res.status(400).json({ error: 'Subject and email body are required.' });
        return;
      }

      const campaign = await db.getCampaign(orgId, campaignId);
      const campLead = await db.getCampaignLead(orgId, campaignLeadId);
      if (!campaign || !campLead) {
        res.status(404).json({ error: 'Campaign or enrolled lead not found.' });
        return;
      }

      const vCode: VariantCode =
        body.variantCode === 'B' || body.variantCode === 'C' ? body.variantCode : 'A';
      const saved = await db.saveEmailVariations(orgId, campaignLeadId, stepNumber, [
        {
          variation_index: 1,
          variant_code: vCode,
          angle_name: 'Manual Custom Draft',
          subject: cleanSubject,
          body: cleanBody,
          score: 100,
          evaluation_notes: 'Written manually without AI (0 credits consumed).',
          is_selected: true,
        },
      ]);
      res.json({ variations: saved });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save manual email draft.' });
    }
  });

  app.post('/api/variations/:variationId/select', requireAuth, async (req: AuthedRequest, res) => {
    const { subject, body } = req.body as { subject?: string; body?: string };
    const updated = await db.selectVariation(req.user!.organization_id, String(req.params.variationId), subject, body);
    if (!updated) {
      res.status(404).json({ error: 'Email variation not found.' });
      return;
    }
    res.json({ variation: updated });
  });

  // ===== Universal Email Providers, Mailboxes & OAuth 2.0 =====
  app.get('/api/mailboxes/presets', requireAuth, (_req, res) => {
    res.json({
      presets: Object.values(GUIDED_PROVIDER_PRESETS),
      oauth: {
        googleConfigured: isGoogleOAuthConfigured(),
        microsoftConfigured: isMicrosoftOAuthConfigured(),
      },
    });
  });

  app.get('/api/oauth/providers', requireAuth, (req: AuthedRequest, res) => {
    const baseUrl = getCanonicalBaseUrl(req);
    res.json({
      google: {
        configured: isGoogleOAuthConfigured(),
        callbackUrl: `${baseUrl}/api/oauth/google/callback`,
      },
      microsoft: {
        configured: isMicrosoftOAuthConfigured(),
        callbackUrl: `${baseUrl}/api/oauth/microsoft/callback`,
      },
    });
  });

  app.post('/api/oauth/google/url', requireAuth, requireAdminOrOwner, oauthEndpointLimiter, async (req: AuthedRequest, res) => {
    try {
      if (!isGoogleOAuthConfigured()) {
        res.status(400).json({
          error:
            'Google OAuth is not configured on the server yet. Add GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET in environment secrets, or connect via Gmail App Password.',
        });
        return;
      }
      const redirectUri = `${getCanonicalBaseUrl(req)}/api/oauth/google/callback`;
      const { rawToken: state, tokenHash } = generateSessionToken();
      await db.createOAuthState({
        stateHash: tokenHash,
        provider: 'google',
        organizationId: req.user!.organization_id,
        userId: req.user!.id,
        redirectUri,
        expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
      });
      res.json({ url: buildGoogleAuthUrl({ redirectUri, state }), redirectUri });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to initialize Google OAuth flow.' });
    }
  });

  app.post('/api/oauth/microsoft/url', requireAuth, requireAdminOrOwner, oauthEndpointLimiter, async (req: AuthedRequest, res) => {
    try {
      if (!isMicrosoftOAuthConfigured()) {
        res.status(400).json({
          error:
            'Microsoft OAuth is not configured on the server yet. Add MICROSOFT_OAUTH_CLIENT_ID and MICROSOFT_OAUTH_CLIENT_SECRET in environment secrets.',
        });
        return;
      }
      const redirectUri = `${getCanonicalBaseUrl(req)}/api/oauth/microsoft/callback`;
      const { rawToken: state, tokenHash } = generateSessionToken();
      await db.createOAuthState({
        stateHash: tokenHash,
        provider: 'microsoft',
        organizationId: req.user!.organization_id,
        userId: req.user!.id,
        redirectUri,
        expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
      });
      res.json({ url: buildMicrosoftAuthUrl({ redirectUri, state }), redirectUri });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to initialize Microsoft OAuth flow.' });
    }
  });

  app.get(
    ['/api/oauth/:provider/callback', '/api/oauth/:provider/callback/'],
    oauthEndpointLimiter,
    async (req: Request, res: Response) => {
      res.setHeader('Referrer-Policy', 'no-referrer');
      const providerParam = String(req.params.provider || '').toLowerCase();
      if (providerParam !== 'google' && providerParam !== 'microsoft') {
        res.status(400).send(renderOAuthPopupHtml({ ok: false, provider: 'google', error: 'Unsupported OAuth provider.' }));
        return;
      }
      const provider: 'google' | 'microsoft' = providerParam;
      const errParam = String(req.query.error_description || req.query.error || '').trim();
      if (errParam) {
        res.status(400).send(renderOAuthPopupHtml({ ok: false, provider, error: errParam }));
        return;
      }

      const code = String(req.query.code || '').trim();
      const state = String(req.query.state || '').trim();
      if (!code || !state) {
        res
          .status(400)
          .send(renderOAuthPopupHtml({ ok: false, provider, error: 'Missing OAuth authorization code or state.' }));
        return;
      }

      try {
        const consumed = await db.consumeOAuthState(hashToken(state), provider);
        if (!consumed) {
          res
            .status(400)
            .send(renderOAuthPopupHtml({ ok: false, provider, error: 'Invalid, expired, or already used OAuth state.' }));
          return;
        }

        if (provider === 'google') {
          const tokens = await exchangeGoogleAuthCode({ code, redirectUri: consumed.redirectUri });
          const profile = await fetchGoogleUserProfile(tokens.accessToken);
          const mb = await db.upsertOAuthMailbox(consumed.organizationId, {
            email: profile.email,
            displayName: profile.name,
            provider: 'google_oauth',
            encryptedAccessToken: encryptSecret(tokens.accessToken),
            encryptedRefreshToken: tokens.refreshToken ? encryptSecret(tokens.refreshToken) : '',
            tokenExpiresAt: new Date(Date.now() + tokens.expiresIn * 1000).toISOString(),
            scopes: tokens.scopes,
          });
          await db.logActivity({
            organization_id: consumed.organizationId,
            actor_id: consumed.userId,
            entity_type: 'mailbox',
            entity_id: mb.id,
            action: 'oauth_mailbox_connected',
            summary: `Connected Google OAuth mailbox ${mb.email}`,
            level: 'info',
          });
          broadcastToOrg(consumed.organizationId, 'mailbox:updated', toSafeMailbox(mb));
          res.send(renderOAuthPopupHtml({ ok: true, provider: 'google', email: mb.email }));
          return;
        }

        const tokens = await exchangeMicrosoftAuthCode({ code, redirectUri: consumed.redirectUri });
        const profile = await fetchMicrosoftUserProfile(tokens.accessToken);
        const mb = await db.upsertOAuthMailbox(consumed.organizationId, {
          email: profile.email,
          displayName: profile.name,
          provider: 'microsoft_oauth',
          encryptedAccessToken: encryptSecret(tokens.accessToken),
          encryptedRefreshToken: tokens.refreshToken ? encryptSecret(tokens.refreshToken) : '',
          tokenExpiresAt: new Date(Date.now() + tokens.expiresIn * 1000).toISOString(),
          scopes: tokens.scopes,
        });
        await db.logActivity({
          organization_id: consumed.organizationId,
          actor_id: consumed.userId,
          entity_type: 'mailbox',
          entity_id: mb.id,
          action: 'oauth_mailbox_connected',
          summary: `Connected Microsoft OAuth mailbox ${mb.email}`,
          level: 'info',
        });
        broadcastToOrg(consumed.organizationId, 'mailbox:updated', toSafeMailbox(mb));
        res.send(renderOAuthPopupHtml({ ok: true, provider: 'microsoft', email: mb.email }));
      } catch (err) {
        res
          .status(400)
          .send(
            renderOAuthPopupHtml({
              ok: false,
              provider,
              error: err instanceof Error ? err.message : 'OAuth mailbox setup failed.',
            })
          );
      }
    }
  );

  app.get('/api/mailboxes', requireAuth, async (req: AuthedRequest, res) => {
    const mailboxes = await db.listMailboxes(req.user!.organization_id);
    res.json({ mailboxes: mailboxes.map(toSafeMailbox) });
  });

  app.post('/api/mailboxes', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const orgId = req.user!.organization_id;
      const b = req.body as Record<string, unknown>;
      const email = String(b.email || '').trim().toLowerCase();
      const smtpHost = String(b.smtp_host || 'mail.spacemail.com').trim();
      const imapHost = String(b.imap_host || 'mail.spacemail.com').trim();
      const smtpPort = Number(b.smtp_port || 465);
      const imapPort = Number(b.imap_port || 993);
      const smtpUser = String(b.smtp_user || email).trim();
      const smtpPass = normalizeMailboxPassword(smtpHost, String(b.smtp_pass || ''));
      const imapUser = String(b.imap_user || email).trim();
      const imapPass = normalizeMailboxPassword(imapHost, String(b.imap_pass || smtpPass));
      const dailyLimit = Math.max(1, Math.min(500, Number(b.daily_limit || 30)));
      const smtpEncryption = (['ssl', 'starttls', 'none'].includes(String(b.smtp_encryption || ''))
        ? String(b.smtp_encryption)
        : smtpPort === 465
        ? 'ssl'
        : smtpPort === 587
        ? 'starttls'
        : 'none') as EncryptionType;
      const imapEncryption = (['ssl', 'starttls', 'none'].includes(String(b.imap_encryption || ''))
        ? String(b.imap_encryption)
        : imapPort === 993
        ? 'ssl'
        : 'starttls') as EncryptionType;
      const requestedProvider = String(b.provider || '') as MailboxProviderType;
      const provider =
        requestedProvider && GUIDED_PROVIDER_PRESETS[requestedProvider]
          ? requestedProvider
          : inferMailboxProvider({ provider: '' as MailboxProviderType, connection_type: 'smtp_imap', smtp_host: smtpHost });

      if (!isValidEmailFormat(email) || !smtpPass) {
        res.status(400).json({ error: 'Valid email address and SMTP / App password are required.' });
        return;
      }

      const mb = await db.createMailbox(orgId, {
        email,
        display_name: sanitizeSingleLine(b.display_name || '', 120),
        provider,
        connection_type: 'smtp_imap' as MailboxConnectionType,
        connection_status: 'connected',
        smtp_host: smtpHost,
        smtp_port: smtpPort,
        smtp_encryption: smtpEncryption,
        smtp_user: smtpUser,
        smtp_pass_enc: encryptSecret(smtpPass),
        imap_host: imapHost,
        imap_port: imapPort,
        imap_encryption: imapEncryption,
        imap_user: imapUser,
        imap_pass_enc: encryptSecret(imapPass),
        encrypted_access_token: '',
        encrypted_refresh_token: '',
        token_expires_at: null,
        oauth_scopes: [],
        daily_limit: dailyLimit,
        is_enabled: b.is_enabled !== false,
        health_status: 'unverified',
        last_checked_at: null,
        last_error: '',
      });

      const log = await db.logActivity({
        organization_id: orgId,
        actor_id: req.user!.id,
        entity_type: 'mailbox',
        entity_id: mb.id,
        action: 'mailbox_added',
        summary: `Connected ${mb.provider} mailbox ${mb.email} (${mb.smtp_host}:${mb.smtp_port})`,
        level: 'info',
      });
      broadcastToOrg(orgId, 'mailbox:updated', toSafeMailbox(mb));
      broadcastToOrg(orgId, 'activity:logged', log);
      res.status(201).json({ mailbox: toSafeMailbox(mb) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create mailbox.' });
    }
  });

  app.patch('/api/mailboxes/:id', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const orgId = req.user!.organization_id;
      const existing = await db.getMailbox(orgId, String(req.params.id));
      if (!existing) {
        res.status(404).json({ error: 'Mailbox not found.' });
        return;
      }
      const b = req.body as Record<string, unknown>;
      const patch: Record<string, unknown> = {};
      const effectiveSmtpHost = b.smtp_host !== undefined ? String(b.smtp_host).trim() : existing.smtp_host;
      const effectiveImapHost = b.imap_host !== undefined ? String(b.imap_host).trim() : existing.imap_host;
      if (b.email !== undefined) patch.email = String(b.email).trim().toLowerCase();
      if (b.display_name !== undefined) patch.display_name = sanitizeSingleLine(b.display_name, 120);
      if (typeof b.provider === 'string' && GUIDED_PROVIDER_PRESETS[b.provider as MailboxProviderType]) {
        patch.provider = b.provider;
      }
      if (typeof b.smtp_encryption === 'string' && ['ssl', 'starttls', 'none'].includes(b.smtp_encryption)) {
        patch.smtp_encryption = b.smtp_encryption;
      }
      if (typeof b.imap_encryption === 'string' && ['ssl', 'starttls', 'none'].includes(b.imap_encryption)) {
        patch.imap_encryption = b.imap_encryption;
      }
      if (b.smtp_host !== undefined) patch.smtp_host = effectiveSmtpHost;
      if (b.smtp_port !== undefined) patch.smtp_port = Number(b.smtp_port);
      if (b.smtp_user !== undefined) patch.smtp_user = String(b.smtp_user);
      if (typeof b.smtp_pass === 'string' && b.smtp_pass.trim().length > 0) {
        patch.smtp_pass_enc = encryptSecret(normalizeMailboxPassword(effectiveSmtpHost, b.smtp_pass));
      }
      if (b.imap_host !== undefined) patch.imap_host = effectiveImapHost;
      if (b.imap_port !== undefined) patch.imap_port = Number(b.imap_port);
      if (b.imap_user !== undefined) patch.imap_user = String(b.imap_user);
      if (typeof b.imap_pass === 'string' && b.imap_pass.trim().length > 0) {
        patch.imap_pass_enc = encryptSecret(normalizeMailboxPassword(effectiveImapHost, b.imap_pass));
      }
      if (b.daily_limit !== undefined) patch.daily_limit = Math.max(1, Math.min(500, Number(b.daily_limit)));
      if (b.is_enabled !== undefined) patch.is_enabled = Boolean(b.is_enabled);

      const updated = await db.updateMailbox(orgId, String(req.params.id), patch);
      if (!updated) {
        res.status(404).json({ error: 'Mailbox not found.' });
        return;
      }
      broadcastToOrg(orgId, 'mailbox:updated', toSafeMailbox(updated));
      res.json({ mailbox: toSafeMailbox(updated) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update mailbox.' });
    }
  });

  app.delete('/api/mailboxes/:id', requireAuth, async (req: AuthedRequest, res) => {
    const ok = await db.deleteMailbox(req.user!.organization_id, String(req.params.id));
    if (!ok) {
      res.status(404).json({ error: 'Mailbox not found.' });
      return;
    }
    broadcastToOrg(req.user!.organization_id, 'mailbox:deleted', { mailboxId: req.params.id });
    res.json({ ok: true });
  });

  app.post('/api/mailboxes/:id/disconnect', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const orgId = req.user!.organization_id;
      const mb = await db.getMailbox(orgId, String(req.params.id));
      if (!mb) {
        res.status(404).json({ error: 'Mailbox not found.' });
        return;
      }
      const provider = getEmailProvider(mb);
      await provider.disconnect();
      const updated = await db.getMailbox(orgId, mb.id);
      await db.logActivity({
        organization_id: orgId,
        actor_id: req.user!.id,
        entity_type: 'mailbox',
        entity_id: mb.id,
        action: 'mailbox_disconnected',
        summary: `Disconnected mailbox ${mb.email} (${mb.provider})`,
        level: 'info',
      });
      if (updated) broadcastToOrg(orgId, 'mailbox:updated', toSafeMailbox(updated));
      res.json({ ok: true, mailbox: updated ? toSafeMailbox(updated) : null });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to disconnect mailbox.' });
    }
  });

  app.post('/api/mailboxes/:id/test', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const orgId = req.user!.organization_id;
      const mb = await db.getMailbox(orgId, String(req.params.id));
      if (!mb) {
        res.status(404).json({ error: 'Mailbox not found.' });
        return;
      }

      const rawMode = String((req.body as { mode?: string }).mode || 'both');
      const mode: 'both' | 'smtp' | 'imap' = rawMode === 'smtp' || rawMode === 'imap' ? rawMode : 'both';
      const provider = getEmailProvider(mb);
      const testRes = await provider.testConnection(mode);

      const errSummary = [
        !testRes.smtp.ok ? `Send/SMTP: ${testRes.smtp.message}` : '',
        !testRes.imap.ok ? `Read/IMAP: ${testRes.imap.message}` : '',
      ]
        .filter(Boolean)
        .join(' | ');

      const updated = await db.updateMailbox(orgId, mb.id, {
        health_status: testRes.healthy ? 'healthy' : 'error',
        connection_status: testRes.healthy
          ? 'connected'
          : /expired|refresh/i.test(errSummary)
          ? 'token_expired'
          : 'error',
        last_checked_at: new Date().toISOString(),
        last_error: errSummary,
      });

      if (!testRes.healthy) {
        await sendDiscordNotification(orgId, {
          type: 'mailbox_error',
          title: `Mailbox Health Check Failed: ${mb.email}`,
          message: errSummary,
        }).catch(() => {});
      }

      broadcastToOrg(orgId, 'mailbox:updated', updated ? toSafeMailbox(updated) : {});
      res.json({
        healthy: testRes.healthy,
        smtp: testRes.smtp,
        imap: testRes.imap,
        mailbox: updated ? toSafeMailbox(updated) : null,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Mailbox connection test failed.' });
    }
  });

  app.post('/api/mailboxes/:id/sync', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const orgId = req.user!.organization_id;
      const mb = await db.getMailbox(orgId, String(req.params.id));
      if (!mb) {
        res.status(404).json({ error: 'Mailbox not found.' });
        return;
      }
      const result = await pollMailboxImap(orgId, mb);
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Mailbox sync failed.' });
    }
  });

  app.post('/api/mailboxes/:id/send-test', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const orgId = req.user!.organization_id;
      const mb = await db.getMailbox(orgId, String(req.params.id));
      if (!mb) {
        res.status(404).json({ error: 'Mailbox not found.' });
        return;
      }
      const { toEmail, subject, bodyText } = req.body as {
        toEmail?: string;
        subject?: string;
        bodyText?: string;
      };
      const recipient = (toEmail || '').trim().toLowerCase();
      if (!isValidEmailFormat(recipient)) {
        res.status(400).json({ error: 'Provide a valid recipient email address for the test send.' });
        return;
      }

      const sendRes = await sendMailViaProvider({
        mailbox: mb,
        toEmail: recipient,
        subject: sanitizeSingleLine(subject, 200) || `GLIDE Delivery Test from ${mb.email}`,
        bodyText:
          sanitizeMultiline(bodyText, 4000) ||
          `Hello,\n\nThis is a live delivery test sent from ${mb.email} via GLIDE (${mb.provider}).\n\nIf you received this message cleanly, your sender mailbox is ready for outreach.`,
      });

      const todayPrefix = new Date().toISOString().slice(0, 10);
      const updated = await db.updateMailbox(orgId, mb.id, {
        health_status: 'healthy',
        connection_status: 'connected',
        last_checked_at: new Date().toISOString(),
        last_error: '',
        sent_today: (mb.last_reset_date === todayPrefix ? mb.sent_today : 0) + 1,
        total_sent: mb.total_sent + 1,
        last_reset_date: todayPrefix,
      });
      const log = await db.logActivity({
        organization_id: orgId,
        actor_id: req.user!.id,
        entity_type: 'mailbox',
        entity_id: mb.id,
        action: 'mailbox_test_email_sent',
        summary: `Sent test email from ${mb.email} to ${recipient}`,
        level: 'info',
      });
      broadcastToOrg(orgId, 'mailbox:updated', updated ? toSafeMailbox(updated) : toSafeMailbox(mb));
      broadcastToOrg(orgId, 'activity:logged', log);
      res.json({ ok: true, messageId: sendRes.messageId, message: `Test email sent to ${recipient}.` });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Test email failed.' });
    }
  });

  // ===== Unified Inbox =====
  app.get('/api/inbox/conversations', requireAuth, async (req: AuthedRequest, res) => {
    const orgId = req.user!.organization_id;
    const [conversations, campaigns, leads] = await Promise.all([
      db.listConversations(orgId),
      db.listCampaigns(orgId),
      db.listLeads(orgId),
    ]);
    const campMap = new Map(campaigns.map((c) => [c.id, c.name]));
    const leadMap = new Map(leads.map((l) => [l.id, l]));
    res.json({
      conversations: conversations.map((c) => ({
        ...c,
        campaign_name: c.campaign_id ? campMap.get(c.campaign_id) || 'Campaign' : 'Direct',
        lead: c.lead_id ? leadMap.get(c.lead_id) || null : null,
      })),
    });
  });

  app.get('/api/inbox/conversations/:id', requireAuth, async (req: AuthedRequest, res) => {
    const orgId = req.user!.organization_id;
    const conv = await db.getConversation(orgId, String(req.params.id));
    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    const messages = await db.listMessages(orgId, conv.id);
    const lead = conv.lead_id ? await db.getLead(orgId, conv.lead_id) : null;
    const research = lead ? await db.getLeadResearch(orgId, lead.id) : null;
    res.json({ conversation: conv, messages, lead, research });
  });

  app.patch('/api/inbox/conversations/:id', requireAuth, async (req: AuthedRequest, res) => {
    const updated = await db.updateConversation(req.user!.organization_id, String(req.params.id), req.body);
    if (!updated) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    broadcastToOrg(req.user!.organization_id, 'inbox:updated', updated);
    res.json({ conversation: updated });
  });

  app.post('/api/inbox/conversations/:id/reply', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const orgId = req.user!.organization_id;
      const conv = await db.getConversation(orgId, String(req.params.id));
      if (!conv) {
        res.status(404).json({ error: 'Conversation not found.' });
        return;
      }
      const { bodyText, subject, mailboxId } = req.body as {
        bodyText?: string;
        subject?: string;
        mailboxId?: string;
      };
      if (!bodyText?.trim()) {
        res.status(400).json({ error: 'Reply body cannot be empty.' });
        return;
      }

      const mailboxes = await db.listMailboxes(orgId);
      const mailbox = mailboxes.find((m) => m.id === (mailboxId || conv.mailbox_id)) || mailboxes.find((m) => m.is_enabled);
      if (!mailbox) {
        res.status(400).json({ error: 'No enabled SpaceMail mailbox available to send reply.' });
        return;
      }

      const existingMsgs = await db.listMessages(orgId, conv.id);
      const lastInbound = [...existingMsgs].reverse().find((m) => m.direction === 'inbound') || existingMsgs[existingMsgs.length - 1];
      const replySubject = subject?.trim() || (conv.subject.startsWith('Re:') ? conv.subject : `Re: ${conv.subject}`);

      const sendRes = await sendMailViaProvider({
        mailbox,
        toEmail: conv.prospect_email,
        subject: replySubject,
        bodyText: bodyText.trim(),
        inReplyTo: lastInbound?.message_id,
      });

      const now = new Date().toISOString();
      const added = await db.addMessage({
        organization_id: orgId,
        conversation_id: conv.id,
        direction: 'outbound',
        from_email: mailbox.email,
        to_email: conv.prospect_email,
        subject: replySubject,
        body_text: bodyText.trim(),
        body_html: '',
        message_id: sendRes.messageId,
        in_reply_to: lastInbound?.message_id || '',
        received_at: now,
      });
      await db.updateConversation(orgId, conv.id, { last_message_at: now, is_read: true });
      broadcastToOrg(orgId, 'inbox:message', { conversationId: conv.id, message: added.message });
      res.json({ message: added.message });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to send manual reply.' });
    }
  });

  app.post('/api/inbox/sync', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const orgId = req.user!.organization_id;
      const mailboxes = await db.listMailboxes(orgId);
      let ingested = 0;
      const errors: string[] = [];
      for (const mb of mailboxes) {
        if (!mb.is_enabled) continue;
        try {
          const r = await pollMailboxImap(orgId, mb);
          ingested += r.ingested;
        } catch (err) {
          errors.push(`${mb.email}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      res.json({ ok: errors.length === 0, ingested, errors });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Inbox sync failed.' });
    }
  });

  // ===== Knowledge Base & Semantic Embeddings =====
  app.get('/api/knowledge', requireAuth, async (req: AuthedRequest, res) => {
    const orgId = req.user!.organization_id;
    let entries = await db.listKnowledge(orgId);
    if ((await hasAvailableGeminiKey(orgId)) && entries.some((e) => e.status === 'pending')) {
      for (const e of entries) {
        if (e.status === 'pending') {
          try {
            await indexKnowledgeEntry(orgId, e.id);
          } catch {
            // Keep pending if embedding API temporarily unavailable
          }
        }
      }
      entries = await db.listKnowledge(orgId);
    }
    res.json({ entries });
  });

  app.post('/api/knowledge', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const orgId = req.user!.organization_id;
      const { title, category, content } = req.body as { title?: string; category?: string; content?: string };
      if (!title?.trim() || !content?.trim()) {
        res.status(400).json({ error: 'Title and content are required.' });
        return;
      }
      const entry = await db.createKnowledgeEntry({
        organization_id: orgId,
        title: title.trim(),
        category: category?.trim() || 'services',
        content: content.trim(),
        status: 'pending',
        chunk_count: 0,
      });
      try {
        await indexKnowledgeEntry(orgId, entry.id, { userId: req.user!.id });
      } catch {
        // Entry saved even if Gemini embedding fails
      }
      const all = await db.listKnowledge(orgId);
      res.status(201).json({ entry: all.find((e) => e.id === entry.id) || entry });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create knowledge entry.' });
    }
  });

  app.patch('/api/knowledge/:id', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const orgId = req.user!.organization_id;
      const updated = await db.updateKnowledgeEntry(orgId, String(req.params.id), req.body);
      if (!updated) {
        res.status(404).json({ error: 'Knowledge entry not found.' });
        return;
      }
      try {
        await indexKnowledgeEntry(orgId, updated.id, { userId: req.user!.id });
      } catch {
        // ignore embedding error
      }
      const all = await db.listKnowledge(orgId);
      res.json({ entry: all.find((e) => e.id === updated.id) || updated });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update knowledge entry.' });
    }
  });

  app.delete('/api/knowledge/:id', requireAuth, async (req: AuthedRequest, res) => {
    const ok = await db.deleteKnowledgeEntry(req.user!.organization_id, String(req.params.id));
    res.json({ ok });
  });

  app.post('/api/knowledge/:id/reindex', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const chunks = await indexKnowledgeEntry(req.user!.organization_id, String(req.params.id), { userId: req.user!.id });
      res.json({ ok: true, chunks });
    } catch (err) {
      res.status(getErrorStatus(err, 500)).json({ error: err instanceof Error ? err.message : 'Reindexing failed.' });
    }
  });

  app.post('/api/knowledge/search', requireAuth, aiEndpointLimiter, async (req: AuthedRequest, res) => {
    try {
      const { query } = req.body as { query?: string };
      if (!query?.trim()) {
        res.status(400).json({ error: 'Search query is required.' });
        return;
      }
      const results = await retrieveRelevantKnowledge(req.user!.organization_id, query.trim(), 5, {
        userId: req.user!.id,
      });
      res.json({ results });
    } catch (err) {
      res.status(getErrorStatus(err, 500)).json({ error: err instanceof Error ? err.message : 'Semantic search failed.' });
    }
  });

  // ===== AI Agent Studio =====
  app.get('/api/agents', requireAuth, async (req: AuthedRequest, res) => {
    const agents = await db.listAgentsWithConfigs(req.user!.organization_id);
    res.json({ agents });
  });

  app.put('/api/agents/:id', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const orgId = req.user!.organization_id;
      const body = req.body as Record<string, unknown>;
      if (typeof body.model === 'string' && !ALLOWED_MODELS.has(body.model)) {
        res.status(400).json({ error: `Model '${body.model}' is not an allowed active Gemini model.` });
        return;
      }
      if (
        typeof body.fallback_model === 'string' &&
        body.fallback_model !== '' &&
        body.fallback_model !== 'none' &&
        !ALLOWED_MODELS.has(body.fallback_model)
      ) {
        res.status(400).json({ error: `Fallback model '${body.fallback_model}' is not an allowed active Gemini model.` });
        return;
      }
      await db.updateAgentConfig(orgId, String(req.params.id), {
        is_enabled: body.is_enabled !== undefined ? Boolean(body.is_enabled) : undefined,
        model: typeof body.model === 'string' ? body.model : undefined,
        fallback_model:
          typeof body.fallback_model === 'string'
            ? body.fallback_model === 'none'
              ? ''
              : body.fallback_model
            : undefined,
        key_pool_mode:
          body.key_pool_mode === 'specific_keys' || body.key_pool_mode === 'all_eligible'
            ? body.key_pool_mode
            : undefined,
        assigned_key_ids: Array.isArray(body.assigned_key_ids) ? body.assigned_key_ids.map(String) : undefined,
        max_retries: body.max_retries !== undefined ? Number(body.max_retries) : undefined,
        retry_backoff_ms: body.retry_backoff_ms !== undefined ? Number(body.retry_backoff_ms) : undefined,
        system_instructions: typeof body.system_instructions === 'string' ? body.system_instructions : undefined,
        temperature: body.temperature !== undefined ? Number(body.temperature) : undefined,
        thinking_level:
          body.thinking_level === 'LOW' || body.thinking_level === 'MEDIUM' || body.thinking_level === 'HIGH'
            ? body.thinking_level
            : undefined,
        change_note: typeof body.change_note === 'string' ? body.change_note : undefined,
        updated_by: req.user!.email,
      });
      const agents = await db.listAgentsWithConfigs(orgId);
      const log = await db.logActivity({
        organization_id: orgId,
        actor_id: req.user!.id,
        entity_type: 'ai_agent',
        entity_id: String(req.params.id),
        action: 'prompt_updated',
        summary: `Updated AI agent configuration (${String(body.change_note || 'Prompt Studio')})`,
        level: 'info',
      });
      broadcastToOrg(orgId, 'activity:logged', log);
      res.json({ agents });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update agent.' });
    }
  });

  app.post('/api/agents/:id/test', requireAuth, aiEndpointLimiter, async (req: AuthedRequest, res) => {
    try {
      const {
        model,
        fallback_model,
        key_pool_mode,
        assigned_key_ids,
        max_retries,
        retry_backoff_ms,
        system_instructions,
        thinking_level,
        testInput,
      } = req.body as {
        model: string;
        fallback_model?: string;
        key_pool_mode?: 'all_eligible' | 'specific_keys';
        assigned_key_ids?: string[];
        max_retries?: number;
        retry_backoff_ms?: number;
        system_instructions: string;
        thinking_level: string;
        testInput: string;
      };
      if (!testInput?.trim()) {
        res.status(400).json({ error: 'Test input prompt is required.' });
        return;
      }
      const output = await testAgentPrompt({
        organizationId: req.user!.organization_id,
        userId: req.user!.id,
        agentId: String(req.params.id),
        model,
        fallbackModel: fallback_model,
        keyPoolMode: key_pool_mode,
        assignedKeyIds: assigned_key_ids,
        maxRetries: max_retries,
        retryBackoffMs: retry_backoff_ms,
        systemInstructions: system_instructions,
        thinkingLevel: thinking_level,
        testInput: testInput.trim(),
      });
      res.json({ output });
    } catch (err) {
      res.status(getErrorStatus(err, 500)).json({ error: err instanceof Error ? err.message : 'Agent test execution failed.' });
    }
  });

  app.post('/api/agents/:id/verify-model', requireAuth, aiEndpointLimiter, async (req: AuthedRequest, res) => {
    try {
      const { model, fallback_model } = req.body as { model?: string; fallback_model?: string };
      const agents = await db.listAgentsWithConfigs(req.user!.organization_id);
      const target = agents.find((a) => a.id === String(req.params.id));
      if (!target) {
        res.status(404).json({ error: 'Agent not found.' });
        return;
      }
      const result = await verifyAgentModels(
        req.user!.organization_id,
        target.id,
        model || target.config.model,
        fallback_model !== undefined ? fallback_model : target.config.fallback_model
      );
      const updatedAgents = await db.listAgentsWithConfigs(req.user!.organization_id);
      res.json({ ...result, agents: updatedAgents });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Model verification failed.' });
    }
  });

  // ===== Suppression & Compliance =====
  app.get('/api/suppression', requireAuth, async (req: AuthedRequest, res) => {
    const records = await db.listSuppressionRecords(req.user!.organization_id);
    res.json({ records });
  });

  app.post('/api/suppression', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const orgId = req.user!.organization_id;
      const { email, scope, campaign_id, reason, notes } = req.body as {
        email?: string;
        scope?: 'global' | 'campaign';
        campaign_id?: string | null;
        reason?: 'unsubscribe' | 'bounce' | 'do_not_contact' | 'manual';
        notes?: string;
      };
      if (!email || !email.includes('@')) {
        res.status(400).json({ error: 'Valid email address is required.' });
        return;
      }
      const rec = await db.addSuppressionRecord(orgId, {
        email: email.trim().toLowerCase(),
        scope: scope || 'global',
        campaign_id: scope === 'campaign' ? campaign_id || null : null,
        reason: reason || 'do_not_contact',
        source: req.user!.email,
        notes: notes || '',
      });

      const lead = await db.findLeadByEmail(orgId, email);
      if (lead) {
        await db.updateLead(orgId, lead.id, { outreach_status: 'suppressed' });
        await db.markLeadCampaignsStatusByLead(orgId, lead.id, 'suppressed');
        await db.cancelPendingEmailsForLead(orgId, lead.id, scope === 'campaign' ? campaign_id || undefined : undefined);
      }

      res.status(201).json({ record: rec });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to add suppression record.' });
    }
  });

  app.delete('/api/suppression/:id', requireAuth, async (req: AuthedRequest, res) => {
    const ok = await db.deleteSuppressionRecord(req.user!.organization_id, String(req.params.id));
    res.json({ ok });
  });

  // ===== Multi-Gemini API Key Management & Usage Telemetry =====
  app.get('/api/gemini-keys', requireAuth, async (req: AuthedRequest, res) => {
    const orgId = req.user!.organization_id;
    const [keys, rateLimits] = await Promise.all([db.listGeminiKeys(orgId), db.listRateLimits(orgId)]);
    const envRaw = process.env.GEMINI_API_KEY?.trim() || '';
    res.json({
      keys: keys.map((k) => toSafeGeminiKey(k, rateLimits)),
      envKeyConfigured: Boolean(envRaw),
      envKeyId: ENV_GEMINI_KEY_ID,
      envKeyHint: envRaw ? `••••${envRaw.slice(-4)}` : null,
      projectMetadataNote:
        'Standard Gemini Developer API keys do not disclose Google Cloud Project IDs or remaining RPM/RPD quota headers via SDK responses. Assign the same Google Cloud Project ID to keys created in the same project so GLIDE AI shares their cooldown pool accurately.',
    });
  });

  app.post('/api/gemini-keys', requireAuth, requireAdminOrOwner, async (req: AuthedRequest, res) => {
    try {
      const orgId = req.user!.organization_id;
      const { name, apiKey, google_cloud_project, is_enabled, autoTest } = req.body as {
        name?: string;
        apiKey?: string;
        google_cloud_project?: string;
        is_enabled?: boolean;
        autoTest?: boolean;
      };
      const cleanName = (name || '').trim();
      const cleanKey = (apiKey || '').trim();
      if (!cleanName || cleanKey.length < 16) {
        res.status(400).json({ error: 'Provide a custom key name and a valid Gemini API key.' });
        return;
      }

      const created = await db.createGeminiKey(orgId, {
        name: cleanName,
        key_enc: encryptSecret(cleanKey),
        key_fingerprint: hashToken(cleanKey),
        key_hint: `••••${cleanKey.slice(-4)}`,
        google_cloud_project: (google_cloud_project || '').trim(),
        is_enabled: is_enabled !== false,
      });

      const log = await db.logActivity({
        organization_id: orgId,
        actor_id: req.user!.id,
        entity_type: 'gemini_key',
        entity_id: created.id,
        action: 'gemini_key_added',
        summary: `Added Gemini API key "${created.name}" (${created.key_hint})`,
        level: 'info',
      });
      broadcastToOrg(orgId, 'activity:logged', log);

      if (autoTest !== false && created.is_enabled) {
        const testResult = await testGeminiApiKey(orgId, created.id);
        res.status(201).json({ key: testResult.key, testResult });
        return;
      }

      const rateLimits = await db.listRateLimits(orgId);
      res.status(201).json({ key: toSafeGeminiKey(created, rateLimits) });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to add Gemini API key.';
      const status = /already registered/i.test(msg) ? 409 : 400;
      res.status(status).json({ error: msg });
    }
  });

  app.patch('/api/gemini-keys/:id', requireAuth, requireAdminOrOwner, async (req: AuthedRequest, res) => {
    try {
      const orgId = req.user!.organization_id;
      const id = String(req.params.id);
      const existing = await db.getGeminiKey(orgId, id);
      if (!existing) {
        res.status(404).json({ error: 'Gemini API key not found.' });
        return;
      }
      const b = req.body as {
        name?: string;
        apiKey?: string;
        google_cloud_project?: string;
        is_enabled?: boolean;
      };
      const patch: Parameters<typeof db.updateGeminiKey>[2] = {};
      if (typeof b.name === 'string' && b.name.trim()) patch.name = b.name.trim();
      if (typeof b.google_cloud_project === 'string') patch.google_cloud_project = b.google_cloud_project.trim();
      if (typeof b.is_enabled === 'boolean') {
        patch.is_enabled = b.is_enabled;
        patch.status = b.is_enabled ? (existing.last_tested_at ? 'active' : 'untested') : 'disabled';
      }
      if (typeof b.apiKey === 'string' && b.apiKey.trim().length >= 16) {
        const rawKey = b.apiKey.trim();
        patch.key_enc = encryptSecret(rawKey);
        patch.key_fingerprint = hashToken(rawKey);
        patch.key_hint = `••••${rawKey.slice(-4)}`;
        patch.status = patch.is_enabled === false ? 'disabled' : 'untested';
        patch.supported_models = [];
        patch.last_error = '';
      }

      const updated = await db.updateGeminiKey(orgId, id, patch);
      const rateLimits = await db.listRateLimits(orgId);
      res.json({ key: updated ? toSafeGeminiKey(updated, rateLimits) : null });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update Gemini API key.' });
    }
  });

  app.delete('/api/gemini-keys/:id', requireAuth, requireAdminOrOwner, async (req: AuthedRequest, res) => {
    const orgId = req.user!.organization_id;
    const id = String(req.params.id);
    const existing = await db.getGeminiKey(orgId, id);
    const ok = await db.deleteGeminiKey(orgId, id);
    if (!ok) {
      res.status(404).json({ error: 'Gemini API key not found.' });
      return;
    }
    const log = await db.logActivity({
      organization_id: orgId,
      actor_id: req.user!.id,
      entity_type: 'gemini_key',
      entity_id: id,
      action: 'gemini_key_removed',
      summary: `Removed Gemini API key "${existing?.name || id}"`,
      level: 'info',
    });
    broadcastToOrg(orgId, 'activity:logged', log);
    res.json({ ok: true });
  });

  app.post('/api/gemini-keys/:id/test', requireAuth, requireAdminOrOwner, async (req: AuthedRequest, res) => {
    try {
      const result = await testGeminiApiKey(req.user!.organization_id, String(req.params.id));
      res.json(result);
    } catch (err) {
      res.status(400).json({ ok: false, message: err instanceof Error ? err.message : 'Key test failed.' });
    }
  });

  app.get('/api/gemini-usage', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const orgId = req.user!.organization_id;
      const since7d = new Date(Date.now() - 7 * 86_400_000).toISOString();
      const todayPrefix = new Date().toISOString().slice(0, 10);

      const [logs, keys, rateLimits] = await Promise.all([
        db.listGeminiUsageLogs(orgId, since7d, 3000),
        db.listGeminiKeys(orgId),
        db.listRateLimits(orgId),
      ]);

      const todayLogs = logs.filter((l) => l.created_at.startsWith(todayPrefix));
      const nowMs = Date.now();

      const agentMap = new Map<
        string,
        { agent_slug: string; requests_today: number; total_7d: number; success_today: number; failed_today: number; rate_limits_today: number }
      >();
      const modelMap = new Map<
        string,
        { model: string; requests_today: number; total_7d: number; success_today: number; failed_today: number; rate_limits_today: number }
      >();
      const projectMap = new Map<
        string,
        { project: string; requests_today: number; total_7d: number; success_today: number; failed_today: number; rate_limits_today: number }
      >();

      for (const l of logs) {
        const isToday = l.created_at.startsWith(todayPrefix);
        const isSucc = l.status === 'success';
        const isRl = l.status === 'rate_limited';
        const isFail = !isSucc;

        const aEntry = agentMap.get(l.agent_slug) || {
          agent_slug: l.agent_slug,
          requests_today: 0,
          total_7d: 0,
          success_today: 0,
          failed_today: 0,
          rate_limits_today: 0,
        };
        aEntry.total_7d++;
        if (isToday) {
          aEntry.requests_today++;
          if (isSucc) aEntry.success_today++;
          if (isFail) aEntry.failed_today++;
          if (isRl) aEntry.rate_limits_today++;
        }
        agentMap.set(l.agent_slug, aEntry);

        const mEntry = modelMap.get(l.model) || {
          model: l.model,
          requests_today: 0,
          total_7d: 0,
          success_today: 0,
          failed_today: 0,
          rate_limits_today: 0,
        };
        mEntry.total_7d++;
        if (isToday) {
          mEntry.requests_today++;
          if (isSucc) mEntry.success_today++;
          if (isFail) mEntry.failed_today++;
          if (isRl) mEntry.rate_limits_today++;
        }
        modelMap.set(l.model, mEntry);

        const projLabel = l.google_cloud_project.trim() || (l.key_id === ENV_GEMINI_KEY_ID ? 'env-default' : 'Unassigned Project');
        const pEntry = projectMap.get(projLabel) || {
          project: projLabel,
          requests_today: 0,
          total_7d: 0,
          success_today: 0,
          failed_today: 0,
          rate_limits_today: 0,
        };
        pEntry.total_7d++;
        if (isToday) {
          pEntry.requests_today++;
          if (isSucc) pEntry.success_today++;
          if (isFail) pEntry.failed_today++;
          if (isRl) pEntry.rate_limits_today++;
        }
        projectMap.set(projLabel, pEntry);
      }

      const safeKeys = keys.map((k) => toSafeGeminiKey(k, rateLimits));
      const byKey = safeKeys.map((k) => {
        const keyToday = todayLogs.filter((l) => l.key_id === k.id);
        return {
          id: k.id,
          name: k.name,
          key_hint: k.key_hint,
          google_cloud_project: k.google_cloud_project || 'Unassigned',
          status: k.status,
          is_enabled: k.is_enabled,
          requests_today: keyToday.length,
          total_requests: k.request_count,
          success_count: k.success_count,
          error_count: k.error_count,
          rate_limit_count: k.rate_limit_count,
          active_cooldowns: k.active_cooldowns,
        };
      });

      const envLogs7d = logs.filter((l) => l.key_id === ENV_GEMINI_KEY_ID);
      const envLogsToday = todayLogs.filter((l) => l.key_id === ENV_GEMINI_KEY_ID);
      if (process.env.GEMINI_API_KEY?.trim() || envLogs7d.length > 0) {
        const envRaw = process.env.GEMINI_API_KEY?.trim() || '';
        byKey.push({
          id: ENV_GEMINI_KEY_ID,
          name: 'Server Environment (GEMINI_API_KEY)',
          key_hint: envRaw ? `••••${envRaw.slice(-4)}` : 'Not set',
          google_cloud_project: 'env-default',
          status: envRaw ? 'active' : 'disabled',
          is_enabled: Boolean(envRaw),
          requests_today: envLogsToday.length,
          total_requests: envLogs7d.length,
          success_count: envLogs7d.filter((l) => l.status === 'success').length,
          error_count: envLogs7d.filter((l) => l.status !== 'success').length,
          rate_limit_count: envLogs7d.filter((l) => l.status === 'rate_limited').length,
          active_cooldowns: rateLimits
            .filter((r) => r.project_scope === 'env:default' && r.cooldown_until && new Date(r.cooldown_until).getTime() > nowMs)
            .map((r) => ({
              model: r.model,
              cooldown_until: r.cooldown_until!,
              last_status_code: r.last_status_code,
              last_error: r.last_error,
            })),
        });
      }

      const activeCooldowns = rateLimits
        .filter((r) => r.cooldown_until && new Date(r.cooldown_until).getTime() > nowMs)
        .map((r) => ({
          project_scope: r.project_scope,
          model: r.model,
          cooldown_until: r.cooldown_until!,
          consecutive_errors: r.consecutive_errors,
          last_status_code: r.last_status_code,
          last_error: r.last_error,
        }));

      const latencySum = todayLogs.reduce((acc, l) => acc + (l.latency_ms || 0), 0);

      res.json({
        summary: {
          requestsToday: todayLogs.length,
          successToday: todayLogs.filter((l) => l.status === 'success').length,
          failedToday: todayLogs.filter((l) => l.status !== 'success').length,
          rateLimits429Today: todayLogs.filter((l) => l.status === 'rate_limited').length,
          unavailable503Today: todayLogs.filter((l) => l.status === 'unavailable').length,
          avgLatencyMsToday: todayLogs.length > 0 ? Math.round(latencySum / todayLogs.length) : 0,
          total7d: logs.length,
          activeCooldownCount: activeCooldowns.length,
        },
        byAgent: Array.from(agentMap.values()).sort((a, b) => b.requests_today - a.requests_today || b.total_7d - a.total_7d),
        byModel: Array.from(modelMap.values()).sort((a, b) => b.requests_today - a.requests_today || b.total_7d - a.total_7d),
        byProject: Array.from(projectMap.values()).sort((a, b) => b.requests_today - a.requests_today || b.total_7d - a.total_7d),
        byKey,
        activeCooldowns,
        recentLogs: logs.slice(0, 25),
        quotaInfo: {
          telemetrySource: 'local_app_telemetry',
          googleQuotaExposed: false,
          remainingQuotaAvailable: false,
          explanation:
            'Counts above reflect local requests tracked by GLIDE AI. Google Gemini Developer API responses do not include remaining RPM/RPD quota headers—check https://aistudio.google.com/rate-limit for account-level quota ceilings.',
        },
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load Gemini API usage telemetry.' });
    }
  });

  // ===== Settings, Integrations & Team =====
  app.get('/api/settings', requireAuth, requireAdminOrOwner, async (req: AuthedRequest, res) => {
    const orgId = req.user!.organization_id;
    const [settings, teamUsers, geminiReady] = await Promise.all([
      db.getSettings(orgId),
      db.listUsers(orgId),
      hasAvailableGeminiKey(orgId),
    ]);
    const firecrawlKey = await getFirecrawlApiKey(orgId);
    const discordWebhook = await getDiscordWebhookUrl(orgId);
    const dbStatus = getDatabaseStatus();

    res.json({
      settings: {
        default_timezone: settings.default_timezone,
        default_daily_limit: settings.default_daily_limit,
        sending_window_start: settings.sending_window_start,
        sending_window_end: settings.sending_window_end,
        firecrawlConfigured: Boolean(firecrawlKey),
        discordConfigured: Boolean(discordWebhook),
        geminiConfigured: geminiReady,
        encryptionConfigured: isEncryptionKeyConfigured(),
        database: dbStatus,
      },
      teamUsers,
    });
  });

  app.put('/api/settings', requireAuth, requireAdminOrOwner, async (req: AuthedRequest, res) => {
    try {
      const orgId = req.user!.organization_id;
      const b = req.body as Record<string, unknown>;
      const patch: Record<string, unknown> = {};
      if (typeof b.firecrawl_api_key === 'string' && b.firecrawl_api_key.trim()) {
        patch.firecrawl_key_enc = encryptSecret(b.firecrawl_api_key.trim());
      }
      if (typeof b.discord_webhook_url === 'string' && b.discord_webhook_url.trim()) {
        patch.discord_webhook_enc = encryptSecret(b.discord_webhook_url.trim());
      }
      if (b.default_timezone !== undefined) patch.default_timezone = String(b.default_timezone);
      if (b.default_daily_limit !== undefined) patch.default_daily_limit = Number(b.default_daily_limit);
      if (b.sending_window_start !== undefined) patch.sending_window_start = String(b.sending_window_start);
      if (b.sending_window_end !== undefined) patch.sending_window_end = String(b.sending_window_end);

      await db.upsertSettings(orgId, patch);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save settings.' });
    }
  });

  app.post('/api/settings/test-discord', requireAuth, requireAdminOrOwner, async (req: AuthedRequest, res) => {
    const orgId = req.user!.organization_id;
    const { webhookUrl } = req.body as { webhookUrl?: string };
    if (webhookUrl?.trim()) {
      await db.upsertSettings(orgId, { discord_webhook_enc: encryptSecret(webhookUrl.trim()) });
    }
    const result = await sendDiscordNotification(orgId, {
      type: 'test',
      title: 'GLIDE Webhook Verified',
      message: `Connected by ${req.user!.full_name} (${req.user!.email}). Interested replies and system alerts will appear here in real time.`,
    });
    res.json(result);
  });

  app.post('/api/settings/test-firecrawl', requireAuth, requireAdminOrOwner, async (req: AuthedRequest, res) => {
    try {
      const orgId = req.user!.organization_id;
      const { apiKey } = req.body as { apiKey?: string };
      if (apiKey?.trim()) {
        await db.upsertSettings(orgId, { firecrawl_key_enc: encryptSecret(apiKey.trim()) });
      }
      const keyToTest = apiKey?.trim() || (await getFirecrawlApiKey(orgId));
      const result = await testFirecrawlConnection(keyToTest);
      res.json(result);
    } catch (err) {
      res.status(500).json({ ok: false, message: err instanceof Error ? err.message : 'Firecrawl test failed.' });
    }
  });

  // ===== Hybrid AI Engine Settings & Credits =====
  app.get('/api/ai/settings', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const orgId = req.user!.organization_id;
      const [settings, balance, platformCfg, keys, usageSummary, recentTransactions] = await Promise.all([
        db.getWorkspaceAiSettings(orgId),
        db.getOrCreateCreditBalance(orgId),
        db.getPlatformAiConfig(),
        db.listGeminiKeys(orgId),
        db.getWorkspaceAiUsageSummary(orgId),
        db.listCreditTransactions(orgId, 25),
      ]);

      res.json({
        settings,
        balance,
        managedAiAvailable: Boolean(platformCfg.managed_ai_enabled && process.env.GEMINI_API_KEY?.trim()),
        byokKeysCount: keys.filter((k) => k.is_enabled).length,
        usageToday: usageSummary.usageToday,
        usageMonth: usageSummary.usageMonth,
        creditCosts: platformCfg.credit_costs,
        allowedModels: Array.from(ALLOWED_MODELS),
        recentTransactions,
        recentUsage: usageSummary.recentUsage,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load AI engine settings.' });
    }
  });

  app.put('/api/ai/mode', requireAuth, requireAdminOrOwner, async (req: AuthedRequest, res) => {
    try {
      const orgId = req.user!.organization_id;
      const { ai_mode, preferred_model } = req.body as {
        ai_mode?: AiUsageMode;
        preferred_model?: string;
      };

      if (ai_mode !== 'byok' && ai_mode !== 'managed') {
        res.status(400).json({ error: "ai_mode must be 'byok' or 'managed'." });
        return;
      }
      if (preferred_model !== undefined && !ALLOWED_MODELS.has(preferred_model)) {
        res.status(400).json({ error: `Model '${preferred_model}' is not supported.` });
        return;
      }

      const platformCfg = await db.getPlatformAiConfig();
      if (ai_mode === 'managed' && !platformCfg.managed_ai_enabled) {
        res.status(403).json({ error: 'GLIDE Managed AI is currently disabled by platform administration.' });
        return;
      }

      const settings = await db.updateWorkspaceAiSettings(orgId, {
        ai_mode,
        ...(preferred_model ? { preferred_model } : {}),
      });

      const log = await db.logActivity({
        organization_id: orgId,
        actor_id: req.user!.id,
        entity_type: 'workspace_ai_settings',
        entity_id: orgId,
        action: 'ai_mode_changed',
        summary: `Switched AI engine mode to ${settings.ai_mode} (model: ${settings.preferred_model})`,
        level: 'info',
      });
      broadcastToOrg(orgId, 'activity:logged', log);
      res.json({ settings });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update AI engine mode.' });
    }
  });

  // ===== Modular Web Crawler Diagnostics & Testing =====
  app.get('/api/crawler/status', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const firecrawlKey = await getFirecrawlApiKey(req.user!.organization_id);
      const diagnostics = await getCrawlerDiagnostics(firecrawlKey);
      res.json(diagnostics);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to inspect crawler status.' });
    }
  });

  app.post('/api/crawler/test', requireAuth, requireAdminOrOwner, async (req: AuthedRequest, res) => {
    try {
      const orgId = req.user!.organization_id;
      const { provider } = req.body as {
        provider?: 'auto' | 'crawl4ai' | 'jina' | 'native' | 'firecrawl';
      };
      const firecrawlKey = await getFirecrawlApiKey(orgId);
      const result = await testCrawlerConnection({
        organizationId: orgId,
        provider: provider || 'auto',
        firecrawlKey,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({ ok: false, message: err instanceof Error ? err.message : 'Crawler test failed.' });
    }
  });

  app.post('/api/settings/supabase', requireAuth, requireAdminOrOwner, async (req: AuthedRequest, res) => {
    try {
      const { supabaseUrl, supabaseSecretKey } = req.body as {
        supabaseUrl?: string;
        supabaseSecretKey?: string;
      };
      if (supabaseUrl?.trim()) {
        saveRuntimeSupabaseConfig(
          supabaseUrl.trim(),
          supabaseSecretKey?.trim() ? encryptSecret(supabaseSecretKey.trim()) : ''
        );
      }
      const status = await initSupabaseIfAvailable(decryptSecret);
      res.json(status);
    } catch (err) {
      res.status(500).json({ connected: false, message: err instanceof Error ? err.message : 'Supabase check failed.' });
    }
  });

  app.get('/api/settings/supabase-schema', requireAuth, requireAdminOrOwner, async (_req, res) => {
    const schemaPath = path.resolve(process.cwd(), 'supabase', 'schema.sql');
    const sql = fs.existsSync(schemaPath) ? fs.readFileSync(schemaPath, 'utf8') : '';
    res.json({ sql });
  });

  app.post('/api/team/users', requireAuth, requireAdminOrOwner, async (req: AuthedRequest, res) => {
    try {
      const { fullName, email, password, role } = req.body as {
        fullName?: string;
        email?: string;
        password?: string;
        role?: 'admin' | 'member';
      };
      const cleanName = sanitizeSingleLine(fullName, 120);
      const cleanEmail = String(email || '').trim().toLowerCase();
      if (!cleanName || !isValidEmailFormat(cleanEmail) || !password || password.length < 8 || password.length > 128) {
        res.status(400).json({ error: 'Provide full name, valid email, and password (8–128 chars).' });
        return;
      }
      const created = await db.createTeamUser({
        organization_id: req.user!.organization_id,
        full_name: cleanName,
        email: cleanEmail,
        role: role === 'admin' ? 'admin' : 'member',
        password_hash: hashPassword(password),
      });
      res.status(201).json({
        user: {
          id: created.id,
          organization_id: created.organization_id,
          email: created.email,
          full_name: created.full_name,
          role: created.role,
          workspace_role: created.workspace_role,
          platform_role: created.platform_role,
          status: created.status,
          email_verified: created.email_verified,
          is_active: created.is_active,
          last_login_at: created.last_login_at,
          created_at: created.created_at,
        },
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create user.' });
    }
  });

  app.post('/api/worker/tick', requireAuth, async (_req, res) => {
    const result = await runWorkerTick(false);
    res.json({ ok: true, ...result });
  });

  // ===== Frontend Serving (Vite dev middleware or production dist) =====
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT || 3000);
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`GLIDE AI server listening on http://0.0.0.0:${PORT}`);
    startAutonomousWorker().catch((err) => {
      console.error('Background worker startup error:', err);
    });
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
