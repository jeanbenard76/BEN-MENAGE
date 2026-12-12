import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { Request, Response, NextFunction } from 'express';
import { db, getSetting, setSetting } from './db.js';

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: 'admin' | 'member';
  avatar_color: string;
  receive_emails: number;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export const SESSION_COOKIE_NAME = 'benmenage_session';

let cachedJwtSecret: string | null = null;

export function getJwtSecret(): string {
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 16) {
    return process.env.JWT_SECRET;
  }
  if (cachedJwtSecret) return cachedJwtSecret;

  // Auto-generate and persist a strong secret in SQLite if user forgot to set JWT_SECRET
  const existing = getSetting('_jwt_secret', '');
  if (existing && existing.length >= 32) {
    cachedJwtSecret = existing;
    return existing;
  }
  const generated = crypto.randomBytes(48).toString('hex');
  setSetting('_jwt_secret', generated);
  cachedJwtSecret = generated;
  return generated;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 11);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function signSessionToken(userId: number): string {
  return jwt.sign({ uid: userId }, getJwtSecret(), { expiresIn: '30d' });
}

export function setSessionCookie(res: Response, token: string): void {
  const isSecure =
    process.env.COOKIE_SECURE === 'true' ||
    (process.env.APP_URL?.startsWith('https://') ?? false);
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecure,
    maxAge: 30 * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

export function clearSessionCookie(res: Response): void {
  const isSecure =
    process.env.COOKIE_SECURE === 'true' ||
    (process.env.APP_URL?.startsWith('https://') ?? false);
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecure,
    path: '/',
  });
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = req.cookies?.[SESSION_COOKIE_NAME];
  if (!token) {
    res.status(401).json({ error: 'Non authentifié' });
    return;
  }
  try {
    const decoded = jwt.verify(token, getJwtSecret()) as { uid: number };
    const user = db
      .prepare(
        'SELECT id, name, email, role, avatar_color, receive_emails FROM users WHERE id = ?'
      )
      .get(decoded.uid) as AuthUser | undefined;
    if (!user) {
      clearSessionCookie(res);
      res.status(401).json({ error: 'Session invalide' });
      return;
    }
    req.user = user;
    next();
  } catch {
    clearSessionCookie(res);
    res.status(401).json({ error: 'Session expirée' });
  }
}

export function getUserCount(): number {
  const row = db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number };
  return row.c;
}
