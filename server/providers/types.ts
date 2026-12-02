import type {
  EncryptionType,
  Mailbox,
  MailboxConnectionStatus,
  MailboxProviderType,
} from '../types.ts';

export interface ProviderSendInput {
  toEmail: string;
  subject: string;
  bodyText: string;
  unsubscribeToken?: string;
  scheduledEmailId?: string;
  trackOpens?: boolean;
  inReplyTo?: string;
}

export interface ProviderSendResult {
  messageId: string;
}

export interface FetchedInboundMessage {
  fromEmail: string;
  fromName: string;
  toEmail: string;
  subject: string;
  bodyText: string;
  bodyHtml: string;
  messageId: string;
  inReplyTo: string;
  receivedAt: string;
}

export interface ProviderTestResult {
  healthy: boolean;
  smtp: { ok: boolean; message: string };
  imap: { ok: boolean; message: string };
  accountInfo?: { email: string; displayName?: string };
}

export interface EmailProvider {
  readonly mailbox: Mailbox;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  sendEmail(input: ProviderSendInput): Promise<ProviderSendResult>;
  fetchReplies(sinceDate?: Date): Promise<FetchedInboundMessage[]>;
  refreshToken(): Promise<{ refreshed: boolean; accessToken?: string; expiresAt?: string }>;
  testConnection(mode?: 'both' | 'smtp' | 'imap'): Promise<ProviderTestResult>;
  getAccountInfo(): Promise<{ email: string; displayName: string; provider: MailboxProviderType }>;
  getConnectionStatus(): MailboxConnectionStatus;
}

export interface ProviderPresetDefinition {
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
