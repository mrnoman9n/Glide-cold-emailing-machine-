import type { NextFunction, Request, Response } from 'express';

interface RateBucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, RateBucket>();

// Periodically prune expired rate-limit entries to prevent unbounded memory growth
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of buckets.entries()) {
    if (v.resetAt <= now) {
      buckets.delete(k);
    }
  }
}, 5 * 60_000).unref();

export function getClientIp(req: Request): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

export function createRateLimiter(options: {
  name: string;
  windowMs: number;
  maxRequests: number;
  keyFn?: (req: Request) => string;
  message?: string;
}) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const rawKey = options.keyFn ? options.keyFn(req) : getClientIp(req);
    const key = `${options.name}:${rawKey}`;
    const existing = buckets.get(key);

    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }

    existing.count += 1;
    if (existing.count > options.maxRequests) {
      const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSeconds));
      res.status(429).json({
        error: options.message || 'Too many requests. Please wait before trying again.',
        retryAfterSeconds,
      });
      return;
    }

    next();
  };
}

export const authLoginLimiter = createRateLimiter({
  name: 'auth_login',
  windowMs: 15 * 60_000,
  maxRequests: 12,
  keyFn: (req) => `${getClientIp(req)}:${String((req.body as { email?: string })?.email || '').trim().toLowerCase()}`,
  message: 'Too many sign-in attempts. Please wait a few minutes and try again.',
});

export const authRegisterLimiter = createRateLimiter({
  name: 'auth_register',
  windowMs: 60 * 60_000,
  maxRequests: 10,
  message: 'Too many workspace registration attempts from this network.',
});

export const authRecoveryLimiter = createRateLimiter({
  name: 'auth_recovery',
  windowMs: 15 * 60_000,
  maxRequests: 8,
  message: 'Too many verification or password recovery requests. Please try again later.',
});

export const aiEndpointLimiter = createRateLimiter({
  name: 'ai_endpoints',
  windowMs: 60_000,
  maxRequests: 45,
  message: 'AI rate limit reached for this minute. Please pause briefly.',
});

export const oauthEndpointLimiter = createRateLimiter({
  name: 'oauth_endpoints',
  windowMs: 15 * 60_000,
  maxRequests: 25,
  message: 'Too many OAuth connection attempts. Please try again shortly.',
});

export const publicContactLimiter = createRateLimiter({
  name: 'public_contact',
  windowMs: 60 * 60_000,
  maxRequests: 12,
  message: 'Too many support submissions from this address.',
});

export function securityHeadersMiddleware(req: Request, res: Response, next: NextFunction): void {
  res.removeHeader('X-Powered-By');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader(
    'Content-Security-Policy',
    "frame-ancestors 'self' https://aistudio.google.com https://*.google.com https://*.googleusercontent.com https://*.run.app"
  );
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  if (req.secure || forwardedProto === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
}

export function getAllowedOrigins(req?: Request): Set<string> {
  const allowed = new Set<string>();
  const appUrl = process.env.APP_URL?.trim();
  if (appUrl && appUrl !== 'MY_APP_URL') {
    try {
      allowed.add(new URL(appUrl).origin);
    } catch {
      // ignore invalid APP_URL
    }
  }
  const extra = process.env.ALLOWED_ORIGINS?.trim();
  if (extra) {
    for (const item of extra.split(',')) {
      const cleaned = item.trim();
      if (!cleaned) continue;
      try {
        allowed.add(new URL(cleaned).origin);
      } catch {
        // ignore invalid origin
      }
    }
  }
  if (req) {
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').trim();
    if (host) {
      const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
      allowed.add(`${proto}://${host}`);
      allowed.add(`https://${host}`);
      allowed.add(`http://${host}`);
    }
  }
  allowed.add('http://localhost:3000');
  allowed.add('http://127.0.0.1:3000');
  return allowed;
}

export function corsProtectionMiddleware(req: Request, res: Response, next: NextFunction): void {
  const origin = req.headers.origin;
  if (!origin) {
    next();
    return;
  }

  const allowed = getAllowedOrigins(req);
  if (allowed.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
    return;
  }

  // Block unauthorized cross-origin API calls cleanly
  if (req.path.startsWith('/api/')) {
    res.status(403).json({ error: 'Cross-origin request blocked by CORS policy.' });
    return;
  }
  next();
}

export function isValidEmailFormat(email: string): boolean {
  const cleaned = (email || '').trim();
  if (cleaned.length < 5 || cleaned.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleaned);
}

export function sanitizeSingleLine(val: unknown, maxLen = 200): string {
  return String(val ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function sanitizeMultiline(val: unknown, maxLen = 4000): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

export function getCanonicalBaseUrl(req?: Request): string {
  const appUrl = process.env.APP_URL?.trim();
  if (appUrl && appUrl !== 'MY_APP_URL') {
    return appUrl.replace(/\/+$/, '');
  }
  if (req) {
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').trim();
    if (host) {
      const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
      return `${proto}://${host}`;
    }
  }
  return 'http://localhost:3000';
}
