import type { Mailbox, MailboxProviderType } from '../types.ts';
import { GoogleProvider } from './GoogleProvider.ts';
import { MicrosoftProvider } from './MicrosoftProvider.ts';
import { SMTPIMAPProvider } from './SMTPIMAPProvider.ts';
import type { EmailProvider, ProviderPresetDefinition } from './types.ts';

// Verified official SMTP/IMAP provider configurations only. All fields remain editable.
export const GUIDED_PROVIDER_PRESETS: Record<MailboxProviderType, ProviderPresetDefinition> = {
  google_oauth: {
    id: 'google_oauth',
    label: 'Google (OAuth 2.0)',
    connectionType: 'oauth2',
    smtpHost: 'gmail.googleapis.com',
    smtpPort: 443,
    smtpEncryption: 'ssl',
    imapHost: 'gmail.googleapis.com',
    imapPort: 443,
    imapEncryption: 'ssl',
    recommendedDailyLimit: 25,
    notes: 'Connect securely via Continue with Google using Gmail API send & inbox read scopes.',
  },
  microsoft_oauth: {
    id: 'microsoft_oauth',
    label: 'Microsoft 365 / Outlook (OAuth 2.0)',
    connectionType: 'oauth2',
    smtpHost: 'graph.microsoft.com',
    smtpPort: 443,
    smtpEncryption: 'ssl',
    imapHost: 'graph.microsoft.com',
    imapPort: 443,
    imapEncryption: 'ssl',
    recommendedDailyLimit: 25,
    notes: 'Connect securely via Continue with Microsoft using Graph Mail.Send & Mail.Read delegated scopes.',
  },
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

export function inferMailboxProvider(mailbox: Pick<Mailbox, 'provider' | 'connection_type' | 'smtp_host'>): MailboxProviderType {
  if (mailbox.provider && GUIDED_PROVIDER_PRESETS[mailbox.provider]) {
    return mailbox.provider;
  }
  if (mailbox.connection_type === 'oauth2') {
    const host = (mailbox.smtp_host || '').toLowerCase();
    return host.includes('microsoft') || host.includes('graph') ? 'microsoft_oauth' : 'google_oauth';
  }
  const h = (mailbox.smtp_host || '').toLowerCase();
  if (h.includes('gmail.com') || h.includes('googlemail.com')) return 'gmail_app';
  if (h.includes('spacemail.com')) return 'spacemail';
  if (h.includes('zoho.')) return 'zoho';
  if (h.includes('fastmail.com')) return 'fastmail';
  if (h.includes('titan.email')) return 'titan';
  if (h.includes('yahoo.com')) return 'yahoo';
  if (h.includes('mail.me.com')) return 'icloud';
  return 'custom_smtp';
}

export function getEmailProvider(mailbox: Mailbox): EmailProvider {
  if (mailbox.connection_type === 'oauth2' || mailbox.provider === 'google_oauth' || mailbox.provider === 'microsoft_oauth') {
    const inferred = inferMailboxProvider(mailbox);
    if (inferred === 'google_oauth') return new GoogleProvider(mailbox);
    if (inferred === 'microsoft_oauth') return new MicrosoftProvider(mailbox);
  }
  return new SMTPIMAPProvider(mailbox);
}

export * from './types.ts';
export * from './ingestInbound.ts';
export { normalizeMailboxPassword, isGmailHost } from './SMTPIMAPProvider.ts';
export { isGoogleOAuthConfigured, buildGoogleAuthUrl, exchangeGoogleAuthCode, fetchGoogleUserProfile, GOOGLE_OAUTH_SCOPES } from './GoogleProvider.ts';
export { isMicrosoftOAuthConfigured, buildMicrosoftAuthUrl, exchangeMicrosoftAuthCode, fetchMicrosoftUserProfile, MICROSOFT_OAUTH_SCOPES } from './MicrosoftProvider.ts';
