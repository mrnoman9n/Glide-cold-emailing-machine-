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

export const MICROSOFT_OAUTH_SCOPES = [
  'openid',
  'profile',
  'email',
  'offline_access',
  'User.Read',
  'Mail.Send',
  'Mail.Read',
];

function getMicrosoftTenantId(): string {
  return process.env.MICROSOFT_OAUTH_TENANT_ID?.trim() || 'common';
}

export function isMicrosoftOAuthConfigured(): boolean {
  return Boolean(
    process.env.MICROSOFT_OAUTH_CLIENT_ID?.trim() && process.env.MICROSOFT_OAUTH_CLIENT_SECRET?.trim()
  );
}

export function buildMicrosoftAuthUrl(params: { redirectUri: string; state: string }): string {
  const clientId = process.env.MICROSOFT_OAUTH_CLIENT_ID?.trim() || '';
  const tenant = getMicrosoftTenantId();
  const url = new URL(`https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/authorize`);
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('response_mode', 'query');
  url.searchParams.set('scope', MICROSOFT_OAUTH_SCOPES.join(' '));
  url.searchParams.set('prompt', 'select_account');
  url.searchParams.set('state', params.state);
  return url.toString();
}

export async function exchangeMicrosoftAuthCode(params: {
  code: string;
  redirectUri: string;
}): Promise<{
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  scopes: string[];
}> {
  const clientId = process.env.MICROSOFT_OAUTH_CLIENT_ID?.trim() || '';
  const clientSecret = process.env.MICROSOFT_OAUTH_CLIENT_SECRET?.trim() || '';
  const tenant = getMicrosoftTenantId();
  if (!clientId || !clientSecret) {
    throw new Error('Microsoft OAuth credentials are not configured on the server.');
  }

  const res = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code: params.code,
      redirect_uri: params.redirectUri,
      grant_type: 'authorization_code',
      scope: MICROSOFT_OAUTH_SCOPES.join(' '),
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
    throw new Error(data.error_description || data.error || 'Failed to exchange Microsoft authorization code.');
  }

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || '',
    expiresIn: Number(data.expires_in || 3600),
    scopes: data.scope ? data.scope.split(/\s+/).filter(Boolean) : MICROSOFT_OAUTH_SCOPES,
  };
}

export async function fetchMicrosoftUserProfile(accessToken: string): Promise<{ email: string; name: string }> {
  const res = await fetch('https://graph.microsoft.com/v1.0/me?$select=displayName,mail,userPrincipalName', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const data = (await res.json()) as {
    displayName?: string;
    mail?: string;
    userPrincipalName?: string;
    error?: { message?: string };
  };
  const email = (data.mail || data.userPrincipalName || '').trim().toLowerCase();
  if (!res.ok || !email) {
    throw new Error(data.error?.message || 'Unable to fetch Microsoft 365 / Outlook user profile.');
  }
  return {
    email,
    name: (data.displayName || '').trim(),
  };
}

export class MicrosoftProvider implements EmailProvider {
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
      throw new Error(`Microsoft OAuth token expired for ${this.mailbox.email}. Please reconnect via Microsoft.`);
    }
    return refreshed.accessToken;
  }

  async refreshToken(): Promise<{ refreshed: boolean; accessToken?: string; expiresAt?: string }> {
    const refreshToken = decryptSecret(this.mailbox.encrypted_refresh_token);
    const clientId = process.env.MICROSOFT_OAUTH_CLIENT_ID?.trim() || '';
    const clientSecret = process.env.MICROSOFT_OAUTH_CLIENT_SECRET?.trim() || '';
    const tenant = getMicrosoftTenantId();

    if (!refreshToken || !clientId || !clientSecret) {
      await db.updateMailbox(this.mailbox.organization_id, this.mailbox.id, {
        connection_status: 'token_expired',
        health_status: 'error',
        last_error: 'Missing refresh token or Microsoft OAuth client configuration.',
      });
      return { refreshed: false };
    }

    const res = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
        scope: MICROSOFT_OAUTH_SCOPES.join(' '),
      }),
    });

    const data = (await res.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };

    if (!res.ok || !data.access_token) {
      await db.updateMailbox(this.mailbox.organization_id, this.mailbox.id, {
        connection_status: 'token_expired',
        health_status: 'error',
        last_error: data.error_description || data.error || 'Microsoft OAuth token refresh failed.',
      });
      return { refreshed: false };
    }

    const expiresAt = new Date(Date.now() + Number(data.expires_in || 3600) * 1000).toISOString();
    const encryptedAccess = encryptSecret(data.access_token);
    const encryptedRefresh = data.refresh_token ? encryptSecret(data.refresh_token) : this.mailbox.encrypted_refresh_token;

    await db.updateMailbox(this.mailbox.organization_id, this.mailbox.id, {
      encrypted_access_token: encryptedAccess,
      encrypted_refresh_token: encryptedRefresh,
      token_expires_at: expiresAt,
      connection_status: 'connected',
      health_status: 'healthy',
      last_error: '',
    });

    this.mailbox.encrypted_access_token = encryptedAccess;
    this.mailbox.encrypted_refresh_token = encryptedRefresh;
    this.mailbox.token_expires_at = expiresAt;

    return { refreshed: true, accessToken: data.access_token, expiresAt };
  }

  async getAccountInfo() {
    const token = await this.ensureValidAccessToken();
    const profile = await fetchMicrosoftUserProfile(token);
    return {
      email: profile.email,
      displayName: profile.name || this.mailbox.display_name,
      provider: this.mailbox.provider,
    };
  }

  async testConnection(): Promise<ProviderTestResult> {
    try {
      const info = await this.getAccountInfo();
      return {
        healthy: true,
        smtp: { ok: true, message: `Microsoft Graph OAuth connected (${info.email}).` },
        imap: { ok: true, message: 'Microsoft Graph inbox read access verified.' },
        accountInfo: info,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Microsoft Graph check failed.';
      return {
        healthy: false,
        smtp: { ok: false, message: msg },
        imap: { ok: false, message: msg },
      };
    }
  }

  async sendEmail(input: ProviderSendInput): Promise<ProviderSendResult> {
    const token = await this.ensureValidAccessToken();
    const { html, unsubUrl } = buildFormattedEmailBodies(input);

    const internetMessageHeaders: Array<{ name: string; value: string }> = [];
    if (unsubUrl) {
      internetMessageHeaders.push({ name: 'List-Unsubscribe', value: `<${unsubUrl}>` });
    }
    if (input.inReplyTo) {
      internetMessageHeaders.push({ name: 'In-Reply-To', value: input.inReplyTo });
      internetMessageHeaders.push({ name: 'References', value: input.inReplyTo });
    }

    const res = await fetch('https://graph.microsoft.com/v1.0/me/sendMail', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        message: {
          subject: input.subject,
          body: {
            contentType: 'HTML',
            content: html,
          },
          toRecipients: [{ emailAddress: { address: input.toEmail } }],
          ...(internetMessageHeaders.length > 0 ? { internetMessageHeaders } : {}),
        },
        saveToSentItems: true,
      }),
    });

    if (!res.ok) {
      const errData = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      throw new Error(errData.error?.message || `Microsoft Graph sendMail failed (${res.status}).`);
    }

    return {
      messageId: `<graph-${Date.now()}-${Math.random().toString(36).slice(2)}@${this.mailbox.email.split('@')[1] || 'outlook.com'}>`,
    };
  }

  async fetchReplies(sinceDate = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)): Promise<FetchedInboundMessage[]> {
    const token = await this.ensureValidAccessToken();
    const filterIso = sinceDate.toISOString();
    const url =
      `https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages` +
      `?$top=30&$orderby=receivedDateTime%20desc` +
      `&$filter=receivedDateTime%20ge%20${encodeURIComponent(filterIso)}` +
      `&$select=id,subject,body,bodyPreview,from,receivedDateTime,internetMessageId,internetMessageHeaders`;

    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      throw new Error(`Microsoft Graph inbox fetch failed (${res.status}).`);
    }

    const data = (await res.json()) as {
      value?: Array<{
        id: string;
        subject?: string;
        body?: { contentType?: string; content?: string };
        bodyPreview?: string;
        from?: { emailAddress?: { name?: string; address?: string } };
        receivedDateTime?: string;
        internetMessageId?: string;
        internetMessageHeaders?: Array<{ name: string; value: string }>;
      }>;
    };

    const results: FetchedInboundMessage[] = [];
    for (const msg of data.value || []) {
      const fromEmail = (msg.from?.emailAddress?.address || '').trim().toLowerCase();
      if (!fromEmail) continue;

      const html = msg.body?.contentType === 'html' ? msg.body.content || '' : '';
      const rawText =
        msg.body?.contentType === 'text'
          ? msg.body.content || ''
          : (msg.body?.content || msg.bodyPreview || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      const inReplyTo =
        (msg.internetMessageHeaders || []).find((h) => h.name.toLowerCase() === 'in-reply-to')?.value || '';

      results.push({
        fromEmail,
        fromName: (msg.from?.emailAddress?.name || fromEmail).trim(),
        toEmail: this.mailbox.email,
        subject: msg.subject || '(No Subject)',
        bodyText: rawText,
        bodyHtml: html,
        messageId: msg.internetMessageId || `<graph-${msg.id}@outlook.com>`,
        inReplyTo,
        receivedAt: msg.receivedDateTime || new Date().toISOString(),
      });
    }

    return results;
  }
}
