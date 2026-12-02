import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';

declare global {
  var _pgSessionSecret: string | undefined;
}

function getSessionSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  if (!global._pgSessionSecret) {
    global._pgSessionSecret = crypto.randomBytes(32).toString('hex');
  }
  return global._pgSessionSecret;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

interface SessionPayload {
  uid: string;
  role: string;
  exp: number;
}

export function signSessionToken(uid: string, role: string): string {
  const payload: SessionPayload = {
    uid,
    role,
    exp: Date.now() + 1000 * 60 * 60 * 12, // 12 hours
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payloadB64)
    .digest('base64url');
  return `pg_sess.${payloadB64}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  if (!token.startsWith('pg_sess.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payloadB64)
    .digest('base64url');

  const sigBuf = Buffer.from(sigB64, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as SessionPayload;
    if (!parsed.uid || !parsed.exp || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export interface AuthenticatedUser {
  id: number;
  uid: string;
  email: string;
  username: string | null;
  name: string;
  role: 'admin' | 'staff';
}

export interface AuthRequest extends Request {
  authUser?: AuthenticatedUser;
}

const INITIAL_ADMIN_EMAIL = 'majnusai111@gmail.com';

export async function syncFirebaseUser(params: {
  uid: string;
  email: string;
  name?: string;
}) {
  const normalizedEmail = params.email.toLowerCase();
  const isOwner = normalizedEmail === INITIAL_ADMIN_EMAIL;
  const existing = await db
    .select()
    .from(users)
    .where(eq(users.uid, params.uid))
    .limit(1);

  if (existing.length > 0) {
    const row = existing[0];
    const nextRole = isOwner ? 'admin' : row.role;
    const updated = await db
      .update(users)
      .set({
        email: normalizedEmail,
        name: params.name || row.name,
        role: nextRole,
      })
      .where(eq(users.uid, params.uid))
      .returning();
    return updated[0];
  }

  const inserted = await db
    .insert(users)
    .values({
      uid: params.uid,
      email: normalizedEmail,
      name: params.name || normalizedEmail.split('@')[0] || 'Store User',
      role: isOwner ? 'admin' : 'staff',
      isActive: true,
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: {
        email: normalizedEmail,
        name: params.name || normalizedEmail.split('@')[0] || 'Store User',
      },
    })
    .returning();

  return inserted[0];
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  // Optional External API Key integration path (when configured in server env)
  const externalKey = process.env.EXTERNAL_API_KEY;
  const providedApiKey = req.headers['x-api-key'];
  if (
    externalKey &&
    externalKey.length >= 16 &&
    typeof providedApiKey === 'string' &&
    providedApiKey.length > 0
  ) {
    const a = Buffer.from(providedApiKey, 'utf8');
    const b = Buffer.from(externalKey, 'utf8');
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      req.authUser = {
        id: 0,
        uid: 'external-api',
        email: 'api@powergain.local',
        username: 'external_api',
        name: 'External Integration',
        role: 'admin',
      };
      return next();
    }
    return res.status(401).json({ error: 'Unauthorized: Invalid API key' });
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Missing authentication token' });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return res.status(401).json({ error: 'Unauthorized: Empty token' });
  }

  // Path 1: Server-signed local session token (Admin / Staff login)
  if (token.startsWith('pg_sess.')) {
    const session = verifySessionToken(token);
    if (!session) {
      return res.status(401).json({ error: 'Unauthorized: Session expired or invalid' });
    }
    try {
      const rows = await db
        .select()
        .from(users)
        .where(eq(users.uid, session.uid))
        .limit(1);
      if (rows.length === 0 || !rows[0].isActive) {
        return res.status(401).json({ error: 'Unauthorized: Account disabled or not found' });
      }
      const user = rows[0];
      req.authUser = {
        id: user.id,
        uid: user.uid,
        email: user.email,
        username: user.username,
        name: user.name,
        role: user.role === 'admin' ? 'admin' : 'staff',
      };
      return next();
    } catch (err) {
      console.error('Auth user lookup error:', err);
      return res.status(500).json({ error: 'Authentication verification failed' });
    }
  }

  // Path 2: Firebase Google ID Token
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const dbUser = await syncFirebaseUser({
      uid: decoded.uid,
      email: decoded.email || `${decoded.uid}@firebase.local`,
      name: decoded.name || decoded.email?.split('@')[0],
    });
    if (!dbUser.isActive) {
      return res.status(403).json({ error: 'Account is deactivated by store admin' });
    }
    req.authUser = {
      id: dbUser.id,
      uid: dbUser.uid,
      email: dbUser.email,
      username: dbUser.username,
      name: dbUser.name,
      role: dbUser.role === 'admin' ? 'admin' : 'staff',
    };
    return next();
  } catch (err) {
    console.error('Error verifying Firebase ID token:', err);
    return res.status(401).json({ error: 'Unauthorized: Invalid token' });
  }
};

export const requireAdmin = (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  if (!req.authUser) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (req.authUser.role !== 'admin') {
    return res.status(403).json({ error: 'Forbidden: Store Admin access required' });
  }
  return next();
};
