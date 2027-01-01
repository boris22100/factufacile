import { createHash, randomBytes } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import type { PublicUser } from '../src/types';
import { recordAudit } from './audit';
import { buildOtpAuthUrl, generateMfaSecret, generateRecoveryCodes, normalizeRecoveryCode, verifyTotp } from './mfa';
import { decryptSecret, encryptSecret, readMfaCredentialsKey } from './secret-crypto';

type Database = Pool | PoolClient;
type HashPassword = (password: string) => Promise<string>;
type VerifyPassword = (password: string, encoded: string) => Promise<boolean>;

export class MfaError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const context = (userId: string) => `factufacile-mfa-v1:${userId}`;
const hashChallenge = (token: string) => createHash('sha256').update(token).digest('hex');
const publicUser = (row: Record<string, any>): PublicUser => ({
  id: row.id,
  name: row.name,
  email: row.email,
  role: row.role,
  active: row.active,
  createdAt: row.created_at ? new Date(row.created_at).toISOString() : undefined,
});

export class MfaService {
  constructor(private pool: Pool | null, private hashPassword: HashPassword, private verifyPassword: VerifyPassword) {}

  private database() {
    if (!this.pool) throw new MfaError(503, 'PostgreSQL est requis pour utiliser le MFA.');
    return this.pool;
  }

  private key() {
    try {
      return readMfaCredentialsKey();
    } catch (error) {
      throw new MfaError(503, error instanceof Error ? error.message : 'Clé MFA indisponible.');
    }
  }

  private async owner(userId: string, database: Database) {
    const result = await database.query('SELECT id, name, email, role, active, created_at FROM users WHERE id = $1 AND active = true', [userId]);
    const user = result.rows[0] ? publicUser(result.rows[0]) : null;
    if (!user || user.role !== 'owner') throw new MfaError(403, 'Seul le propriétaire peut gérer le MFA.');
    return user;
  }

  async status(userId: string) {
    const pool = this.database();
    await this.owner(userId, pool);
    const result = await pool.query(`SELECT m.enabled, m.confirmed_at,
      (SELECT COUNT(*)::int FROM user_mfa_recovery r WHERE r.user_id = m.user_id AND r.used_at IS NULL) AS recovery_remaining
      FROM user_mfa m WHERE m.user_id = $1`, [userId]);
    const row = result.rows[0];
    return { enabled: Boolean(row?.enabled), pending: Boolean(row && !row.enabled), recoveryRemaining: Number(row?.recovery_remaining ?? 0) };
  }

  async startEnrollment(userId: string) {
    const pool = this.database();
    const user = await this.owner(userId, pool);
    const secret = generateMfaSecret();
    const encrypted = encryptSecret(secret, this.key(), context(userId));
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const current = await client.query('SELECT enabled FROM user_mfa WHERE user_id = $1 FOR UPDATE', [userId]);
      if (current.rows[0]?.enabled) throw new MfaError(409, 'Désactivez le MFA actuel avant de le reconfigurer.');
      await client.query('DELETE FROM user_mfa_challenges WHERE user_id = $1', [userId]);
      await client.query('DELETE FROM user_mfa_recovery WHERE user_id = $1', [userId]);
      await client.query(`INSERT INTO user_mfa (user_id, ciphertext, iv, tag, enabled, confirmed_at) VALUES ($1, $2, $3, $4, false, NULL)
        ON CONFLICT (user_id) DO UPDATE SET ciphertext = EXCLUDED.ciphertext, iv = EXCLUDED.iv, tag = EXCLUDED.tag, enabled = false, confirmed_at = NULL`, [userId, encrypted.ciphertext, encrypted.iv, encrypted.tag]);
      await recordAudit(client, { actor: userId, action: 'mfa_setup_started', entityType: 'user', entityId: userId });
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    return { secret, otpauthUrl: buildOtpAuthUrl(user.email, secret) };
  }

  async confirmEnrollment(userId: string, code: string, currentSessionHash = '') {
    const pool = this.database();
    await this.owner(userId, pool);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await client.query('SELECT ciphertext, iv, tag, enabled FROM user_mfa WHERE user_id = $1 FOR UPDATE', [userId]);
      const row = result.rows[0];
      if (!row || row.enabled) throw new MfaError(409, 'Aucune inscription MFA en attente.');
      let secret: string;
      try {
        secret = decryptSecret(row, this.key(), context(userId), 'Le secret MFA est illisible ou la clé est incorrecte.');
      } catch (error) {
        throw new MfaError(503, error instanceof Error ? error.message : 'Secret MFA indisponible.');
      }
      if (!verifyTotp(secret, code)) throw new MfaError(400, 'Code MFA invalide.');
      const recoveryCodes = generateRecoveryCodes();
      await client.query('UPDATE user_mfa SET enabled = true, confirmed_at = now() WHERE user_id = $1', [userId]);
      await client.query('DELETE FROM user_mfa_recovery WHERE user_id = $1', [userId]);
      for (const recoveryCode of recoveryCodes) {
        const normalized = normalizeRecoveryCode(recoveryCode);
        const hash = await this.hashPassword(normalized);
        await client.query('INSERT INTO user_mfa_recovery (user_id, code_hash) VALUES ($1, $2)', [userId, hash]);
      }
      await client.query('DELETE FROM user_mfa_challenges WHERE user_id = $1', [userId]);
      await client.query('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [userId, currentSessionHash]);
      await recordAudit(client, { actor: userId, action: 'mfa_enable', entityType: 'user', entityId: userId, payload: { recoveryCodes: recoveryCodes.length } });
      await client.query('COMMIT');
      return recoveryCodes;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  private async verifyCode(database: Database, userId: string, code: string): Promise<'totp' | 'recovery' | null> {
    let normalizedRecovery = '';
    try {
      normalizedRecovery = normalizeRecoveryCode(code);
    } catch {
      normalizedRecovery = '';
    }
    if (normalizedRecovery) {
      const recovery = await database.query('SELECT code_hash FROM user_mfa_recovery WHERE user_id = $1 AND used_at IS NULL', [userId]);
      for (const row of recovery.rows) {
        if (!await this.verifyPassword(normalizedRecovery, row.code_hash)) continue;
        const used = await database.query('UPDATE user_mfa_recovery SET used_at = now() WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL RETURNING code_hash', [userId, row.code_hash]);
        if (used.rowCount !== 1) return null;
        await recordAudit(database, { actor: userId, action: 'mfa_recovery_used', entityType: 'user', entityId: userId });
        return 'recovery';
      }
      return null;
    }
    const result = await database.query('SELECT ciphertext, iv, tag FROM user_mfa WHERE user_id = $1 AND enabled = true', [userId]);
    if (!result.rows[0]) return null;
    let secret: string;
    try {
      secret = decryptSecret(result.rows[0], this.key(), context(userId), 'Le secret MFA est illisible ou la clé est incorrecte.');
    } catch (error) {
      throw new MfaError(503, error instanceof Error ? error.message : 'Secret MFA indisponible.');
    }
    return verifyTotp(secret, code) ? 'totp' : null;
  }

  async disable(userId: string, code: string, currentSessionHash = '') {
    const pool = this.database();
    await this.owner(userId, pool);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const current = await client.query('SELECT enabled FROM user_mfa WHERE user_id = $1 FOR UPDATE', [userId]);
      if (!current.rows[0]?.enabled) throw new MfaError(409, 'Le MFA n’est pas activé.');
      if (!await this.verifyCode(client, userId, code)) throw new MfaError(400, 'Code MFA ou code de récupération invalide.');
      await client.query('DELETE FROM user_mfa_challenges WHERE user_id = $1', [userId]);
      await client.query('DELETE FROM user_mfa_recovery WHERE user_id = $1', [userId]);
      await client.query('DELETE FROM user_mfa WHERE user_id = $1', [userId]);
      await client.query('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [userId, currentSessionHash]);
      await recordAudit(client, { actor: userId, action: 'mfa_disable', entityType: 'user', entityId: userId });
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async beginLogin(user: PublicUser) {
    if (!this.pool) return { required: false as const };
    const current = await this.pool.query('SELECT enabled FROM user_mfa WHERE user_id = $1 AND enabled = true', [user.id]);
    if (!current.rows[0]) return { required: false as const };
    const token = randomBytes(32).toString('base64url');
    await this.pool.query('DELETE FROM user_mfa_challenges WHERE expires_at <= now() OR user_id = $1', [user.id]);
    await this.pool.query('INSERT INTO user_mfa_challenges (token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval \'5 minutes\')', [hashChallenge(token), user.id]);
    return { required: true as const, token };
  }

  async completeLogin(token: string, code: string) {
    const pool = this.database();
    const client = await pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const challenge = await client.query(`SELECT c.user_id, c.attempts, u.id, u.name, u.email, u.role, u.active, u.created_at
        FROM user_mfa_challenges c JOIN users u ON u.id = c.user_id
        WHERE c.token_hash = $1 AND c.expires_at > now() AND u.active = true FOR UPDATE OF c`, [hashChallenge(token)]);
      const row = challenge.rows[0];
      if (!row) throw new MfaError(401, 'Défi MFA expiré ou invalide.');
      if (row.attempts >= 5) throw new MfaError(429, 'Trop de tentatives MFA. Reconnectez-vous.');
      const enabled = await client.query('SELECT enabled FROM user_mfa WHERE user_id = $1 AND enabled = true FOR UPDATE', [row.user_id]);
      if (!enabled.rows[0]) throw new MfaError(409, 'La configuration MFA a changé. Reconnectez-vous.');
      const method = await this.verifyCode(client, row.user_id, code);
      if (!method) {
        const attempts = Number(row.attempts) + 1;
        if (attempts >= 5) await client.query('DELETE FROM user_mfa_challenges WHERE token_hash = $1', [hashChallenge(token)]);
        else await client.query('UPDATE user_mfa_challenges SET attempts = $2 WHERE token_hash = $1', [hashChallenge(token), attempts]);
        await recordAudit(client, { actor: row.user_id, action: 'mfa_login_failed', entityType: 'auth', entityId: row.user_id, payload: { attempts } });
        await client.query('COMMIT');
        committed = true;
        throw new MfaError(attempts >= 5 ? 429 : 401, attempts >= 5 ? 'Trop de tentatives MFA. Reconnectez-vous.' : 'Code MFA ou code de récupération invalide.');
      }
      await client.query('DELETE FROM user_mfa_challenges WHERE token_hash = $1', [hashChallenge(token)]);
      await recordAudit(client, { actor: row.user_id, action: 'mfa_login', entityType: 'auth', entityId: row.user_id, payload: { method } });
      await client.query('COMMIT');
      committed = true;
      return publicUser(row);
    } catch (error) {
      if (!committed) await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}
