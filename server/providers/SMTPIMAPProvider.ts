import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import nodemailer from 'nodemailer';
import { decryptSecret } from '../crypto.ts';
import { db } from '../db.ts';
import type { EncryptionType, Mailbox } from '../types.ts';
import type {
  EmailProvider,
  FetchedInboundMessage,
  ProviderSendInput,
  ProviderSendResult,
  ProviderTestResult,
} from './types.ts';

function getAppBaseUrl(): string {
  const raw = process.env.APP_URL?.trim();
  if (raw && raw !== 'MY_APP_URL') return raw.replace(/\/+$/, '');
  return 'http://localhost:3000';
}

export function isGmailHost(host: string): boolean {
  const h = (host || '').trim().toLowerCase();
  return h.includes('gmail.com') || h.includes('googlemail.com');
}

export function normalizeMailboxPassword(host: string, pass: string): string {
  const trimmed = (pass || '').trim();
  if (isGmailHost(host)) {
    return trimmed.replace(/\s+/g, '');
  }
  return trimmed;
}

function formatMailboxAuthError(host: string, err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (
    isGmailHost(host) &&
    /535|Username and Password not accepted|Application-specific password|InvalidSecondFactor|AUTHENTICATIONFAILED|Invalid credentials/i.test(
      raw
    )
  ) {
    return `${raw} — Tip: Gmail App Password requires 2-Step Verification plus a 16-character Google App Password (myaccount.google.com/apppasswords), or use "Continue with Google" OAuth.`;
  }
  return raw;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildFormattedEmailBodies(input: ProviderSendInput): {
  fullText: string;
  html: string;
  unsubUrl: string;
} {
  const baseUrl = getAppBaseUrl();
  const unsubUrl = input.unsubscribeToken ? `${baseUrl}/api/unsubscribe/${input.unsubscribeToken}` : '';
  const fullText = unsubUrl
    ? `${input.bodyText.trim()}\n\n--\nIf you prefer not to receive future emails, unsubscribe here: ${unsubUrl}`
    : input.bodyText.trim();

  const htmlParagraphs = input.bodyText
    .trim()
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 12px 0;line-height:1.55;">${escapeHtml(p).replace(/\n/g, '<br/>')}</p>`)
    .join('');

  const unsubHtml = unsubUrl
    ? `<p style="margin-top:24px;font-size:12px;color:#64748b;">If you'd rather not hear from us again, <a href="${unsubUrl}" style="color:#64748b;text-decoration:underline;">unsubscribe here</a>.</p>`
    : '';

  const trackingPixel =
    input.trackOpens && input.scheduledEmailId
      ? `<img src="${baseUrl}/api/track/open/${input.scheduledEmailId}.png" width="1" height="1" alt="" style="display:none;" />`
      : '';

  const html = `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:14px;color:#111827;">${htmlParagraphs}${unsubHtml}${trackingPixel}</div>`;
  return { fullText, html, unsubUrl };
}

function resolveSmtpTlsOptions(port: number, enc?: EncryptionType): { secure: boolean; requireTLS?: boolean; ignoreTLS?: boolean } {
  if (enc === 'ssl') return { secure: true };
  if (enc === 'starttls') return { secure: false, requireTLS: true };
  if (enc === 'none') return { secure: false, ignoreTLS: true };
  return { secure: port === 465, requireTLS: port === 587 };
}

function resolveImapTlsSecure(port: number, enc?: EncryptionType): boolean {
  if (enc === 'ssl') return true;
  if (enc === 'starttls' || enc === 'none') return false;
  return port === 993;
}

export class SMTPIMAPProvider implements EmailProvider {
  readonly mailbox: Mailbox;

  constructor(mailbox: Mailbox) {
    this.mailbox = mailbox;
  }

  async connect(): Promise<void> {
    const test = await this.testConnection('both');
    if (!test.healthy) {
      throw new Error([!test.smtp.ok ? test.smtp.message : '', !test.imap.ok ? test.imap.message : ''].filter(Boolean).join(' | '));
    }
  }

  async disconnect(): Promise<void> {
    await db.updateMailbox(this.mailbox.organization_id, this.mailbox.id, {
      connection_status: 'disconnected',
      is_enabled: false,
      health_status: 'disabled',
      smtp_pass_enc: '',
      imap_pass_enc: '',
      last_error: '',
    });
  }

  async refreshToken(): Promise<{ refreshed: boolean }> {
    return { refreshed: false };
  }

  getConnectionStatus() {
    return this.mailbox.connection_status || (this.mailbox.is_enabled ? 'connected' : 'disconnected');
  }

  async getAccountInfo() {
    return {
      email: this.mailbox.email,
      displayName: this.mailbox.display_name,
      provider: this.mailbox.provider,
    };
  }

  async testConnection(mode: 'both' | 'smtp' | 'imap' = 'both'): Promise<ProviderTestResult> {
    const smtpPass = normalizeMailboxPassword(this.mailbox.smtp_host, decryptSecret(this.mailbox.smtp_pass_enc));
    const imapPass = normalizeMailboxPassword(this.mailbox.imap_host, decryptSecret(this.mailbox.imap_pass_enc));

    let smtp = { ok: true, message: 'Skipped' };
    if (mode !== 'imap') {
      if (!smtpPass) {
        smtp = { ok: false, message: 'SMTP password is not configured or could not be decrypted.' };
      } else {
        const tls = resolveSmtpTlsOptions(this.mailbox.smtp_port, this.mailbox.smtp_encryption);
        const transporter = nodemailer.createTransport({
          host: this.mailbox.smtp_host,
          port: this.mailbox.smtp_port,
          ...tls,
          auth: {
            user: this.mailbox.smtp_user,
            pass: smtpPass,
          },
          connectionTimeout: 12000,
          greetingTimeout: 12000,
        });
        try {
          await transporter.verify();
          smtp = { ok: true, message: `SMTP verified (${this.mailbox.smtp_host}:${this.mailbox.smtp_port}).` };
        } catch (err) {
          smtp = { ok: false, message: formatMailboxAuthError(this.mailbox.smtp_host, err) };
        }
      }
    }

    let imap = { ok: true, message: 'Skipped' };
    if (mode !== 'smtp') {
      if (!imapPass) {
        imap = { ok: false, message: 'IMAP password is not configured or could not be decrypted.' };
      } else {
        const client = new ImapFlow({
          host: this.mailbox.imap_host,
          port: this.mailbox.imap_port,
          secure: resolveImapTlsSecure(this.mailbox.imap_port, this.mailbox.imap_encryption),
          auth: {
            user: this.mailbox.imap_user,
            pass: imapPass,
          },
          logger: false,
        });
        try {
          await client.connect();
          await client.mailboxOpen('INBOX');
          await client.logout();
          imap = { ok: true, message: `IMAP verified (${this.mailbox.imap_host}:${this.mailbox.imap_port}).` };
        } catch (err) {
          try {
            client.close();
          } catch {
            // ignore
          }
          imap = { ok: false, message: formatMailboxAuthError(this.mailbox.imap_host, err) };
        }
      }
    }

    return {
      healthy: smtp.ok && imap.ok,
      smtp,
      imap,
      accountInfo: { email: this.mailbox.email, displayName: this.mailbox.display_name },
    };
  }

  async sendEmail(input: ProviderSendInput): Promise<ProviderSendResult> {
    const pass = normalizeMailboxPassword(this.mailbox.smtp_host, decryptSecret(this.mailbox.smtp_pass_enc));
    if (!pass) {
      throw new Error(`Mailbox ${this.mailbox.email} SMTP password could not be decrypted.`);
    }

    const tls = resolveSmtpTlsOptions(this.mailbox.smtp_port, this.mailbox.smtp_encryption);
    const transporter = nodemailer.createTransport({
      host: this.mailbox.smtp_host,
      port: this.mailbox.smtp_port,
      ...tls,
      auth: {
        user: this.mailbox.smtp_user,
        pass,
      },
      connectionTimeout: 15000,
      greetingTimeout: 15000,
    });

    const { fullText, html, unsubUrl } = buildFormattedEmailBodies(input);

    const info = await transporter.sendMail({
      from: this.mailbox.display_name
        ? `"${this.mailbox.display_name.replace(/"/g, '')}" <${this.mailbox.email}>`
        : this.mailbox.email,
      to: input.toEmail,
      subject: input.subject,
      text: fullText,
      html,
      headers: {
        ...(unsubUrl ? { 'List-Unsubscribe': `<${unsubUrl}>` } : {}),
        ...(input.inReplyTo ? { 'In-Reply-To': input.inReplyTo, References: input.inReplyTo } : {}),
      },
    });

    return {
      messageId: info.messageId || `<${Date.now()}@${this.mailbox.email.split('@')[1] || 'glide.local'}>`,
    };
  }

  async fetchReplies(sinceDate = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)): Promise<FetchedInboundMessage[]> {
    const pass = normalizeMailboxPassword(this.mailbox.imap_host, decryptSecret(this.mailbox.imap_pass_enc));
    if (!pass) {
      throw new Error(`Mailbox ${this.mailbox.email} IMAP password could not be decrypted.`);
    }

    const client = new ImapFlow({
      host: this.mailbox.imap_host,
      port: this.mailbox.imap_port,
      secure: resolveImapTlsSecure(this.mailbox.imap_port, this.mailbox.imap_encryption),
      auth: {
        user: this.mailbox.imap_user,
        pass,
      },
      logger: false,
    });

    const results: FetchedInboundMessage[] = [];
    try {
      await client.connect();
      const lock = await client.getMailboxLock('INBOX');
      try {
        const uids = await client.search({ since: sinceDate }, { uid: true });
        const recentUids = Array.isArray(uids) ? uids.slice(-40) : [];

        for (const uid of recentUids) {
          const msg = await client.fetchOne(String(uid), { source: true }, { uid: true });
          if (!msg || !msg.source) continue;

          const parsed = await simpleParser(msg.source);
          const fromAddress = (parsed.from?.value?.[0]?.address || '').trim().toLowerCase();
          if (!fromAddress) continue;

          results.push({
            fromEmail: fromAddress,
            fromName: parsed.from?.value?.[0]?.name || fromAddress,
            toEmail: this.mailbox.email,
            subject: parsed.subject || '(No Subject)',
            bodyText: (parsed.text || parsed.html || '').replace(/<[^>]+>/g, ' ').trim(),
            bodyHtml: typeof parsed.html === 'string' ? parsed.html : '',
            messageId: parsed.messageId || `imap-${this.mailbox.id}-${uid}`,
            inReplyTo: parsed.inReplyTo || '',
            receivedAt: (parsed.date || new Date()).toISOString(),
          });
        }
      } finally {
        lock.release();
      }
      await client.logout();
    } catch (err) {
      try {
        client.close();
      } catch {
        // ignore
      }
      throw err;
    }

    return results;
  }
}
