import { createHash, randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import type { Pool, PoolClient } from 'pg';
import type { PublicUser, UserRole } from '../src/types';
import { recordAudit } from './audit';
import { MfaError, MfaService } from './mfa-service';

const SESSION_COOKIE = 'factufacile_session';
const SESSION_DURATION_SECONDS = 7 * 24 * 60 * 60;
const companyId = 'default';

const deriveKey = (password: string, salt: Buffer, keyLength: number, options: { N: number; r: number; p: number }) => new Promise<Buffer>((resolve, reject) => {
  scryptCallback(password, salt, keyLength, options, (error, key) => {
    if (error) reject(error);
    else resolve(key);
  });
});

type MemoryUser = PublicUser & { passwordHash: string };
type SessionRecord = { tokenHash: string; userId: string; csrfToken: string; expiresAt: Date };
type UserInput = { name: string; email: string; password: string; role: UserRole };

export interface AuthRequest extends Request {
  authUser?: PublicUser;
  authSession?: SessionRecord;
}

export class AuthError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const safeEqual = (left: string, right: string) => {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
};

const normalizeEmail = (value: string) => value.trim().toLowerCase();
const requestActor = (req: Request) => (req as AuthRequest).authUser?.id ?? 'system';
const dateTime = (value: unknown) => value ? new Date(String(value)).toISOString() : undefined;

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export const hashPassword = async (password: string) => {
  const salt = randomBytes(16);
  const derived = await deriveKey(password, salt, 64, { N: 16384, r: 8, p: 1 }) as Buffer;
  return ['scrypt', '16384', '8', '1', salt.toString('base64url'), derived.toString('base64url')].join('$');
};

export const verifyPassword = async (password: string, encoded: string) => {
  const parts = encoded.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const salt = Buffer.from(parts[4], 'base64url');
  const expected = Buffer.from(parts[5], 'base64url');
  const actual = await deriveKey(password, salt, expected.length, { N: Number(parts[1]), r: Number(parts[2]), p: Number(parts[3]) }) as Buffer;
  return expected.length === actual.length && timingSafeEqual(expected, actual);
};

export const validateCredentials = (name: string, email: string, password: string) => {
  if (!name.trim()) return 'Le nom est requis.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(email))) return 'Adresse e-mail invalide.';
  if (password.length < 12 || password.length > 128) return 'Le mot de passe doit contenir entre 12 et 128 caractères.';
  return '';
};

export const readSessionToken = (req: Request) => {
  const cookies = req.headers.cookie?.split(';') ?? [];
  for (const cookie of cookies) {
    const [name, ...value] = cookie.trim().split('=');
    if (name === SESSION_COOKIE) return value.join('=');
  }
  return '';
};

const secureCookie = (req: Request) => process.env.COOKIE_SECURE === 'true' || req.secure || req.headers['x-forwarded-proto'] === 'https';

export const setSessionCookie = (req: Request, res: Response, token: string) => {
  const parts = [`${SESSION_COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${SESSION_DURATION_SECONDS}`];
  if (secureCookie(req)) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
};

export const clearSessionCookie = (req: Request, res: Response) => {
  const parts = [`${SESSION_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (secureCookie(req)) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
};

const publicUser = (row: Record<string, any>): PublicUser => ({
  id: row.id,
  name: row.name,
  email: row.email,
  role: row.role,
  active: row.active,
  createdAt: dateTime(row.created_at ?? row.createdAt),
});

export class AuthService {
  private memoryUsers: MemoryUser[] = [];
  private memorySessions = new Map<string, SessionRecord>();
  private attempts = new Map<string, { count: number; resetAt: number }>();
  private setupInProgress = false;
  private mfa: MfaService;

  constructor(private pool: Pool | null, public readonly required: boolean) {
    this.mfa = new MfaService(pool, hashPassword, verifyPassword);
  }

  async countUsers() {
    if (!this.pool) return this.memoryUsers.length;
    const result = await this.pool.query('SELECT COUNT(*)::int AS count FROM users WHERE company_id = $1', [companyId]);
    return Number(result.rows[0].count);
  }

  private async insertUser(input: UserInput, db: Pool | PoolClient | null = this.pool): Promise<PublicUser> {
    const id = randomUUID();
    const email = normalizeEmail(input.email);
    const passwordHash = await hashPassword(input.password);
    if (!db) {
      const user: MemoryUser = { id, name: input.name.trim(), email, passwordHash, role: input.role, active: true, createdAt: new Date().toISOString() };
      this.memoryUsers.push(user);
      return publicUser(user);
    }
    try {
      const result = await db.query('INSERT INTO users (id, company_id, name, email, password_hash, role) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, name, email, role, active, created_at', [id, companyId, input.name.trim(), email, passwordHash, input.role]);
      return publicUser(result.rows[0]);
    } catch (error) {
      if ((error as { code?: string }).code === '23505') throw new AuthError(409, 'Un compte utilise déjà cette adresse e-mail.');
      throw error;
    }
  }

  async createFirstOwner(input: UserInput) {
    if (!this.pool) {
      if (this.setupInProgress || this.memoryUsers.length > 0) throw new AuthError(409, 'Le compte propriétaire est déjà configuré.');
      this.setupInProgress = true;
      try {
        return await this.insertUser(input, null);
      } finally {
        this.setupInProgress = false;
      }
    }
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(727272)');
      const current = await client.query('SELECT COUNT(*)::int AS count FROM users WHERE company_id = $1', [companyId]);
      if (Number(current.rows[0].count) > 0) throw new AuthError(409, 'Le compte propriétaire est déjà configuré.');
      const user = await this.insertUser(input, client);
      await recordAudit(client, { actor: user.id, action: 'owner_setup', entityType: 'user', entityId: user.id, payload: { role: user.role } });
      await client.query('COMMIT');
      return user;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  private async findAuthUser(email: string) {
    const normalized = normalizeEmail(email);
    if (!this.pool) return this.memoryUsers.find((user) => user.email === normalized);
    const result = await this.pool.query('SELECT * FROM users WHERE company_id = $1 AND email = $2 LIMIT 1', [companyId, normalized]);
    return result.rows[0] as (Record<string, any> & { password_hash: string }) | undefined;
  }

  async verifyLogin(email: string, password: string) {
    const user = await this.findAuthUser(email);
    if (!user || !user.active) return null;
    const encoded = 'passwordHash' in user ? user.passwordHash : user.password_hash;
    if (!await verifyPassword(password, encoded)) return null;
    return publicUser(user);
  }

  async listUsers() {
    if (!this.pool) return this.memoryUsers.map((user) => publicUser(user));
    const result = await this.pool.query('SELECT id, name, email, role, active, created_at FROM users WHERE company_id = $1 ORDER BY created_at', [companyId]);
    return result.rows.map(publicUser);
  }

  async createUser(input: UserInput, actor = 'system') {
    if (!this.pool) return this.insertUser(input, null);
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const user = await this.insertUser(input, client);
      await recordAudit(client, { actor, action: 'user_create', entityType: 'user', entityId: user.id, payload: { role: user.role } });
      await client.query('COMMIT');
      return user;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async updateUser(id: string, input: { name: string; email: string; role: UserRole; active: boolean }, actor = 'system') {
    const users = await this.listUsers();
    const current = users.find((user) => user.id === id);
    if (!current) throw new AuthError(404, 'Utilisateur introuvable.');
    const activeOwners = users.filter((user) => user.role === 'owner' && user.active);
    if (current.role === 'owner' && activeOwners.length === 1 && (input.role !== 'owner' || !input.active)) throw new AuthError(409, 'Le dernier propriétaire ne peut pas être rétrogradé ou désactivé.');
    const email = normalizeEmail(input.email);
    if (!this.pool) {
      const index = this.memoryUsers.findIndex((user) => user.id === id);
      this.memoryUsers[index] = { ...this.memoryUsers[index], name: input.name.trim(), email, role: input.role, active: input.active };
      return publicUser(this.memoryUsers[index]);
    }
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await client.query('UPDATE users SET name = $1, email = $2, role = $3, active = $4, updated_at = now() WHERE id = $5 AND company_id = $6 RETURNING id, name, email, role, active, created_at', [input.name.trim(), email, input.role, input.active, id, companyId]);
      const user = publicUser(result.rows[0]);
      await recordAudit(client, { actor, action: 'user_update', entityType: 'user', entityId: id, payload: { role: user.role, active: user.active } });
      await client.query('COMMIT');
      return user;
    } catch (error) {
      await client.query('ROLLBACK');
      if ((error as { code?: string }).code === '23505') throw new AuthError(409, 'Un compte utilise déjà cette adresse e-mail.');
      throw error;
    } finally {
      client.release();
    }
  }

  private async createSession(userId: string) {
    const token = randomBytes(32).toString('base64url');
    const csrfToken = randomBytes(24).toString('base64url');
    const tokenHash = hashToken(token);
    const expiresAt = new Date(Date.now() + SESSION_DURATION_SECONDS * 1000);
    if (!this.pool) {
      this.memorySessions.set(tokenHash, { tokenHash, userId, csrfToken, expiresAt });
    } else {
      await this.pool.query('DELETE FROM sessions WHERE expires_at <= now()');
      await this.pool.query('INSERT INTO sessions (token_hash, user_id, csrf_token, expires_at) VALUES ($1, $2, $3, $4)', [tokenHash, userId, csrfToken, expiresAt]);
    }
    return { token, csrfToken };
  }

  private async findSession(token: string) {
    if (!token) return null;
    const tokenHash = hashToken(token);
    if (!this.pool) {
      const session = this.memorySessions.get(tokenHash);
      if (!session || session.expiresAt.getTime() <= Date.now()) return null;
      const user = this.memoryUsers.find((current) => current.id === session.userId && current.active);
      return user ? { session, user: publicUser(user) } : null;
    }
    const result = await this.pool.query('SELECT s.token_hash, s.user_id, s.csrf_token, s.expires_at, u.id, u.name, u.email, u.role, u.active, u.created_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.expires_at > now() AND u.active = true', [tokenHash]);
    const row = result.rows[0];
    if (!row) return null;
    return {
      session: { tokenHash: row.token_hash, userId: row.user_id, csrfToken: row.csrf_token, expiresAt: new Date(row.expires_at) },
      user: publicUser(row),
    };
  }

  async deleteSession(token: string) {
    const tokenHash = hashToken(token);
    if (!this.pool) this.memorySessions.delete(tokenHash);
    else await this.pool.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
  }

  private rateLimit(key: string) {
    const now = Date.now();
    const current = this.attempts.get(key);
    if (!current || current.resetAt <= now) {
      this.attempts.set(key, { count: 1, resetAt: now + 15 * 60 * 1000 });
      return;
    }
    if (current.count >= 5) throw new AuthError(429, 'Trop de tentatives. Réessayez dans quelques minutes.');
    current.count += 1;
  }

  private clearRateLimit(key: string) {
    this.attempts.delete(key);
  }

  optional = async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const result = await this.findSession(readSessionToken(req));
      if (result) {
        (req as AuthRequest).authUser = result.user;
        (req as AuthRequest).authSession = result.session;
      }
      next();
    } catch (error) {
      next(error);
    }
  };

  requireAuth = (req: Request, res: Response, next: NextFunction) => {
    const publicPath = ['/auth/status', '/auth/login', '/auth/setup', '/health'].includes(req.path) || (req.path === '/auth/mfa' && req.method === 'POST');
    if (!this.required || publicPath) return next();
    const request = req as AuthRequest;
    if (!request.authUser || !request.authSession) return res.status(401).json({ error: 'Authentification requise.' });
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      if (request.authUser.role === 'readonly' && req.path !== '/auth/logout') return res.status(403).json({ error: 'Ce compte est en lecture seule.' });
      if (!safeEqual(req.header('X-CSRF-Token') ?? '', request.authSession.csrfToken)) return res.status(403).json({ error: 'Jeton CSRF absent ou invalide.' });
    }
    next();
  };

  requireOwner = (req: Request, res: Response, next: NextFunction) => {
    if (!this.required) return res.status(503).json({ error: 'Cette fonction nécessite PostgreSQL et l’authentification.' });
    if ((req as AuthRequest).authUser?.role !== 'owner') return res.status(403).json({ error: 'Droits propriétaire requis.' });
    next();
  };

  router() {
    const router = Router();
    const handle = (handler: (req: Request, res: Response) => Promise<void>) => async (req: Request, res: Response, next: NextFunction) => {
      try {
        await handler(req, res);
      } catch (error) {
        if (error instanceof AuthError || error instanceof MfaError) return res.status(error.status).json({ error: error.message });
        next(error);
      }
    };

    router.use('/auth/mfa', (_req, res, next) => {
      res.setHeader('Cache-Control', 'no-store');
      next();
    });

    router.get('/auth/status', handle(async (req, res) => {
      const request = req as AuthRequest;
      res.json({
        required: this.required,
        setupRequired: this.required && await this.countUsers() === 0,
        authenticated: this.required ? Boolean(request.authUser) : true,
        user: request.authUser ?? null,
        csrfToken: request.authSession?.csrfToken ?? null,
      });
    }));

    router.post('/auth/setup', handle(async (req, res) => {
      if (!this.required) throw new AuthError(404, 'Route introuvable.');
      this.rateLimit(`setup:${req.ip}`);
      const { name = '', email = '', password = '' } = req.body as { name?: string; email?: string; password?: string };
      const validationError = validateCredentials(name, email, password);
      if (validationError) throw new AuthError(400, validationError);
      const user = await this.createFirstOwner({ name, email, password, role: 'owner' });
      const session = await this.createSession(user.id);
      setSessionCookie(req, res, session.token);
      res.status(201).json({ user, csrfToken: session.csrfToken });
    }));

    router.post('/auth/login', handle(async (req, res) => {
      if (!this.required) throw new AuthError(404, 'Route introuvable.');
      const key = `login:${req.ip}`;
      this.rateLimit(key);
      const { email = '', password = '' } = req.body as { email?: string; password?: string };
      const user = await this.verifyLogin(email, password);
      if (!user) {
        if (this.pool) await recordAudit(this.pool, { actor: 'anonymous', action: 'login_failed', entityType: 'auth', entityId: 'login' });
        throw new AuthError(401, 'E-mail ou mot de passe incorrect.');
      }
      this.clearRateLimit(key);
      const challenge = await this.mfa.beginLogin(user);
      if (challenge.required) {
        res.setHeader('Cache-Control', 'no-store');
        res.json({ mfaRequired: true, mfaToken: challenge.token });
        return;
      }
      const session = await this.createSession(user.id);
      if (this.pool) await recordAudit(this.pool, { actor: user.id, action: 'login', entityType: 'auth', entityId: user.id });
      setSessionCookie(req, res, session.token);
      res.json({ user, csrfToken: session.csrfToken });
    }));

    router.get('/auth/mfa/status', this.requireOwner, handle(async (req, res) => {
      res.json(await this.mfa.status(requestActor(req)));
    }));

    router.post('/auth/mfa/setup', this.requireOwner, handle(async (req, res) => {
      res.json(await this.mfa.startEnrollment(requestActor(req)));
    }));

    router.post('/auth/mfa/enable', this.requireOwner, handle(async (req, res) => {
      const key = `mfa-enable:${req.ip}`;
      this.rateLimit(key);
      const { code = '' } = req.body as { code?: string };
      const recoveryCodes = await this.mfa.confirmEnrollment(requestActor(req), code, hashToken(readSessionToken(req)));
      this.clearRateLimit(key);
      res.json({ recoveryCodes });
    }));

    router.delete('/auth/mfa', this.requireOwner, handle(async (req, res) => {
      const key = `mfa-disable:${req.ip}`;
      this.rateLimit(key);
      const { code = '' } = req.body as { code?: string };
      await this.mfa.disable(requestActor(req), code, hashToken(readSessionToken(req)));
      this.clearRateLimit(key);
      res.status(204).end();
    }));

    router.post('/auth/mfa', handle(async (req, res) => {
      const key = `mfa-login:${req.ip}`;
      this.rateLimit(key);
      const { mfaToken = '', code = '' } = req.body as { mfaToken?: string; code?: string };
      if (!mfaToken || !code) throw new AuthError(400, 'Jeton et code MFA requis.');
      const user = await this.mfa.completeLogin(mfaToken, code);
      const session = await this.createSession(user.id);
      if (this.pool) await recordAudit(this.pool, { actor: user.id, action: 'login', entityType: 'auth', entityId: user.id, payload: { mfa: true } });
      this.clearRateLimit(key);
      setSessionCookie(req, res, session.token);
      res.json({ user, csrfToken: session.csrfToken });
    }));

    router.post('/auth/logout', handle(async (req, res) => {
      const actor = (req as AuthRequest).authUser;
      if (this.pool && actor) await recordAudit(this.pool, { actor: actor.id, action: 'logout', entityType: 'auth', entityId: actor.id });
      await this.deleteSession(readSessionToken(req));
      clearSessionCookie(req, res);
      res.status(204).end();
    }));

    router.get('/users', this.requireOwner, handle(async (_req, res) => {
      res.json(await this.listUsers());
    }));

    router.post('/users', this.requireOwner, handle(async (req, res) => {
      const { name = '', email = '', password = '', role = 'member' } = req.body as { name?: string; email?: string; password?: string; role?: UserRole };
      const validationError = validateCredentials(name, email, password);
      if (validationError) throw new AuthError(400, validationError);
      if (!['member', 'readonly'].includes(role)) throw new AuthError(400, 'Rôle invalide.');
      res.status(201).json(await this.createUser({ name, email, password, role }, requestActor(req)));
    }));

    router.put('/users/:id', this.requireOwner, handle(async (req, res) => {
      const { name = '', email = '', role = 'member', active = true } = req.body as { name?: string; email?: string; role?: UserRole; active?: boolean };
      if (!name.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(email))) throw new AuthError(400, 'Nom et e-mail valides requis.');
      if (!['owner', 'member', 'readonly'].includes(role)) throw new AuthError(400, 'Rôle invalide.');
      res.json(await this.updateUser(String(req.params.id), { name, email, role, active: Boolean(active) }, requestActor(req)));
    }));

    return router;
  }
}
