import { db } from './db.ts';
import { sendDiscordNotification } from './discord.ts';
import {
  getEmailProvider,
  ingestInboundMessages,
  isGmailHost,
  normalizeMailboxPassword,
} from './providers/index.ts';
import { SMTPIMAPProvider } from './providers/SMTPIMAPProvider.ts';
import type { EncryptionType, Mailbox } from './types.ts';

export { isGmailHost, normalizeMailboxPassword };

export async function testSmtpConnection(input: {
  host: string;
  port: number;
  user: string;
  pass: string;
  encryption?: EncryptionType;
}): Promise<{ ok: boolean; message: string }> {
  const dummyMailbox: Mailbox = {
    id: 'test',
    organization_id: 'test',
    email: input.user,
    display_name: '',
    provider: 'custom_smtp',
    connection_type: 'smtp_imap',
    connection_status: 'unverified' as unknown as Mailbox['connection_status'],
    smtp_host: input.host,
    smtp_port: input.port,
    smtp_encryption: input.encryption || (input.port === 465 ? 'ssl' : input.port === 587 ? 'starttls' : 'none'),
    smtp_user: input.user,
    smtp_pass_enc: '',
    imap_host: input.host,
    imap_port: 993,
    imap_encryption: 'ssl',
    imap_user: input.user,
    imap_pass_enc: '',
    encrypted_access_token: '',
    encrypted_refresh_token: '',
    token_expires_at: null,
    oauth_scopes: [],
    daily_limit: 30,
    sent_today: 0,
    total_sent: 0,
    replies_received: 0,
    last_reset_date: new Date().toISOString().slice(0, 10),
    last_sync_at: null,
    is_enabled: true,
    health_status: 'unverified',
    last_checked_at: null,
    last_error: '',
    created_at: '',
    updated_at: '',
  };
  // Use direct nodemailer check via encrypt-free wrapper when testing unsaved creds
  const { encryptSecret } = await import('./crypto.ts');
  dummyMailbox.smtp_pass_enc = encryptSecret(input.pass);
  const provider = new SMTPIMAPProvider(dummyMailbox);
  const res = await provider.testConnection('smtp');
  return res.smtp;
}

export async function testImapConnection(input: {
  host: string;
  port: number;
  user: string;
  pass: string;
  encryption?: EncryptionType;
}): Promise<{ ok: boolean; message: string }> {
  const { encryptSecret } = await import('./crypto.ts');
  const dummyMailbox: Mailbox = {
    id: 'test',
    organization_id: 'test',
    email: input.user,
    display_name: '',
    provider: 'custom_smtp',
    connection_type: 'smtp_imap',
    connection_status: 'connected',
    smtp_host: input.host,
    smtp_port: 465,
    smtp_encryption: 'ssl',
    smtp_user: input.user,
    smtp_pass_enc: '',
    imap_host: input.host,
    imap_port: input.port,
    imap_encryption: input.encryption || (input.port === 993 ? 'ssl' : 'starttls'),
    imap_user: input.user,
    imap_pass_enc: encryptSecret(input.pass),
    encrypted_access_token: '',
    encrypted_refresh_token: '',
    token_expires_at: null,
    oauth_scopes: [],
    daily_limit: 30,
    sent_today: 0,
    total_sent: 0,
    replies_received: 0,
    last_reset_date: new Date().toISOString().slice(0, 10),
    last_sync_at: null,
    is_enabled: true,
    health_status: 'unverified',
    last_checked_at: null,
    last_error: '',
    created_at: '',
    updated_at: '',
  };
  const provider = new SMTPIMAPProvider(dummyMailbox);
  const res = await provider.testConnection('imap');
  return res.imap;
}

export async function sendMailViaProvider(input: {
  mailbox: Mailbox;
  toEmail: string;
  subject: string;
  bodyText: string;
  unsubscribeToken?: string;
  scheduledEmailId?: string;
  trackOpens?: boolean;
  inReplyTo?: string;
}): Promise<{ messageId: string }> {
  const provider = getEmailProvider(input.mailbox);
  return provider.sendEmail({
    toEmail: input.toEmail,
    subject: input.subject,
    bodyText: input.bodyText,
    unsubscribeToken: input.unsubscribeToken,
    scheduledEmailId: input.scheduledEmailId,
    trackOpens: input.trackOpens,
    inReplyTo: input.inReplyTo,
  });
}

// Backward-compatible alias preserved for existing callers
export const sendMailViaSmtp = sendMailViaProvider;

export async function pollMailboxImap(organizationId: string, mailbox: Mailbox): Promise<{ ingested: number }> {
  const provider = getEmailProvider(mailbox);
  try {
    const messages = await provider.fetchReplies(new Date(Date.now() - 7 * 24 * 60 * 60 * 1000));
    const result = await ingestInboundMessages(organizationId, mailbox, messages);

    const now = new Date().toISOString();
    await db.updateMailbox(organizationId, mailbox.id, {
      health_status: 'healthy',
      connection_status: 'connected',
      last_checked_at: now,
      last_sync_at: now,
      replies_received: (mailbox.replies_received || 0) + result.ingested,
      last_error: '',
    });

    return result;
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    await db.updateMailbox(organizationId, mailbox.id, {
      health_status: 'error',
      connection_status: /token expired|refresh/i.test(errMsg) ? 'token_expired' : 'error',
      last_checked_at: new Date().toISOString(),
      last_error: errMsg,
    });
    await sendDiscordNotification(organizationId, {
      type: 'mailbox_error',
      title: `Mailbox Sync Failure: ${mailbox.email}`,
      message: errMsg,
    }).catch(() => {});
    throw err;
  }
}
