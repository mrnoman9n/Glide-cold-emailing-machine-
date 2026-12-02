import { decryptSecret, encryptSecret } from '../crypto.ts';
import { db } from '../db.ts';
import type { Mailbox } from '../types.ts';
import { buildFormattedEmailBodies } from './SMTPIMAPProvider.ts';
import type {
  EmailProvider,
  FetchedInboundMessage,
  ProviderSendInput,
  ProviderSendResult,
  ProviderTestResult,
} from './types.ts';

export const GOOGLE_OAUTH_SCOPES = [
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
];

export function isGoogleOAuthConfigured(): boolean {
  return Boolean(process.env.GOOGLE_OAUTH_CLIENT_ID?.trim() && process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim());
}

export function buildGoogleAuthUrl(params: { redirectUri: string; state: string }): string {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim() || '';
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', GOOGLE_OAUTH_SCOPES.join(' '));
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent');
  url.searchParams.set('include_granted_scopes', 'true');
  url.searchParams.set('state', params.state);
  return url.toString();
}

export async function exchangeGoogleAuthCode(params: {
  code: string;
  redirectUri: string;
}): Promise<{
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  scopes: string[];
}> {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim() || '';
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim() || '';
  if (!clientId || !clientSecret) {
    throw new Error('Google OAuth credentials are not configured on the server.');
  }

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code: params.code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: params.redirectUri,
      grant_type: 'authorization_code',
    }),
  });

  const data = (await res.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    error?: string;
    error_description?: string;
  };
  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || 'Failed to exchange Google OAuth authorization code.');
  }
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || '',
    expiresIn: Number(data.expires_in || 3600),
    scopes: data.scope ? data.scope.split(/\s+/).filter(Boolean) : GOOGLE_OAUTH_SCOPES,
  };
}

export async function fetchGoogleUserProfile(accessToken: string): Promise<{ email: string; name: string }> {
  const res = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const data = (await res.json()) as { email?: string; name?: string; error?: { message?: string } };
  if (!res.ok || !data.email) {
    throw new Error(data.error?.message || 'Unable to fetch Google account profile.');
  }
  return {
    email: data.email.trim().toLowerCase(),
    name: (data.name || '').trim(),
  };
}

function encodeBase64Url(input: string): string {
  return Buffer.from(input, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function decodeBase64Url(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(padded, 'base64').toString('utf8');
}

interface GmailPayloadPart {
  mimeType?: string;
  body?: { data?: string };
  parts?: GmailPayloadPart[];
}

function extractGmailBody(payload?: GmailPayloadPart): { text: string; html: string } {
  if (!payload) return { text: '', html: '' };
  let text = '';
  let html = '';

  const walk = (part: GmailPayloadPart) => {
    if (part.mimeType === 'text/plain' && part.body?.data && !text) {
      text = decodeBase64Url(part.body.data);
    } else if (part.mimeType === 'text/html' && part.body?.data && !html) {
      html = decodeBase64Url(part.body.data);
    }
    if (Array.isArray(part.parts)) {
      for (const child of part.parts) walk(child);
    }
  };
  walk(payload);

  if (!text && html) {
    text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }
  return { text, html };
}

function parseEmailAddressHeader(headerVal: string): { email: string; name: string } {
  const match = headerVal.match(/^(?:"?([^"]*)"?\s*)?<([^>]+)>/);
  if (match) {
    return {
      name: (match[1] || '').trim(),
      email: (match[2] || '').trim().toLowerCase(),
    };
  }
  const simple = headerVal.trim().toLowerCase();
  return { name: simple, email: simple };
}

export class GoogleProvider implements EmailProvider {
  readonly mailbox: Mailbox;

  constructor(mailbox: Mailbox) {
    this.mailbox = mailbox;
  }

  getConnectionStatus() {
    return this.mailbox.connection_status || 'disconnected';
  }

  async connect(): Promise<void> {
    const test = await this.testConnection();
    if (!test.healthy) {
      throw new Error(test.smtp.message);
    }
  }

  async disconnect(): Promise<void> {
    const accessToken = decryptSecret(this.mailbox.encrypted_access_token);
    const refreshToken = decryptSecret(this.mailbox.encrypted_refresh_token);
    const tokenToRevoke = refreshToken || accessToken;
    if (tokenToRevoke) {
      await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(tokenToRevoke)}`, {
        method: 'POST',
      }).catch(() => {});
    }
    await db.updateMailbox(this.mailbox.organization_id, this.mailbox.id, {
      connection_status: 'disconnected',
      health_status: 'disabled',
      is_enabled: false,
      encrypted_access_token: '',
      encrypted_refresh_token: '',
      token_expires_at: null,
      last_error: '',
    });
  }

  private async ensureValidAccessToken(): Promise<string> {
    const existingAccess = decryptSecret(this.mailbox.encrypted_access_token);
    const expiresAtMs = this.mailbox.token_expires_at ? new Date(this.mailbox.token_expires_at).getTime() : 0;

    if (existingAccess && (!expiresAtMs || expiresAtMs - Date.now() > 60_000)) {
      return existingAccess;
    }

    const refreshed = await this.refreshToken();
    if (!refreshed.refreshed || !refreshed.accessToken) {
      throw new Error(`Gmail OAuth token expired for ${this.mailbox.email}. Please reconnect via Google.`);
    }
    return refreshed.accessToken;
  }

  async refreshToken(): Promise<{ refreshed: boolean; accessToken?: string; expiresAt?: string }> {
    const refreshToken = decryptSecret(this.mailbox.encrypted_refresh_token);
    const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim() || '';
    const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim() || '';

    if (!refreshToken || !clientId || !clientSecret) {
      await db.updateMailbox(this.mailbox.organization_id, this.mailbox.id, {
        connection_status: 'token_expired',
        health_status: 'error',
        last_error: 'Missing refresh token or Google OAuth client configuration.',
      });
      return { refreshed: false };
    }

    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      }),
    });

    const data = (await res.json()) as {
      access_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };

    if (!res.ok || !data.access_token) {
      await db.updateMailbox(this.mailbox.organization_id, this.mailbox.id, {
        connection_status: 'token_expired',
        health_status: 'error',
        last_error: data.error_description || data.error || 'Google OAuth token refresh failed.',
      });
      return { refreshed: false };
    }

    const expiresAt = new Date(Date.now() + Number(data.expires_in || 3600) * 1000).toISOString();
    await db.updateMailbox(this.mailbox.organization_id, this.mailbox.id, {
      encrypted_access_token: encryptSecret(data.access_token),
      token_expires_at: expiresAt,
      connection_status: 'connected',
      health_status: 'healthy',
      last_error: '',
    });

    this.mailbox.encrypted_access_token = encryptSecret(data.access_token);
    this.mailbox.token_expires_at = expiresAt;

    return { refreshed: true, accessToken: data.access_token, expiresAt };
  }

  async getAccountInfo() {
    const token = await this.ensureValidAccessToken();
    const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      throw new Error(`Gmail profile check failed (${res.status}).`);
    }
    const profile = (await res.json()) as { emailAddress?: string };
    return {
      email: (profile.emailAddress || this.mailbox.email).toLowerCase(),
      displayName: this.mailbox.display_name,
      provider: this.mailbox.provider,
    };
  }

  async testConnection(): Promise<ProviderTestResult> {
    try {
      const info = await this.getAccountInfo();
      return {
        healthy: true,
        smtp: { ok: true, message: `Gmail API OAuth connected (${info.email}).` },
        imap: { ok: true, message: `Gmail API inbox read access verified.` },
        accountInfo: info,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Gmail API check failed.';
      return {
        healthy: false,
        smtp: { ok: false, message: msg },
        imap: { ok: false, message: msg },
      };
    }
  }

  async sendEmail(input: ProviderSendInput): Promise<ProviderSendResult> {
    const token = await this.ensureValidAccessToken();
    const { fullText, html, unsubUrl } = buildFormattedEmailBodies(input);
    const boundary = `glide_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const fromHeader = this.mailbox.display_name
      ? `"${this.mailbox.display_name.replace(/"/g, '')}" <${this.mailbox.email}>`
      : this.mailbox.email;

    const headers = [
      `From: ${fromHeader}`,
      `To: ${input.toEmail}`,
      `Subject: =?UTF-8?B?${Buffer.from(input.subject, 'utf8').toString('base64')}?=`,
      'MIME-Version: 1.0',
      ...(unsubUrl ? [`List-Unsubscribe: <${unsubUrl}>`] : []),
      ...(input.inReplyTo ? [`In-Reply-To: ${input.inReplyTo}`, `References: ${input.inReplyTo}`] : []),
      `Content-Type: multipart/alternative; boundary="${boundary}"`,
      '',
      `--${boundary}`,
      'Content-Type: text/plain; charset="UTF-8"',
      'Content-Transfer-Encoding: 7bit',
      '',
      fullText,
      '',
      `--${boundary}`,
      'Content-Type: text/html; charset="UTF-8"',
      'Content-Transfer-Encoding: 7bit',
      '',
      html,
      '',
      `--${boundary}--`,
    ].join('\r\n');

    const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ raw: encodeBase64Url(headers) }),
    });

    const data = (await res.json()) as { id?: string; threadId?: string; error?: { message?: string } };
    if (!res.ok || !data.id) {
      throw new Error(data.error?.message || `Gmail API send failed (${res.status}).`);
    }

    return { messageId: `<gmail-${data.id}@mail.gmail.com>` };
  }

  async fetchReplies(): Promise<FetchedInboundMessage[]> {
    const token = await this.ensureValidAccessToken();
    const listRes = await fetch(
      'https://gmail.googleapis.com/gmail/v1/users/me/messages?q=in%3Ainbox%20newer_than%3A7d&maxResults=30',
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!listRes.ok) {
      throw new Error(`Gmail inbox sync failed (${listRes.status}).`);
    }
    const listData = (await listRes.json()) as { messages?: Array<{ id: string }> };
    const items = listData.messages || [];
    const results: FetchedInboundMessage[] = [];

    for (const item of items.slice(0, 25)) {
      const msgRes = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(item.id)}?format=full`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!msgRes.ok) continue;
      const msg = (await msgRes.json()) as {
        id: string;
        internalDate?: string;
        payload?: GmailPayloadPart & { headers?: Array<{ name: string; value: string }> };
      };
      const hdrs = msg.payload?.headers || [];
      const getHdr = (name: string) =>
        hdrs.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || '';

      const fromParsed = parseEmailAddressHeader(getHdr('From'));
      if (!fromParsed.email) continue;

      const { text, html } = extractGmailBody(msg.payload);
      results.push({
        fromEmail: fromParsed.email,
        fromName: fromParsed.name || fromParsed.email,
        toEmail: this.mailbox.email,
        subject: getHdr('Subject') || '(No Subject)',
        bodyText: text,
        bodyHtml: html,
        messageId: getHdr('Message-ID') || `<gmail-${msg.id}@mail.gmail.com>`,
        inReplyTo: getHdr('In-Reply-To') || '',
        receivedAt: msg.internalDate ? new Date(Number(msg.internalDate)).toISOString() : new Date().toISOString(),
      });
    }

    return results;
  }
}
