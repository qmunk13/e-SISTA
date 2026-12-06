import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';

interface AdminSession {
  token: string;
  createdAt: number;
  expiresAt: number;
}

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const sessions = new Map<string, AdminSession>();

export interface SheetAdminUser {
  userId: string;
  username: string;
  email: string;
  nama: string;
  roleId: string;
  password: string;
}

let claimedAdminHash = '';
let sheetAdminUsers: SheetAdminUser[] = [];
let authPersistHook: (() => void) | null = null;

export function registerAuthPersistHook(fn: () => void): void {
  authPersistHook = fn;
}

export function setSheetAdminUsers(users: SheetAdminUser[]): void {
  sheetAdminUsers = Array.isArray(users) ? users.filter((u) => Boolean(u.password)) : [];
}

export function getSheetAdminCount(): number {
  return sheetAdminUsers.length;
}

export function setClaimedAdminHashFromStore(hash: string): void {
  if (hash && hash.includes(':') && !claimedAdminHash) {
    claimedAdminHash = hash;
  }
}

export function getClaimedAdminHash(): string {
  return claimedAdminHash;
}

export function exportAuthSessions(): AdminSession[] {
  const now = Date.now();
  return Array.from(sessions.values()).filter((s) => s.expiresAt > now);
}

export function restoreAuthSessions(list: AdminSession[] | undefined): void {
  if (!Array.isArray(list)) return;
  const now = Date.now();
  for (const s of list) {
    if (s?.token && typeof s.expiresAt === 'number' && s.expiresAt > now && !sessions.has(s.token)) {
      sessions.set(s.token, s);
    }
  }
}

function getEnvAdminPasscode(): string {
  return (process.env.ADMIN_PASSCODE ?? '').trim();
}

export function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPasswordScrypt(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function timingSafeComparePlain(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function getAdminAuthStatus(): {
  configured: boolean;
  source: 'sheet_users' | 'env' | 'claimed' | 'none';
  sheetAdminCount: number;
} {
  if (sheetAdminUsers.length > 0) {
    return { configured: true, source: 'sheet_users', sheetAdminCount: sheetAdminUsers.length };
  }
  if (getEnvAdminPasscode().length > 0) {
    return { configured: true, source: 'env', sheetAdminCount: 0 };
  }
  if (claimedAdminHash.length > 0) {
    return { configured: true, source: 'claimed', sheetAdminCount: 0 };
  }
  return { configured: false, source: 'none', sheetAdminCount: 0 };
}

export function createSessionToken(): string {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  sessions.set(token, {
    token,
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
  });
  authPersistHook?.();
  return token;
}

export function verifyBearerToken(authHeader: string | undefined): boolean {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return false;
  const sess = sessions.get(token);
  if (!sess) return false;
  if (Date.now() > sess.expiresAt) {
    sessions.delete(token);
    return false;
  }
  return true;
}

export function revokeBearerToken(authHeader: string | undefined): void {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return;
  const token = authHeader.slice('Bearer '.length).trim();
  if (token) {
    sessions.delete(token);
    authPersistHook?.();
  }
}

export function claimInitialAdminPassword(password: string): { hash: string; token: string } {
  const clean = password.trim();
  if (clean.length < 6) {
    throw new Error('Kata sandi admin minimal 6 karakter.');
  }
  const status = getAdminAuthStatus();
  if (status.configured) {
    throw new Error('Kata sandi admin sudah dikonfigurasi. Silakan masuk menggunakan kata sandi tersebut.');
  }
  claimedAdminHash = hashPasswordScrypt(clean);
  const token = createSessionToken();
  return { hash: claimedAdminHash, token };
}

export function authenticateAdminPassword(password: string, usernameOrEmail?: string): string {
  const clean = password.trim();
  const identifier = (usernameOrEmail ?? '').trim().toLowerCase();
  if (!clean) {
    throw new Error('Kata sandi wajib diisi.');
  }

  // 1. Check active Admin rows from Google Spreadsheet USERS tab (e.g., RoleID RL-001 / superadmin)
  if (sheetAdminUsers.length > 0) {
    const candidates = identifier
      ? sheetAdminUsers.filter(
          (u) =>
            u.username.toLowerCase() === identifier ||
            u.email.toLowerCase() === identifier ||
            u.userId.toLowerCase() === identifier
        )
      : sheetAdminUsers;

    let matched = false;
    for (const candidate of candidates) {
      if (timingSafeComparePlain(clean, candidate.password)) {
        matched = true;
      }
    }
    if (matched) {
      return createSessionToken();
    }
    // If an explicit username was entered and failed against sheet USERS, reject directly unless env/claimed fallback applies without username
    if (identifier) {
      throw new Error('Username/Email atau kata sandi admin tidak sesuai dengan data pada sheet USERS.');
    }
  }

  // 2. Check server-side ADMIN_PASSCODE env fallback
  const envPass = getEnvAdminPasscode();
  if (envPass.length > 0 && !identifier) {
    if (timingSafeComparePlain(clean, envPass)) {
      return createSessionToken();
    }
  }

  // 3. Check claimedAdminHash fallback
  if (claimedAdminHash.length > 0 && !identifier) {
    if (verifyPasswordScrypt(clean, claimedAdminHash)) {
      return createSessionToken();
    }
  }

  if (sheetAdminUsers.length > 0) {
    throw new Error('Kata sandi admin tidak sesuai dengan data akun Admin pada sheet USERS.');
  }
  if (envPass.length > 0 || claimedAdminHash.length > 0) {
    throw new Error('Kata sandi admin tidak sesuai.');
  }
  throw new Error('Kata sandi admin belum tersedia. Pastikan tab USERS memiliki akun Admin atau buat kata sandi awal.');
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!verifyBearerToken(req.headers.authorization)) {
    res.status(401).json({ error: 'Sesi admin tidak valid atau sudah kedaluwarsa. Silakan login kembali.' });
    return;
  }
  next();
}
