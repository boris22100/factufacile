import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { createBackup, restoreBackup, type BackupPayload } from '../server/backup';
import { listAuditLogs, recordAudit } from '../server/audit';
import { MfaService } from '../server/mfa-service';
import { createTotp } from '../server/mfa';
import { hashPassword, verifyPassword } from '../server/auth';
import { executeBackup } from '../server/backup-job';
import { readBackupStatus, readEncryptedBackup } from '../server/backup-vault';
import { runReminderBatch } from '../server/reminder-service';
import { recordPdpEvent } from '../server/pdp';
import { deleteSmtpSettings, loadSmtpRuntimeConfig, saveSmtpSettings, testSmtpSettings } from '../server/smtp-settings';
import type { SmtpMessage } from '../server/smtp';
import { demoData } from '../src/data';
import { startFakeSmtpServer } from './helpers/fake-smtp-server';
import { formatCurrency } from '../src/lib/utils';

const connectionString = process.env.TEST_DATABASE_URL;
if (connectionString) {
  const url = new URL(connectionString);
  const localHosts = ['127.0.0.1', 'localhost', '[::1]'];
  if (!localHosts.includes(url.hostname) || !url.pathname.endsWith('_test')) throw new Error('TEST_DATABASE_URL doit cibler une base locale dont le nom se termine par _test.');
}

const pool = connectionString ? new Pool({ connectionString, max: 1 }) : null;
const query = (text: string, values?: unknown[]) => pool!.query(text, values);
const schemaSql = readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8');
const seedSql = readFileSync(new URL('../db/seed.sql', import.meta.url), 'utf8');
const applySchema = () => query(schemaSql);
const jsonBackup = async () => JSON.parse(JSON.stringify(await createBackup(pool!))) as BackupPayload;
const describeDatabase = connectionString ? describe : describe.skip;

const legacyCompaniesSql = `
CREATE TABLE companies (
  id text PRIMARY KEY DEFAULT 'default',
  profile text NOT NULL DEFAULT 'business',
  setup_completed boolean NOT NULL DEFAULT true,
  owner_name text NOT NULL DEFAULT 'Responsable',
  profession text NOT NULL DEFAULT '',
  professional_id text NOT NULL DEFAULT '',
  practice_type text NOT NULL DEFAULT '',
  retention_years integer NOT NULL DEFAULT 3,
  name text NOT NULL,
  legal_name text NOT NULL,
  siren text NOT NULL DEFAULT '',
  siret text NOT NULL DEFAULT '',
  vat_number text NOT NULL DEFAULT '',
  regime text NOT NULL CHECK (regime IN ('BIC', 'BNC')),
  address text NOT NULL DEFAULT '',
  postal_code text NOT NULL DEFAULT '',
  city text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  invoice_prefix text NOT NULL,
  payment_delay integer NOT NULL DEFAULT 30 CHECK (payment_delay >= 0),
  late_penalty text NOT NULL DEFAULT '',
  pdp text NOT NULL DEFAULT 'Non configurée',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
)`;

describeDatabase('intégration PostgreSQL réelle', () => {
  beforeEach(async () => {
    await query('DROP SCHEMA public CASCADE');
    await query('CREATE SCHEMA public');
  });

  afterAll(async () => {
    await pool?.end();
  });

  it('migre une ancienne entreprise et rejoue le schéma sans perte', async () => {
    await query(legacyCompaniesSql);
    await query("INSERT INTO companies (id, name, legal_name, invoice_prefix, regime) VALUES ('default', 'Ancienne structure', 'Ancienne structure SAS', 'FAC-OLD', 'BIC')");
    await applySchema();
    await applySchema();
    const result = await query("SELECT name, customer_account, sales_account, vat_account, bank_account, sales_journal, bank_journal, email_notifications, automatic_reminders FROM companies WHERE id = 'default'");
    expect(result.rows).toEqual([{ name: 'Ancienne structure', customer_account: '411000', sales_account: '707000', vat_account: '445710', bank_account: '512000', sales_journal: 'VT', bank_journal: 'BQ', email_notifications: false, automatic_reminders: false }]);
    const count = await query('SELECT COUNT(*)::int AS count FROM companies');
    expect(count.rows[0].count).toBe(1);
  });

  it('migre les champs fiscaux et rejoue le schéma sans perte', async () => {
    await applySchema();
    await query(seedSql);
    await query('ALTER TABLE documents DROP COLUMN origin_document_id');
    await query('ALTER TABLE document_lines DROP COLUMN vat_category, DROP COLUMN vat_exemption_reason');
    await applySchema();
    await applySchema();
    const columns = await query("SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public' AND ((table_name = 'documents' AND column_name = 'origin_document_id') OR (table_name = 'document_lines' AND column_name IN ('vat_category', 'vat_exemption_reason'))) ORDER BY table_name, column_name");
    expect(columns.rows).toEqual([
      { table_name: 'document_lines', column_name: 'vat_category' },
      { table_name: 'document_lines', column_name: 'vat_exemption_reason' },
      { table_name: 'documents', column_name: 'origin_document_id' },
    ]);
    const lines = await query('SELECT vat_category, vat_exemption_reason FROM document_lines ORDER BY position');
    expect(lines.rows).toEqual([
      { vat_category: null, vat_exemption_reason: '' },
      { vat_category: null, vat_exemption_reason: '' },
    ]);
    const index = await query("SELECT COUNT(*)::int AS count FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'documents' AND indexname = 'documents_origin_idx'");
    expect(index.rows[0].count).toBe(1);
    await expect(query("INSERT INTO document_lines (id, document_id, position, description, quantity, unit_price, vat_rate, vat_category) VALUES ('bad-vat', 'doc-1', 99, 'Invalide', 1, 1, 20, 'Z')")).rejects.toThrow(/document_lines_vat_category_check/);
  });

  it('restaure les données métier et conserve les utilisateurs et sessions', async () => {
    await applySchema();
    await query(seedSql);
    await query("INSERT INTO document_payments (id, document_id, amount, payment_date, method, reference) VALUES ('payment-1', 'doc-1', 500, '2026-12-29', 'Virement', 'TR-1')");
    await query("INSERT INTO users (id, company_id, name, email, password_hash, role) VALUES ('user-1', 'default', 'Propriétaire', 'owner@example.test', 'hash-de-test', 'owner')");
    await query("INSERT INTO sessions (token_hash, user_id, csrf_token, expires_at) VALUES ('token-de-test', 'user-1', 'csrf-de-test', '2099-01-01T00:00:00Z')");
    await query("UPDATE companies SET email_notifications = true, automatic_reminders = true WHERE id = 'default'");
    const backup = await jsonBackup();
    expect(backup.tables.companies).toHaveLength(1);
    expect(backup.tables.document_lines).toHaveLength(2);
    expect(backup.tables.document_payments).toHaveLength(1);
    expect(backup.tables.users).toBeUndefined();
    expect(backup.tables.sessions).toBeUndefined();

    await query("UPDATE companies SET name = 'Nom modifié', email_notifications = false, automatic_reminders = false WHERE id = 'default'");
    await query("DELETE FROM documents WHERE id = 'doc-1'");
    await query("DELETE FROM catalog_items WHERE id = 'catalog-1'");
    await query("DELETE FROM parties WHERE id = 'party-2'");
    const counts = await restoreBackup(pool!, backup);
    expect(counts).toMatchObject({ companies: 1, parties: 2, documents: 1, document_lines: 2, document_payments: 1, catalog_items: 3 });

    const restored = await query(`SELECT
      (SELECT COUNT(*)::int FROM parties) AS parties,
      (SELECT COUNT(*)::int FROM consent_records) AS consents,
      (SELECT COUNT(*)::int FROM documents) AS documents,
      (SELECT COUNT(*)::int FROM document_lines) AS lines,
      (SELECT COUNT(*)::int FROM document_payments) AS payments,
      (SELECT COUNT(*)::int FROM catalog_items) AS catalog,
      (SELECT COUNT(*)::int FROM users) AS users,
      (SELECT COUNT(*)::int FROM sessions) AS sessions`);
    expect(restored.rows[0]).toEqual({ parties: 2, consents: 2, documents: 1, lines: 2, payments: 1, catalog: 3, users: 1, sessions: 1 });
    const company = await query("SELECT name, customer_account, sales_journal, email_notifications, automatic_reminders FROM companies WHERE id = 'default'");
    expect(company.rows[0]).toEqual({ name: 'Atelier Nova', customer_account: '411000', sales_journal: 'VT', email_notifications: true, automatic_reminders: true });
    const payment = await query("SELECT amount FROM document_payments WHERE id = 'payment-1'");
    expect(Number(payment.rows[0].amount)).toBe(500);
  });

  it('annule toute la restauration lorsqu’une contrainte SQL échoue', async () => {
    await applySchema();
    await query(seedSql);
    const backup = await jsonBackup();
    backup.tables.document_lines[0].quantity = -1;
    await expect(restoreBackup(pool!, backup)).rejects.toThrow(/document_lines_quantity_check/);
    const result = await query(`SELECT
      (SELECT COUNT(*)::int FROM documents) AS documents,
      (SELECT COUNT(*)::int FROM document_lines) AS lines,
      (SELECT COUNT(*)::int FROM audit_logs WHERE action = 'restore') AS restores,
      (SELECT name FROM companies WHERE id = 'default') AS name`);
    expect(result.rows[0]).toEqual({ documents: 1, lines: 2, restores: 0, name: 'Atelier Nova' });
  });

  it('applique les valeurs par défaut aux anciennes sauvegardes', async () => {
    await applySchema();
    await query(seedSql);
    await query("UPDATE companies SET customer_account = '411111', sales_account = '707111', vat_account = '445711', bank_account = '512111', sales_journal = 'VE', bank_journal = 'BA', email_notifications = true, automatic_reminders = true WHERE id = 'default'");
    const backup = await jsonBackup();
    for (const column of ['customer_account', 'sales_account', 'vat_account', 'bank_account', 'sales_journal', 'bank_journal', 'email_notifications', 'automatic_reminders']) delete backup.tables.companies[0][column];
    delete backup.tables.document_reminders;
    delete backup.tables.pdp_events;
    delete backup.tables.smtp_settings;
    delete backup.tables.documents[0].origin_document_id;
    for (const line of backup.tables.document_lines) {
      delete line.vat_category;
      delete line.vat_exemption_reason;
    }
    await restoreBackup(pool!, backup);
    const result = await query("SELECT customer_account, sales_account, vat_account, bank_account, sales_journal, bank_journal, email_notifications, automatic_reminders FROM companies WHERE id = 'default'");
    expect(result.rows[0]).toEqual({ customer_account: '411000', sales_account: '707000', vat_account: '445710', bank_account: '512000', sales_journal: 'VT', bank_journal: 'BQ', email_notifications: false, automatic_reminders: false });
    const fiscalDefaults = await query("SELECT (SELECT origin_document_id FROM documents WHERE id = 'doc-1') AS origin_document_id, (SELECT vat_category FROM document_lines WHERE document_id = 'doc-1' ORDER BY position LIMIT 1) AS vat_category, (SELECT vat_exemption_reason FROM document_lines WHERE document_id = 'doc-1' ORDER BY position LIMIT 1) AS vat_exemption_reason");
    expect(fiscalDefaults.rows[0]).toEqual({ origin_document_id: null, vat_category: null, vat_exemption_reason: '' });
  });

  it('conserve les catégories, motifs et références d’avoir dans les sauvegardes', async () => {
    await applySchema();
    await query(seedSql);
    await query("UPDATE document_lines SET vat_category = 'S', vat_exemption_reason = '' WHERE document_id = 'doc-1'");
    await query("INSERT INTO documents (id, company_id, party_id, party_name, kind, number, issue_date, due_date, status, regime, origin_document_id) VALUES ('doc-credit', 'default', 'party-1', 'Maison Lambert', 'credit', 'AV-2027-0001', '2027-01-15', '2027-02-14', 'Avoir', 'BIC', 'doc-1')");
    await query("INSERT INTO document_lines (id, document_id, position, description, quantity, unit_price, vat_rate, vat_category, vat_exemption_reason) VALUES ('line-credit', 'doc-credit', 0, 'Avoir prestation', 1, 100, 0, 'E', 'Exonération documentée')");
    const backup = await jsonBackup();
    expect(backup.tables.documents.find((row) => row.id === 'doc-credit')?.origin_document_id).toBe('doc-1');
    expect(backup.tables.document_lines.find((row) => row.id === 'line-credit')).toMatchObject({ vat_category: 'E', vat_exemption_reason: 'Exonération documentée' });
    await query("DELETE FROM documents WHERE id = 'doc-credit'");
    const counts = await restoreBackup(pool!, backup);
    expect(counts).toMatchObject({ documents: 2, document_lines: 3 });
    const restored = await query("SELECT d.origin_document_id, l.vat_category, l.vat_exemption_reason FROM documents d JOIN document_lines l ON l.document_id = d.id WHERE d.id = 'doc-credit'");
    expect(restored.rows).toEqual([{ origin_document_id: 'doc-1', vat_category: 'E', vat_exemption_reason: 'Exonération documentée' }]);
  });

  it('historise les déclarations PDP manuelles et les restaure sans transmission', async () => {
    await applySchema();
    await query(seedSql);
    const first = await recordPdpEvent(pool!, 'doc-1', { status: 'transmitted', providerReference: 'PDP-TEST-1', note: 'Dépôt constaté sur le portail', occurredAt: '2026-12-28T10:00:00Z' }, 'user-1', new Date('2027-01-02T12:00:00Z'));
    expect(first).toMatchObject({ documentId: 'doc-1', actor: 'user-1', status: 'transmitted', providerReference: 'PDP-TEST-1', recordedAt: '2027-01-02T12:00:00.000Z' });
    await recordPdpEvent(pool!, 'doc-1', { status: 'acknowledged', providerReference: 'PDP-TEST-1', note: '', occurredAt: '2026-12-28T11:00:00Z' }, 'user-1', new Date('2027-01-02T12:01:00Z'));
    await recordPdpEvent(pool!, 'doc-1', { status: 'rejected', providerReference: 'PDP-TEST-1', note: 'Montant contesté', occurredAt: '2026-12-28T12:00:00Z' }, 'user-1', new Date('2027-01-02T12:02:00Z'));
    await expect(recordPdpEvent(pool!, 'doc-1', { status: 'transmitted', occurredAt: '2026-12-28T10:00:00Z' }, 'user-1', new Date('2027-01-02T12:00:00Z'))).rejects.toThrow(/référence PDP/);
    await expect(recordPdpEvent(pool!, 'doc-1', { status: 'prepared', occurredAt: '2026-12-27T10:00:00Z' }, 'user-1', new Date('2027-01-02T12:00:00Z'))).rejects.toThrow(/précéder/);
    await query("INSERT INTO documents (id, company_id, party_id, party_name, kind, number, issue_date, due_date, status, regime) VALUES ('doc-quote', 'default', 'party-1', 'Maison Lambert', 'quote', 'DEV-1', '2026-12-28', '2027-01-27', 'Envoyée', 'BIC'), ('doc-draft', 'default', 'party-1', 'Maison Lambert', 'invoice', 'FAC-DRAFT', '2026-12-28', '2027-01-27', 'Brouillon', 'BIC')");
    await expect(recordPdpEvent(pool!, 'doc-quote', { status: 'prepared' }, 'user-1', new Date('2027-01-02T12:00:00Z'))).rejects.toThrow(/devis/);
    await expect(recordPdpEvent(pool!, 'doc-draft', { status: 'prepared' }, 'user-1', new Date('2027-01-02T12:00:00Z'))).rejects.toThrow(/Émettez/);
    const backup = await jsonBackup();
    expect(backup.tables.pdp_events).toHaveLength(3);
    await query('DELETE FROM pdp_events WHERE document_id = $1', ['doc-1']);
    const counts = await restoreBackup(pool!, backup, 'user-1');
    expect(counts.pdp_events).toBe(3);
    const stored = await query("SELECT status, provider_reference, note FROM pdp_events WHERE document_id = 'doc-1' ORDER BY occurred_at");
    expect(stored.rows).toEqual([
      { status: 'transmitted', provider_reference: 'PDP-TEST-1', note: 'Dépôt constaté sur le portail' },
      { status: 'acknowledged', provider_reference: 'PDP-TEST-1', note: '' },
      { status: 'rejected', provider_reference: 'PDP-TEST-1', note: 'Montant contesté' },
    ]);
    const audits = await query("SELECT COUNT(*)::int AS count FROM audit_logs WHERE action = 'pdp_status_manual' AND entity_id = 'doc-1'");
    expect(audits.rows[0].count).toBe(3);
  });

  it('active le MFA, impose le deuxième facteur et conserve les récupérations hors sauvegarde', async () => {
    await applySchema();
    await query(seedSql);
    await query("INSERT INTO users (id, company_id, name, email, password_hash, role) VALUES ('user-1', 'default', 'Propriétaire', 'owner@example.test', 'hash-de-test', 'owner')");
    const service = new MfaService(pool!, hashPassword, verifyPassword);
    const user = { id: 'user-1', name: 'Propriétaire', email: 'owner@example.test', role: 'owner' as const, active: true };
    const previousKey = process.env.MFA_CREDENTIALS_KEY;
    process.env.MFA_CREDENTIALS_KEY = Buffer.alloc(32, 29).toString('base64');
    try {
      expect(await service.status('user-1')).toMatchObject({ enabled: false, pending: false });
      const setup = await service.startEnrollment('user-1');
      expect(setup.otpauthUrl).toContain(setup.secret);
      expect(await service.status('user-1')).toMatchObject({ enabled: false, pending: true });
      const stored = await query('SELECT ciphertext, iv, tag FROM user_mfa WHERE user_id = $1', ['user-1']);
      expect(JSON.stringify(stored.rows[0])).not.toContain(setup.secret);
      const pendingBackup = await jsonBackup();
      expect(pendingBackup.tables.user_mfa).toBeUndefined();
      expect(pendingBackup.tables.user_mfa_recovery).toBeUndefined();
      expect(pendingBackup.tables.user_mfa_challenges).toBeUndefined();
      expect(JSON.stringify(pendingBackup)).not.toContain(setup.secret);
      expect(JSON.stringify(pendingBackup)).not.toContain(stored.rows[0].ciphertext);

      await query("INSERT INTO sessions (token_hash, user_id, csrf_token, expires_at) VALUES ('current-session', 'user-1', 'csrf-current', '2099-01-01T00:00:00Z'), ('other-session', 'user-1', 'csrf-other', '2099-01-01T00:00:00Z')");
      const recoveryCodes = await service.confirmEnrollment('user-1', createTotp(setup.secret), 'current-session');
      expect(recoveryCodes).toHaveLength(8);
      expect((await query('SELECT token_hash FROM sessions WHERE user_id = $1', ['user-1'])).rows).toEqual([{ token_hash: 'current-session' }]);
      expect(await service.status('user-1')).toMatchObject({ enabled: true, recoveryRemaining: 8 });
      await expect(service.startEnrollment('user-1')).rejects.toThrow(/Désactivez le MFA actuel/);
      const enabledBackup = await jsonBackup();
      await restoreBackup(pool!, enabledBackup, 'user-1');
      expect(await service.status('user-1')).toMatchObject({ enabled: true, recoveryRemaining: 8 });

      const invalid = await service.beginLogin(user);
      expect(invalid.required).toBe(true);
      for (let attempt = 1; attempt <= 5; attempt += 1) {
        await expect(service.completeLogin(invalid.token!, 'abc')).rejects.toMatchObject({ status: attempt === 5 ? 429 : 401 });
      }
      const totpChallenge = await service.beginLogin(user);
      expect((await service.completeLogin(totpChallenge.token!, createTotp(setup.secret))).id).toBe('user-1');

      delete process.env.MFA_CREDENTIALS_KEY;
      const recoveryChallenge = await service.beginLogin(user);
      expect((await service.completeLogin(recoveryChallenge.token!, recoveryCodes[0])).id).toBe('user-1');
      expect(await service.status('user-1')).toMatchObject({ recoveryRemaining: 7 });
      const reuse = await service.beginLogin(user);
      await expect(service.completeLogin(reuse.token!, recoveryCodes[0])).rejects.toThrow(/invalide/);
      await query("INSERT INTO sessions (token_hash, user_id, csrf_token, expires_at) VALUES ('other-session-2', 'user-1', 'csrf-other-2', '2099-01-01T00:00:00Z')");
      await service.disable('user-1', recoveryCodes[1], 'current-session');
      expect((await query('SELECT token_hash FROM sessions WHERE user_id = $1', ['user-1'])).rows).toEqual([{ token_hash: 'current-session' }]);
      expect(await service.status('user-1')).toMatchObject({ enabled: false, pending: false, recoveryRemaining: 0 });
      expect(await service.beginLogin(user)).toEqual({ required: false });
      const events = await query("SELECT DISTINCT action FROM audit_logs WHERE action LIKE 'mfa_%'");
      expect(events.rows.map((row) => row.action)).toEqual(expect.arrayContaining(['mfa_enable', 'mfa_login', 'mfa_login_failed', 'mfa_recovery_used', 'mfa_disable']));
    } finally {
      if (previousKey === undefined) delete process.env.MFA_CREDENTIALS_KEY;
      else process.env.MFA_CREDENTIALS_KEY = previousKey;
    }
  });

  it('filtre le journal par acteur et préserve son historique pendant une restauration', async () => {
    await applySchema();
    await query(seedSql);
    await query("INSERT INTO users (id, company_id, name, email, password_hash, role) VALUES ('user-1', 'default', 'Propriétaire', 'owner@example.test', 'hash-de-test', 'owner')");
    await recordAudit(pool!, { actor: 'user-1', action: 'login', entityType: 'auth', entityId: 'user-1', payload: { password: 'secret-integration', passwordChanged: true } });
    await recordAudit(pool!, { actor: 'user-1', action: 'update_smtp_settings', entityType: 'company', entityId: 'default', payload: { provider: 'custom', enabled: false } });
    const filtered = await listAuditLogs(pool!, { action: 'login', period: 'all', limit: 10, offset: 0 });
    expect(filtered.total).toBe(1);
    expect(filtered.items[0]).toMatchObject({ actorName: 'Propriétaire', actorEmail: 'owner@example.test', payload: { password: '[masqué]', passwordChanged: true } });

    const backup = await jsonBackup();
    await recordAudit(pool!, { actor: 'user-1', action: 'logout', entityType: 'auth', entityId: 'user-1' });
    const counts = await restoreBackup(pool!, backup, 'user-1');
    expect(counts.audit_logs).toBe(0);
    const restored = await listAuditLogs(pool!, { period: 'all', limit: 100, offset: 0 });
    expect(restored.total).toBe(4);
    expect(restored.items.filter((item) => item.action === 'login')).toHaveLength(1);
    expect(restored.items.filter((item) => item.action === 'logout')).toHaveLength(1);
    expect(restored.items.find((item) => item.action === 'restore')).toMatchObject({ actorName: 'Propriétaire', entityType: 'backup' });
    expect(JSON.stringify(restored)).not.toContain('secret-integration');
  });

  it('envoie une seule relance avec le solde partiel et conserve la déduplication après restauration', async () => {
    await applySchema();
    await query(seedSql);
    await query("UPDATE documents SET due_date = '2026-12-01', status = 'En retard' WHERE id = 'doc-1'");
    await query("INSERT INTO document_payments (id, document_id, amount, payment_date) VALUES ('payment-1', 'doc-1', 500, '2026-12-15')");
    const messages: SmtpMessage[] = [];
    const mailer = { send: async (message: SmtpMessage) => { messages.push(message); return 'message-test-1'; } };
    const now = new Date('2027-01-01T00:00:00Z');
    const disabled = await runReminderBatch(pool!, mailer, { now });
    expect(disabled.disabled).toBe(true);
    expect(messages).toHaveLength(0);
    await query("UPDATE companies SET email_notifications = true, automatic_reminders = true WHERE id = 'default'");
    const first = await runReminderBatch(pool!, mailer, { now });
    expect(first).toMatchObject({ disabled: false, eligible: 1, sent: 1, failed: 0, alreadySent: 0 });
    expect(messages).toHaveLength(1);
    expect(messages[0].text).toContain(formatCurrency(2500, 2));
    const stored = await query("SELECT status, recipient, message_id FROM document_reminders WHERE document_id = 'doc-1'");
    expect(stored.rows[0]).toEqual({ status: 'sent', recipient: 'sophie@maisonlambert.fr', message_id: 'message-test-1' });
    const backup = await jsonBackup();
    expect(backup.tables.document_reminders).toHaveLength(1);
    await query("DELETE FROM document_reminders WHERE document_id = 'doc-1'");
    await restoreBackup(pool!, backup);
    const second = await runReminderBatch(pool!, mailer, { now: new Date('2027-01-01T00:01:00Z') });
    expect(second).toMatchObject({ eligible: 1, sent: 0, alreadySent: 1 });
    expect(messages).toHaveLength(1);
  });

  it('réessaie un envoi échoué après le délai sans doublon pendant l’attente', async () => {
    await applySchema();
    await query(seedSql);
    await query("UPDATE companies SET email_notifications = true, automatic_reminders = true WHERE id = 'default'");
    await query("UPDATE documents SET due_date = '2026-12-01', status = 'En retard' WHERE id = 'doc-1'");
    const now = new Date('2027-01-01T00:00:00Z');
    const failed = await runReminderBatch(pool!, { send: async () => { throw new Error('SMTP indisponible'); } }, { now });
    expect(failed).toMatchObject({ eligible: 1, sent: 0, failed: 1 });
    const messages: SmtpMessage[] = [];
    const mailer = { send: async (message: SmtpMessage) => { messages.push(message); return 'message-retry'; } };
    const waiting = await runReminderBatch(pool!, mailer, { now: new Date('2027-01-01T00:01:00Z') });
    expect(waiting.skipped).toBe(1);
    expect(messages).toHaveLength(0);
    const retry = await runReminderBatch(pool!, mailer, { now: new Date('2027-01-01T01:01:00Z') });
    expect(retry).toMatchObject({ eligible: 1, sent: 1, failed: 0 });
    expect(messages).toHaveLength(1);
  });

  it('signale une adresse absente et ne renvoie pas un état sending incertain', async () => {
    await applySchema();
    await query(seedSql);
    await query("UPDATE companies SET email_notifications = true, automatic_reminders = true WHERE id = 'default'");
    await query("UPDATE documents SET due_date = '2026-12-01', status = 'En retard' WHERE id = 'doc-1'");
    await query("UPDATE parties SET email = '' WHERE id = 'party-1'");
    const messages: SmtpMessage[] = [];
    const mailer = { send: async (message: SmtpMessage) => { messages.push(message); return 'message-test'; } };
    const now = new Date('2027-01-01T00:00:00Z');
    const missing = await runReminderBatch(pool!, mailer, { now });
    expect(missing.skipped).toBe(1);
    expect(messages).toHaveLength(0);
    await query("UPDATE document_reminders SET status = 'sending' WHERE document_id = 'doc-1'");
    const uncertain = await runReminderBatch(pool!, mailer, { now: new Date('2027-01-01T02:00:00Z') });
    expect(uncertain.skipped).toBe(1);
    expect(messages).toHaveLength(0);
    const status = await query("SELECT status FROM document_reminders WHERE document_id = 'doc-1'");
    expect(status.rows[0].status).toBe('sending');
  });

  it('chiffre le secret SMTP hors sauvegarde et désactive les envois après restauration', async () => {
    await applySchema();
    await query(seedSql);
    const previousKey = process.env.SMTP_CREDENTIALS_KEY;
    process.env.SMTP_CREDENTIALS_KEY = Buffer.alloc(32, 19).toString('base64');
    const server = await startFakeSmtpServer('plain');
    const input = { provider: 'custom' as const, host: '127.0.0.1', port: server.port, secure: false, startTls: false, username: 'smtp-user', fromAddress: 'sender@example.test', fromName: 'Test SMTP', heloName: 'localhost', timeoutMs: 5000, enabled: true, password: 'secret-smtp-integration' };
    try {
      const saved = await saveSmtpSettings(pool!, demoData.company, input);
      expect(saved).toMatchObject({ hasPassword: true, enabled: true, host: '127.0.0.1' });
      expect(JSON.stringify(saved)).not.toContain(input.password);
      const secret = await query('SELECT ciphertext, iv, tag FROM smtp_secrets WHERE company_id = $1', ['default']);
      expect(secret.rows).toHaveLength(1);
      expect(JSON.stringify(secret.rows[0])).not.toContain(input.password);
      const backup = await jsonBackup();
      expect(backup.tables.smtp_settings).toHaveLength(1);
      expect(backup.tables.smtp_secrets).toBeUndefined();
      expect(JSON.stringify(backup)).not.toContain(input.password);
      expect(JSON.stringify(backup)).not.toContain(secret.rows[0].ciphertext);
      const loaded = await loadSmtpRuntimeConfig(pool!);
      expect(loaded.config).toMatchObject({ host: '127.0.0.1', user: 'smtp-user', password: input.password });
      await expect(saveSmtpSettings(pool!, demoData.company, { ...input, provider: 'brevo', password: '' })).rejects.toThrow(/Saisissez le mot de passe SMTP/);
      expect((await loadSmtpRuntimeConfig(pool!)).config).toMatchObject({ host: '127.0.0.1', user: 'smtp-user', password: input.password });
      const tested = await testSmtpSettings(pool!, demoData.company, 'owner@example.test');
      expect(tested.sent).toBe(true);
      expect(server.messages).toHaveLength(1);
      expect(server.commands).toContain('RCPT TO:<owner@example.test>');
      expect(server.messages[0]).toContain('aucune donnée client ou facture');
      expect(server.messages[0]).not.toContain('FAC-');

      await restoreBackup(pool!, backup);
      const restored = await query('SELECT enabled FROM smtp_settings WHERE company_id = $1', ['default']);
      expect(restored.rows[0].enabled).toBe(false);
      expect((await query('SELECT COUNT(*)::int AS count FROM smtp_secrets')).rows[0].count).toBe(1);
      expect((await loadSmtpRuntimeConfig(pool!)).config).toBeNull();

      const reenabled = await saveSmtpSettings(pool!, demoData.company, { ...input, password: '' });
      expect(reenabled.hasPassword).toBe(true);
      expect((await loadSmtpRuntimeConfig(pool!)).config?.password).toBe(input.password);
      await deleteSmtpSettings(pool!);
      expect((await query('SELECT COUNT(*)::int AS count FROM smtp_settings')).rows[0].count).toBe(0);
      expect((await query('SELECT COUNT(*)::int AS count FROM smtp_secrets')).rows[0].count).toBe(0);
    } finally {
      await server.close();
      if (previousKey === undefined) delete process.env.SMTP_CREDENTIALS_KEY;
      else process.env.SMTP_CREDENTIALS_KEY = previousKey;
    }
  });

  it('produit une sauvegarde automatisée chiffrée et restaurable', async () => {
    await applySchema();
    await query(seedSql);
    const directory = await mkdtemp(join(tmpdir(), 'factufacile-postgres-backup-'));
    try {
      const key = Buffer.alloc(32, 7);
      const metadata = await executeBackup(pool!, { directory, key, retentionDays: 30, now: new Date('2027-01-02T03:04:05.006Z') });
      const raw = await readFile(join(directory, metadata.file), 'utf8');
      expect(raw).not.toContain('Atelier Nova');
      expect(await readBackupStatus(directory)).toMatchObject({ lastError: null, file: metadata.file, sha256: metadata.sha256, size: metadata.size });
      const payload = await readEncryptedBackup(directory, metadata.file, key);
      await query("DELETE FROM documents WHERE id = 'doc-1'");
      await restoreBackup(pool!, payload);
      const result = await query("SELECT (SELECT COUNT(*)::int FROM documents) AS documents, (SELECT COUNT(*)::int FROM document_lines) AS lines");
      expect(result.rows[0]).toEqual({ documents: 1, lines: 2 });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
