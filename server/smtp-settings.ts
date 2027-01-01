import type { Pool, PoolClient } from 'pg';
import type { Company, SmtpProvider, SmtpSettings, SmtpSettingsInput, SmtpSettingsResponse } from '../src/types';
import { decryptSmtpPassword, encryptSmtpPassword, readSmtpCredentialsKey } from './secret-crypto';
import { sendSmtpMail, smtpConfigFromEnv, validateSmtpConfig, type SmtpConfig } from './smtp';

const companyId = 'default';
type Database = Pool | PoolClient;
type Row = Record<string, any>;

export class SmtpSettingsError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export const defaultSmtpSettings = (company: Company): SmtpSettingsResponse => ({
  provider: 'custom',
  host: '',
  port: 587,
  secure: false,
  startTls: true,
  username: '',
  fromAddress: company.email,
  fromName: company.name || 'FactuFacile',
  heloName: 'factufacile.local',
  timeoutMs: 15000,
  enabled: false,
  hasPassword: false,
});

const mapSettings = (row: Row): SmtpSettingsResponse => ({
  provider: row.provider as SmtpProvider,
  host: row.host,
  port: Number(row.port),
  secure: row.secure,
  startTls: row.start_tls,
  username: row.username,
  fromAddress: row.from_address,
  fromName: row.from_name,
  heloName: row.helo_name,
  timeoutMs: Number(row.timeout_ms),
  enabled: row.enabled,
  hasPassword: false,
});

const readSettings = async (database: Database, company: Company): Promise<SmtpSettingsResponse> => {
  const result = await database.query('SELECT * FROM smtp_settings WHERE company_id = $1', [companyId]);
  if (!result.rows[0]) return defaultSmtpSettings(company);
  const settings = mapSettings(result.rows[0]);
  const secret = await database.query('SELECT 1 FROM smtp_secrets WHERE company_id = $1', [companyId]);
  return { ...settings, hasPassword: secret.rowCount === 1 };
};

export const getSmtpSettings = (pool: Pool, company: Company) => readSettings(pool, company);

const normalizeInput = (input: SmtpSettingsInput): SmtpSettingsInput => {
  if (!input || !['gmail', 'brevo', 'custom'].includes(input.provider)) throw new SmtpSettingsError(400, 'Fournisseur SMTP invalide.');
  if (typeof input.enabled !== 'boolean') throw new SmtpSettingsError(400, 'Le statut d’activation SMTP est invalide.');
  return {
    provider: input.provider,
    host: String(input.host ?? '').trim(),
    port: Number(input.port),
    secure: input.secure === true,
    startTls: input.startTls === true,
    username: String(input.username ?? '').trim(),
    fromAddress: String(input.fromAddress ?? '').trim(),
    fromName: String(input.fromName ?? '').trim(),
    heloName: String(input.heloName ?? 'factufacile.local').trim(),
    timeoutMs: Number(input.timeoutMs),
    enabled: input.enabled,
    password: typeof input.password === 'string' ? input.password : '',
  };
};

const configFromSettings = (settings: SmtpSettings, password: string): SmtpConfig => ({
  host: settings.host,
  port: settings.port,
  secure: settings.secure,
  startTls: settings.startTls,
  user: settings.username,
  password,
  from: settings.fromAddress,
  fromName: settings.fromName,
  heloName: settings.heloName,
  timeoutMs: settings.timeoutMs,
});

const validate = (settings: SmtpSettings, password: string) => {
  try {
    validateSmtpConfig(configFromSettings(settings, password));
  } catch (error) {
    throw new SmtpSettingsError(400, error instanceof Error ? error.message : 'Configuration SMTP invalide.');
  }
};

export const saveSmtpSettings = async (pool: Pool, company: Company, rawInput: SmtpSettingsInput) => {
  const input = normalizeInput(rawInput);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await client.query('SELECT * FROM smtp_settings WHERE company_id = $1', [companyId]);
    const existingSecret = await client.query('SELECT ciphertext, iv, tag FROM smtp_secrets WHERE company_id = $1', [companyId]);
    const hasExistingSecret = existingSecret.rowCount === 1;
    const newPassword = input.password ?? '';
    const previous = existing.rows[0] as Row | undefined;
    const identityChanged = Boolean(previous && (previous.provider !== input.provider || previous.username !== input.username));
    if (input.username && !newPassword && (!hasExistingSecret || !previous || identityChanged)) throw new SmtpSettingsError(400, 'Saisissez le mot de passe SMTP pour ce fournisseur et cet identifiant, ou laissez le nom d’utilisateur vide.');
    const passwordForValidation = newPassword || (hasExistingSecret ? 'secret-existant-conserve' : '');
    validate(input, passwordForValidation);
    const settings = input as SmtpSettings;
    await client.query(`INSERT INTO smtp_settings (id, company_id, provider, host, port, secure, start_tls, username, from_address, from_name, helo_name, timeout_ms, enabled)
      VALUES ('default', $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
      ON CONFLICT (id) DO UPDATE SET company_id = EXCLUDED.company_id, provider = EXCLUDED.provider, host = EXCLUDED.host, port = EXCLUDED.port, secure = EXCLUDED.secure, start_tls = EXCLUDED.start_tls, username = EXCLUDED.username, from_address = EXCLUDED.from_address, from_name = EXCLUDED.from_name, helo_name = EXCLUDED.helo_name, timeout_ms = EXCLUDED.timeout_ms, enabled = EXCLUDED.enabled`, [companyId, settings.provider, settings.host, settings.port, settings.secure, settings.startTls, settings.username, settings.fromAddress, settings.fromName, settings.heloName, settings.timeoutMs, settings.enabled]);
    if (settings.username && newPassword) {
      let encrypted;
      try {
        encrypted = encryptSmtpPassword(newPassword, readSmtpCredentialsKey(), companyId);
      } catch (error) {
        throw new SmtpSettingsError(503, error instanceof Error ? error.message : 'Chiffrement SMTP indisponible.');
      }
      await client.query(`INSERT INTO smtp_secrets (company_id, ciphertext, iv, tag) VALUES ($1, $2, $3, $4)
        ON CONFLICT (company_id) DO UPDATE SET ciphertext = EXCLUDED.ciphertext, iv = EXCLUDED.iv, tag = EXCLUDED.tag`, [companyId, encrypted.ciphertext, encrypted.iv, encrypted.tag]);
    } else if (!settings.username) {
      await client.query('DELETE FROM smtp_secrets WHERE company_id = $1', [companyId]);
    }
    await client.query('INSERT INTO audit_logs (company_id, actor, action, entity_type, entity_id, payload) VALUES ($1, $2, $3, $4, $5, $6)', [companyId, 'owner', 'update_smtp_settings', 'company', companyId, JSON.stringify({ provider: settings.provider, enabled: settings.enabled, passwordChanged: Boolean(newPassword), previousConfiguration: Boolean(existing.rows[0]) })]);
    const result = await readSettings(client, company);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

export const deleteSmtpSettings = async (pool: Pool) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM smtp_settings WHERE company_id = $1', [companyId]);
    await client.query('DELETE FROM smtp_secrets WHERE company_id = $1', [companyId]);
    await client.query('INSERT INTO audit_logs (company_id, actor, action, entity_type, entity_id, payload) VALUES ($1, $2, $3, $4, $5, $6)', [companyId, 'owner', 'delete_smtp_settings', 'company', companyId, '{}']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

const loadStoredConfig = async (pool: Pool, respectEnabled: boolean) => {
  const result = await pool.query('SELECT * FROM smtp_settings WHERE company_id = $1', [companyId]);
  const row = result.rows[0] as Row | undefined;
  if (!row) {
    const config = smtpConfigFromEnv();
    return { config, secrets: [process.env.DATABASE_URL ?? '', process.env.SMTP_PASSWORD ?? ''] };
  }
  const settings = mapSettings(row);
  if (respectEnabled && !settings.enabled) return { config: null, secrets: [process.env.SMTP_CREDENTIALS_KEY ?? ''] };
  let password = '';
  if (settings.username) {
    const secret = await pool.query('SELECT ciphertext, iv, tag FROM smtp_secrets WHERE company_id = $1', [companyId]);
    if (!secret.rows[0]) throw new SmtpSettingsError(503, 'Le mot de passe SMTP est absent. Le propriétaire doit le saisir à nouveau.');
    try {
      password = decryptSmtpPassword(secret.rows[0], readSmtpCredentialsKey(), companyId);
    } catch (error) {
      throw new SmtpSettingsError(503, error instanceof Error ? error.message : 'Secret SMTP indisponible.');
    }
  }
  const config = configFromSettings(settings, password);
  validate(settings, password);
  return { config, secrets: [password, process.env.SMTP_CREDENTIALS_KEY ?? '', process.env.DATABASE_URL ?? ''] };
};

export const loadSmtpRuntimeConfig = (pool: Pool) => loadStoredConfig(pool, true);

const maskedError = (error: unknown, secrets: string[]) => {
  let message = error instanceof Error ? error.message : String(error);
  for (const secret of secrets.filter(Boolean)) message = message.split(secret).join('[masqué]');
  return message.slice(0, 500);
};

export const testSmtpSettings = async (pool: Pool, company: Company, recipient: string) => {
  const to = recipient.trim() || company.email;
  const { config, secrets } = await loadStoredConfig(pool, false);
  if (!config) throw new SmtpSettingsError(400, 'Enregistrez une configuration SMTP avant le test.');
  try {
    const messageId = await sendSmtpMail(config, {
      to,
      subject: 'Test de configuration FactuFacile',
      text: 'Ce message confirme que la configuration SMTP de FactuFacile fonctionne. Il ne contient aucune donnée client ou facture.',
    });
    await pool.query('INSERT INTO audit_logs (company_id, actor, action, entity_type, entity_id, payload) VALUES ($1, $2, $3, $4, $5, $6)', [companyId, 'owner', 'smtp_test', 'company', companyId, '{}']);
    return { sent: true, messageId };
  } catch (error) {
    throw new SmtpSettingsError(502, `Échec du test SMTP : ${maskedError(error, secrets)}`);
  }
};
