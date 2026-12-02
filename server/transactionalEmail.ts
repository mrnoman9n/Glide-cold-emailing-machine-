import nodemailer from 'nodemailer';

export interface TransactionalEmailStatus {
  configured: boolean;
  provider: 'resend' | 'smtp' | 'none';
  fromEmail: string;
}

export function getTransactionalEmailStatus(): TransactionalEmailStatus {
  const resendKey = process.env.RESEND_API_KEY?.trim() || '';
  const fromEmail = process.env.TRANSACTIONAL_FROM_EMAIL?.trim() || '';
  const smtpHost = process.env.TRANSACTIONAL_SMTP_HOST?.trim() || '';
  const smtpUser = process.env.TRANSACTIONAL_SMTP_USER?.trim() || '';
  const smtpPass = process.env.TRANSACTIONAL_SMTP_PASS?.trim() || '';
  const preferred = (process.env.TRANSACTIONAL_EMAIL_PROVIDER || '').trim().toLowerCase();

  if (preferred === 'resend' && resendKey && fromEmail) {
    return { configured: true, provider: 'resend', fromEmail };
  }
  if (smtpHost && smtpUser && smtpPass) {
    return { configured: true, provider: 'smtp', fromEmail: fromEmail || smtpUser };
  }
  if (resendKey && fromEmail) {
    return { configured: true, provider: 'resend', fromEmail };
  }
  return { configured: false, provider: 'none', fromEmail: '' };
}

export async function sendPlatformTransactionalEmail(input: {
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<{ configured: boolean; sent: boolean; provider: string; error?: string }> {
  const status = getTransactionalEmailStatus();
  if (!status.configured) {
    return {
      configured: false,
      sent: false,
      provider: 'none',
      error:
        'Platform transactional email service is not configured. Set TRANSACTIONAL_SMTP_* or RESEND_API_KEY + TRANSACTIONAL_FROM_EMAIL.',
    };
  }

  try {
    if (status.provider === 'resend') {
      const resendKey = process.env.RESEND_API_KEY!.trim();
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: status.fromEmail,
          to: [input.to],
          subject: input.subject,
          text: input.text,
          html: input.html,
        }),
      });
      if (!resp.ok) {
        const body = await resp.text().catch(() => '');
        return {
          configured: true,
          sent: false,
          provider: 'resend',
          error: `Resend API error (${resp.status}): ${body.slice(0, 200)}`,
        };
      }
      return { configured: true, sent: true, provider: 'resend' };
    }

    const host = process.env.TRANSACTIONAL_SMTP_HOST!.trim();
    const port = Number(process.env.TRANSACTIONAL_SMTP_PORT || 587);
    const user = process.env.TRANSACTIONAL_SMTP_USER!.trim();
    const pass = process.env.TRANSACTIONAL_SMTP_PASS!.trim();

    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      requireTLS: port === 587,
      auth: { user, pass },
      connectionTimeout: 12_000,
      greetingTimeout: 12_000,
    });

    await transporter.sendMail({
      from: `GLIDE Security <${status.fromEmail}>`,
      to: input.to,
      subject: input.subject,
      text: input.text,
      html: input.html,
    });

    return { configured: true, sent: true, provider: 'smtp' };
  } catch (err) {
    return {
      configured: true,
      sent: false,
      provider: status.provider,
      error: err instanceof Error ? err.message : 'Failed to deliver transactional email.',
    };
  }
}

export async function sendVerificationEmail(input: {
  to: string;
  fullName: string;
  verifyUrl: string;
}): Promise<{ configured: boolean; sent: boolean; provider: string; error?: string }> {
  const safeName = input.fullName.replace(/[<>]/g, '') || 'there';
  const text = `Hi ${safeName},\n\nConfirm your email address for GLIDE by opening this link (valid for 24 hours):\n${input.verifyUrl}\n\nIf you did not create this account, you can safely ignore this message.`;
  const html = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#0F172A;">
      <h2 style="margin:0 0 12px 0;font-size:18px;">Verify your GLIDE email</h2>
      <p style="font-size:14px;line-height:1.6;color:#475569;">Hi ${safeName}, confirm your email address to verify your GLIDE workspace account.</p>
      <p style="margin:24px 0;">
        <a href="${input.verifyUrl}" style="display:inline-block;background:#2671F9;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:10px 20px;border-radius:8px;">Verify Email Address</a>
      </p>
      <p style="font-size:12px;color:#64748B;">This verification link expires in 24 hours and can only be used once.</p>
    </div>
  `;
  return sendPlatformTransactionalEmail({
    to: input.to,
    subject: 'Verify your GLIDE account email',
    text,
    html,
  });
}

export async function sendPasswordResetEmail(input: {
  to: string;
  fullName: string;
  resetUrl: string;
}): Promise<{ configured: boolean; sent: boolean; provider: string; error?: string }> {
  const safeName = input.fullName.replace(/[<>]/g, '') || 'there';
  const text = `Hi ${safeName},\n\nWe received a request to reset your GLIDE password. Open this link within 30 minutes to set a new password:\n${input.resetUrl}\n\nIf you did not request a password reset, ignore this message.`;
  const html = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#0F172A;">
      <h2 style="margin:0 0 12px 0;font-size:18px;">Reset your GLIDE password</h2>
      <p style="font-size:14px;line-height:1.6;color:#475569;">Hi ${safeName}, click below to choose a new password for your GLIDE account.</p>
      <p style="margin:24px 0;">
        <a href="${input.resetUrl}" style="display:inline-block;background:#2671F9;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:10px 20px;border-radius:8px;">Reset Password</a>
      </p>
      <p style="font-size:12px;color:#64748B;">This link expires in 30 minutes and invalidates after first use.</p>
    </div>
  `;
  return sendPlatformTransactionalEmail({
    to: input.to,
    subject: 'GLIDE Password Reset Request',
    text,
    html,
  });
}
