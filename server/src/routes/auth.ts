import { Router } from 'express';
import { z } from 'zod';
import { db, getSetting, setSetting } from '../db.js';
import {
  clearSessionCookie,
  getJwtSecret,
  getUserCount,
  hashPassword,
  requireAuth,
  SESSION_COOKIE_NAME,
  setSessionCookie,
  signSessionToken,
  verifyPassword,
  type AuthUser,
} from '../auth.js';
import jwt from 'jsonwebtoken';

const router = Router();

// Simple in-memory login rate limiter (max 15 attempts / 15 min per IP)
const loginAttempts = new Map<string, { count: number; resetAt: number }>();

function checkLoginRateLimit(ip: string): boolean {
  const now = Date.now();
  // Evict expired entries & hard-cap map size to prevent memory exhaustion
  if (loginAttempts.size > 200) {
    for (const [k, v] of loginAttempts) {
      if (v.resetAt < now) loginAttempts.delete(k);
    }
    if (loginAttempts.size > 2000) {
      const oldestKey = loginAttempts.keys().next().value;
      if (oldestKey !== undefined) loginAttempts.delete(oldestKey);
    }
  }
  const entry = loginAttempts.get(ip);
  if (!entry || entry.resetAt < now) {
    loginAttempts.set(ip, { count: 1, resetAt: now + 15 * 60 * 1000 });
    return true;
  }
  if (entry.count >= 15) return false;
  entry.count += 1;
  return true;
}

router.get('/status', (req, res) => {
  const needsSetup = getUserCount() === 0;
  const householdName = getSetting('household_name', 'Chez Ben');
  const token = req.cookies?.[SESSION_COOKIE_NAME];
  let user: AuthUser | null = null;

  if (token && !needsSetup) {
    try {
      const secret = getJwtSecret();
      if (secret) {
        const decoded = jwt.verify(token, secret) as { uid: number };
        const found = db
          .prepare(
            'SELECT id, name, email, role, avatar_color, receive_emails FROM users WHERE id = ?'
          )
          .get(decoded.uid) as AuthUser | undefined;
        if (found) user = found;
      }
    } catch {
      user = null;
    }
  }

  res.json({ needsSetup, user, householdName });
});

const setupSchema = z.object({
  householdName: z.string().trim().min(1).max(60).optional(),
  primaryUser: z.object({
    name: z.string().trim().min(1, 'Le prénom est requis').max(50),
    email: z.string().trim().email('Adresse email invalide').toLowerCase(),
    password: z.string().min(6, '6 caractères minimum').max(120),
    avatarColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  }),
  partnerUser: z
    .object({
      name: z.string().trim().min(1).max(50),
      email: z.string().trim().email('Adresse email conjoint(e) invalide').toLowerCase(),
      password: z.string().min(6, '6 caractères minimum').max(120),
      avatarColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    })
    .optional()
    .nullable(),
});

router.post('/setup', async (req, res) => {
  try {
    if (getUserCount() > 0) {
      res.status(409).json({ error: 'L’application est déjà configurée.' });
      return;
    }

    const parsed = setupSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Données invalides' });
      return;
    }

    const { householdName, primaryUser, partnerUser } = parsed.data;
    if (partnerUser && partnerUser.email === primaryUser.email) {
      res.status(400).json({ error: 'Les deux comptes doivent avoir des emails différents.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const primaryHash = await hashPassword(primaryUser.password);
    const partnerHash = partnerUser ? await hashPassword(partnerUser.password) : null;

    let primaryId = 0;
    const setupTx = db.transaction(() => {
      // Re-check inside transaction to eliminate TOCTOU race
      if (getUserCount() > 0) {
        return false;
      }
      if (householdName) {
        setSetting('household_name', householdName);
      }
      const insertUser = db.prepare(`
        INSERT INTO users (name, email, password_hash, role, avatar_color, receive_emails, created_at)
        VALUES (?, ?, ?, ?, ?, 1, ?)
      `);
      const primaryInfo = insertUser.run(
        primaryUser.name,
        primaryUser.email,
        primaryHash,
        'admin',
        primaryUser.avatarColor || '#3D7A5E',
        nowIso
      );
      primaryId = Number(primaryInfo.lastInsertRowid);

      if (partnerUser && partnerHash) {
        insertUser.run(
          partnerUser.name,
          partnerUser.email,
          partnerHash,
          'admin',
          partnerUser.avatarColor || '#D97742',
          nowIso
        );
      }
      return true;
    });

    const created = setupTx();
    if (!created) {
      res.status(409).json({ error: 'L’application est déjà configurée.' });
      return;
    }

    const createdUser = db
      .prepare('SELECT id, name, email, role, avatar_color, receive_emails FROM users WHERE id = ?')
      .get(primaryId) as AuthUser;

    const token = signSessionToken(createdUser.id);
    setSessionCookie(res, token);

    res.status(201).json({ user: createdUser });
  } catch (err) {
    console.error('[Auth /setup]', err);
    res.status(500).json({ error: 'Impossible de finaliser la configuration.' });
  }
});

const loginSchema = z.object({
  email: z.string().trim().email('Email invalide').toLowerCase(),
  password: z.string().min(1, 'Mot de passe requis'),
});

router.post('/login', async (req, res) => {
  try {
    const ip = req.ip || 'unknown';
    if (!checkLoginRateLimit(ip)) {
      res.status(429).json({ error: 'Trop de tentatives. Réessaie dans quelques minutes.' });
      return;
    }

    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Identifiants invalides.' });
      return;
    }

    const row = db
      .prepare('SELECT * FROM users WHERE LOWER(email) = ?')
      .get(parsed.data.email) as (AuthUser & { password_hash: string }) | undefined;

    if (!row || !(await verifyPassword(parsed.data.password, row.password_hash))) {
      res.status(401).json({ error: 'Email ou mot de passe incorrect.' });
      return;
    }

    const token = signSessionToken(row.id);
    setSessionCookie(res, token);

    const user: AuthUser = {
      id: row.id,
      name: row.name,
      email: row.email,
      role: row.role,
      avatar_color: row.avatar_color,
      receive_emails: row.receive_emails,
    };
    res.json({ user });
  } catch (err) {
    console.error('[Auth /login]', err);
    res.status(500).json({ error: 'Erreur lors de la connexion.' });
  }
});

router.post('/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

router.get('/users', requireAuth, (_req, res) => {
  const users = db
    .prepare(
      'SELECT id, name, email, role, avatar_color, receive_emails, created_at FROM users ORDER BY id ASC'
    )
    .all();
  res.json({ users });
});

const createUserSchema = z.object({
  name: z.string().trim().min(1).max(50),
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(6).max(120),
  avatarColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  receiveEmails: z.boolean().optional(),
});

router.post('/users', requireAuth, async (req, res) => {
  try {
    const parsed = createUserSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Données invalides' });
      return;
    }
    const existing = db
      .prepare('SELECT id FROM users WHERE LOWER(email) = ?')
      .get(parsed.data.email);
    if (existing) {
      res.status(409).json({ error: 'Un compte existe déjà avec cet email.' });
      return;
    }
    const hash = await hashPassword(parsed.data.password);
    const info = db
      .prepare(
        `INSERT INTO users (name, email, password_hash, role, avatar_color, receive_emails, created_at)
         VALUES (?, ?, ?, 'admin', ?, ?, ?)`
      )
      .run(
        parsed.data.name,
        parsed.data.email,
        hash,
        parsed.data.avatarColor || '#D97742',
        parsed.data.receiveEmails === false ? 0 : 1,
        new Date().toISOString()
      );
    const user = db
      .prepare(
        'SELECT id, name, email, role, avatar_color, receive_emails, created_at FROM users WHERE id = ?'
      )
      .get(info.lastInsertRowid);
    res.status(201).json({ user });
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'SQLITE_CONSTRAINT_UNIQUE') {
      res.status(409).json({ error: 'Un compte existe déjà avec cet email.' });
      return;
    }
    console.error('[Auth POST /users]', err);
    res.status(500).json({ error: 'Erreur lors de la création du compte.' });
  }
});

const updateUserSchema = z.object({
  name: z.string().trim().min(1).max(50).optional(),
  email: z.string().trim().email().toLowerCase().optional(),
  password: z.string().min(6).max(120).optional(),
  avatarColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  receiveEmails: z.boolean().optional(),
});

router.patch('/users/:id', requireAuth, async (req, res) => {
  try {
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId)) {
      res.status(400).json({ error: 'ID utilisateur invalide' });
      return;
    }
    const parsed = updateUserSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Données invalides' });
      return;
    }

    const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId) as
      | (AuthUser & { password_hash: string })
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Utilisateur introuvable' });
      return;
    }

    if (parsed.data.email && parsed.data.email !== existing.email.toLowerCase()) {
      const dup = db
        .prepare('SELECT id FROM users WHERE LOWER(email) = ? AND id != ?')
        .get(parsed.data.email, targetId);
      if (dup) {
        res.status(409).json({ error: 'Cet email est déjà utilisé.' });
        return;
      }
    }

    const newHash = parsed.data.password
      ? await hashPassword(parsed.data.password)
      : existing.password_hash;

    db.prepare(
      `UPDATE users
       SET name = ?, email = ?, password_hash = ?, avatar_color = ?, receive_emails = ?
       WHERE id = ?`
    ).run(
      parsed.data.name ?? existing.name,
      parsed.data.email ?? existing.email,
      newHash,
      parsed.data.avatarColor ?? existing.avatar_color,
      parsed.data.receiveEmails !== undefined
        ? parsed.data.receiveEmails
          ? 1
          : 0
        : existing.receive_emails,
      targetId
    );

    const updated = db
      .prepare(
        'SELECT id, name, email, role, avatar_color, receive_emails, created_at FROM users WHERE id = ?'
      )
      .get(targetId);
    res.json({ user: updated });
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'SQLITE_CONSTRAINT_UNIQUE') {
      res.status(409).json({ error: 'Cet email est déjà utilisé.' });
      return;
    }
    console.error('[Auth PATCH /users/:id]', err);
    res.status(500).json({ error: 'Erreur lors de la mise à jour du profil.' });
  }
});

router.delete('/users/:id', requireAuth, (req, res) => {
  const targetId = Number(req.params.id);
  if (getUserCount() <= 1) {
    res.status(400).json({ error: 'Impossible de supprimer le dernier compte du foyer.' });
    return;
  }
  if (targetId === req.user?.id) {
    res.status(400).json({ error: 'Tu ne peux pas supprimer ton propre compte connecté.' });
    return;
  }
  const result = db.prepare('DELETE FROM users WHERE id = ?').run(targetId);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Utilisateur introuvable' });
    return;
  }
  res.json({ ok: true });
});

export default router;
