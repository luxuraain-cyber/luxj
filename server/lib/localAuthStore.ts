import crypto from 'crypto';

export type LocalRole = 'customer' | 'reseller' | 'supplier' | 'admin' | 'fulfilment_staff';
export type LocalTrack = 'reseller' | 'supplier';
export type LocalApprovalState = 'none' | 'pending' | 'approved' | 'paused' | 'rejected';

export interface StoredLocalUser {
  id: string;
  email: string;
  fullName: string;
  phone: string;
  passwordSalt: string;
  passwordHash: string;
  roles: LocalRole[];
  resellerStatus: LocalApprovalState;
  supplierStatus: LocalApprovalState;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PublicLocalUser {
  id: string;
  email: string;
  roles: LocalRole[];
  resellerStatus: LocalApprovalState;
  supplierStatus: LocalApprovalState;
  profile: {
    id: string;
    email: string;
    full_name: string;
    phone: string;
    avatar_url: null;
    is_active: boolean;
    created_at: string;
    updated_at: string;
  };
}

interface TokenPayload {
  sub: string;
  email: string;
  jti: string;
  iat: number;
  exp: number;
}

interface OAuthStatePayload {
  nonce: string;
  track: LocalTrack;
  iat: number;
  exp: number;
}

const TOKEN_TTL_SECONDS = 60 * 60 * 24;
const OAUTH_STATE_TTL_SECONDS = 60 * 10;
const EXCHANGE_CODE_TTL_MS = 60 * 1000;
const fallbackSigningSecret = crypto.randomBytes(32);

const usersById = new Map<string, StoredLocalUser>();
const userIdByEmail = new Map<string, string>();
const revokedTokenIds = new Set<string>();
const pendingExchangeCodes = new Map<string, {userId: string; expiresAt: number}>();

function getSigningSecret(): Buffer {
  const envSecret = (process.env.AUTH_SESSION_SECRET || '').trim();
  if (envSecret.length >= 16) {
    return crypto.createHash('sha256').update(envSecret).digest();
  }
  return fallbackSigningSecret;
}

function hashPassword(password: string, saltHex?: string): {salt: string; hash: string} {
  const salt = saltHex ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return {salt, hash: derived};
}

function verifyPassword(password: string, salt: string, expectedHashHex: string): boolean {
  if (!salt || !expectedHashHex) return false;
  const actual = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHashHex, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function signToken(user: StoredLocalUser): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const payload: TokenPayload = {
    sub: user.id,
    email: user.email,
    jti: crypto.randomUUID(),
    iat: nowSec,
    exp: nowSec + TOKEN_TTL_SECONDS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${sig}`;
}

export function verifyLocalBearerToken(
  token: string
): {ok: true; user: StoredLocalUser; jti: string} | {ok: false; error: string} {
  const parts = token.split('.');
  if (parts.length !== 2) {
    return {ok: false, error: 'Invalid authentication token format.'};
  }
  const [encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) {
    return {ok: false, error: 'Invalid authentication token.'};
  }

  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encodedPayload)
    .digest('base64url');

  const sigBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return {ok: false, error: 'Invalid authentication signature.'};
  }

  let parsed: TokenPayload;
  try {
    parsed = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as TokenPayload;
  } catch {
    return {ok: false, error: 'Malformed authentication payload.'};
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (!parsed.sub || !parsed.jti || !parsed.exp || parsed.exp < nowSec) {
    return {ok: false, error: 'Authentication session has expired. Please sign in again.'};
  }

  if (revokedTokenIds.has(parsed.jti)) {
    return {ok: false, error: 'Session has been signed out.'};
  }

  const user = usersById.get(parsed.sub);
  if (!user || !user.isActive) {
    return {ok: false, error: 'Account not found or inactive.'};
  }

  return {ok: true, user, jti: parsed.jti};
}

export function revokeLocalToken(jti: string): void {
  revokedTokenIds.add(jti);
}

export function toPublicLocalUser(user: StoredLocalUser): PublicLocalUser {
  return {
    id: user.id,
    email: user.email,
    roles: [...user.roles],
    resellerStatus: user.resellerStatus,
    supplierStatus: user.supplierStatus,
    profile: {
      id: user.id,
      email: user.email,
      full_name: user.fullName,
      phone: user.phone,
      avatar_url: null,
      is_active: user.isActive,
      created_at: user.createdAt,
      updated_at: user.updatedAt,
    },
  };
}

export function createLocalUser(input: {
  email: string;
  password: string;
  fullName: string;
  phone?: string;
  requestedTrack: LocalTrack;
  isBootstrapEmail?: boolean;
}): {ok: true; user: StoredLocalUser; token: string} | {ok: false; status: number; error: string} {
  const cleanEmail = input.email.trim().toLowerCase();
  if (userIdByEmail.has(cleanEmail)) {
    return {
      ok: false,
      status: 409,
      error: 'An account with this email already exists. Please sign in instead.',
    };
  }

  const {salt, hash} = hashPassword(input.password);
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const isBootstrap = Boolean(input.isBootstrapEmail);

  const user: StoredLocalUser = {
    id,
    email: cleanEmail,
    fullName: input.fullName.trim(),
    phone: (input.phone ?? '').trim(),
    passwordSalt: salt,
    passwordHash: hash,
    roles: isBootstrap ? [] : [input.requestedTrack],
    resellerStatus: isBootstrap ? 'none' : input.requestedTrack === 'reseller' ? 'pending' : 'none',
    supplierStatus: isBootstrap ? 'none' : input.requestedTrack === 'supplier' ? 'pending' : 'none',
    isActive: true,
    createdAt: now,
    updatedAt: now,
  };

  usersById.set(id, user);
  userIdByEmail.set(cleanEmail, id);

  return {ok: true, user, token: signToken(user)};
}

export function authenticateLocalUser(
  email: string,
  password: string
): {ok: true; user: StoredLocalUser; token: string} | {ok: false; status: number; error: string} {
  const cleanEmail = email.trim().toLowerCase();
  const userId = userIdByEmail.get(cleanEmail);
  const user = userId ? usersById.get(userId) : undefined;

  if (!user || !verifyPassword(password, user.passwordSalt, user.passwordHash)) {
    return {
      ok: false,
      status: 401,
      error: 'Invalid email address or password.',
    };
  }

  if (!user.isActive) {
    return {
      ok: false,
      status: 403,
      error: 'This account has been deactivated.',
    };
  }

  return {ok: true, user, token: signToken(user)};
}

export function updateLocalUserProfile(
  userId: string,
  updates: {fullName: string; phone: string}
): StoredLocalUser | null {
  const user = usersById.get(userId);
  if (!user) return null;
  user.fullName = updates.fullName.trim();
  user.phone = updates.phone.trim();
  user.updatedAt = new Date().toISOString();
  return user;
}

export function updateLocalUserPassword(
  userId: string,
  currentPassword: string,
  newPassword: string
): {ok: true} | {ok: false; status: number; error: string} {
  const user = usersById.get(userId);
  if (!user) {
    return {ok: false, status: 404, error: 'Account not found.'};
  }
  if (!verifyPassword(currentPassword, user.passwordSalt, user.passwordHash)) {
    return {ok: false, status: 401, error: 'Current password is incorrect.'};
  }
  const {salt, hash} = hashPassword(newPassword);
  user.passwordSalt = salt;
  user.passwordHash = hash;
  user.updatedAt = new Date().toISOString();
  return {ok: true};
}

export function claimLocalBootstrapAdmin(
  userId: string,
  bootstrapEmail: string
): {ok: true; message: string} | {ok: false; status: number; error: string} {
  const user = usersById.get(userId);
  if (!user) {
    return {ok: false, status: 404, error: 'Account not found.'};
  }
  if (user.email.toLowerCase() !== bootstrapEmail.toLowerCase()) {
    return {
      ok: false,
      status: 403,
      error: 'This account is not authorized for initial Owner Admin setup.',
    };
  }

  const anyAdminExists = Array.from(usersById.values()).some((u) => u.roles.includes('admin'));
  if (anyAdminExists) {
    return {
      ok: false,
      status: 409,
      error: 'An Owner Admin account is already configured. One-time bootstrap is locked.',
    };
  }

  user.roles = Array.from(new Set<LocalRole>([...user.roles, 'admin']));
  user.updatedAt = new Date().toISOString();

  return {
    ok: true,
    message: 'Owner Admin access activated. One-time bootstrap is now permanently locked.',
  };
}

export function getLocalUserById(userId: string): StoredLocalUser | undefined {
  return usersById.get(userId);
}

export function createOAuthStateToken(track: LocalTrack): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const payload: OAuthStatePayload = {
    nonce: crypto.randomUUID(),
    track,
    iat: nowSec,
    exp: nowSec + OAUTH_STATE_TTL_SECONDS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyOAuthStateToken(
  state: string
): {ok: true; track: LocalTrack} | {ok: false; error: string} {
  const parts = state.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return {ok: false, error: 'Invalid OAuth state parameter.'};
  }
  const [encoded, providedSig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return {ok: false, error: 'OAuth state verification failed.'};
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as OAuthStatePayload;
    const nowSec = Math.floor(Date.now() / 1000);
    if (!parsed.exp || parsed.exp < nowSec) {
      return {ok: false, error: 'Google sign-in request expired. Please try again.'};
    }
    const track: LocalTrack = parsed.track === 'supplier' ? 'supplier' : 'reseller';
    return {ok: true, track};
  } catch {
    return {ok: false, error: 'Malformed OAuth state payload.'};
  }
}

export function upsertGoogleLocalUser(input: {
  email: string;
  fullName: string;
  requestedTrack: LocalTrack;
  isBootstrapEmail?: boolean;
}): {ok: true; user: StoredLocalUser; isNew: boolean} | {ok: false; status: number; error: string} {
  const cleanEmail = input.email.trim().toLowerCase();
  const existingId = userIdByEmail.get(cleanEmail);
  const existing = existingId ? usersById.get(existingId) : undefined;

  if (existing) {
    if (!existing.isActive) {
      return {ok: false, status: 403, error: 'This account has been deactivated.'};
    }
    if (!existing.fullName && input.fullName.trim()) {
      existing.fullName = input.fullName.trim();
      existing.updatedAt = new Date().toISOString();
    }
    return {ok: true, user: existing, isNew: false};
  }

  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const isBootstrap = Boolean(input.isBootstrapEmail);

  const user: StoredLocalUser = {
    id,
    email: cleanEmail,
    fullName: input.fullName.trim() || cleanEmail.split('@')[0],
    phone: '',
    passwordSalt: '',
    passwordHash: '',
    roles: isBootstrap ? [] : [input.requestedTrack],
    resellerStatus: isBootstrap ? 'none' : input.requestedTrack === 'reseller' ? 'pending' : 'none',
    supplierStatus: isBootstrap ? 'none' : input.requestedTrack === 'supplier' ? 'pending' : 'none',
    isActive: true,
    createdAt: now,
    updatedAt: now,
  };

  usersById.set(id, user);
  userIdByEmail.set(cleanEmail, id);
  return {ok: true, user, isNew: true};
}

export function createOneTimeExchangeCode(userId: string): string {
  const now = Date.now();
  for (const [k, entry] of pendingExchangeCodes.entries()) {
    if (entry.expiresAt < now) {
      pendingExchangeCodes.delete(k);
    }
  }
  const code = crypto.randomBytes(32).toString('hex');
  pendingExchangeCodes.set(code, {userId, expiresAt: now + EXCHANGE_CODE_TTL_MS});
  return code;
}

export function consumeOneTimeExchangeCode(
  code: string
): {ok: true; user: StoredLocalUser; token: string} | {ok: false; status: number; error: string} {
  const entry = pendingExchangeCodes.get(code);
  pendingExchangeCodes.delete(code);
  if (!entry || entry.expiresAt < Date.now()) {
    return {ok: false, status: 401, error: 'Google sign-in code expired. Please try again.'};
  }
  const user = usersById.get(entry.userId);
  if (!user || !user.isActive) {
    return {ok: false, status: 404, error: 'Account not found or inactive.'};
  }
  return {ok: true, user, token: signToken(user)};
}
