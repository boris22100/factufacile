import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { createBackup, restoreBackup, type BackupPayload } from '../server/backup';
import { executeBackup } from '../server/backup-job';
import { readBackupStatus, readEncryptedBackup } from '../server/backup-vault';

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
    const result = await query("SELECT name, customer_account, sales_account, vat_account, bank_account, sales_journal, bank_journal FROM companies WHERE id = 'default'");
    expect(result.rows).toEqual([{ name: 'Ancienne structure', customer_account: '411000', sales_account: '707000', vat_account: '445710', bank_account: '512000', sales_journal: 'VT', bank_journal: 'BQ' }]);
    const count = await query('SELECT COUNT(*)::int AS count FROM companies');
    expect(count.rows[0].count).toBe(1);
  });

  it('restaure les données métier et conserve les utilisateurs et sessions', async () => {
    await applySchema();
    await query(seedSql);
    await query("INSERT INTO document_payments (id, document_id, amount, payment_date, method, reference) VALUES ('payment-1', 'doc-1', 500, '2026-12-29', 'Virement', 'TR-1')");
    await query("INSERT INTO users (id, company_id, name, email, password_hash, role) VALUES ('user-1', 'default', 'Propriétaire', 'owner@example.test', 'hash-de-test', 'owner')");
    await query("INSERT INTO sessions (token_hash, user_id, csrf_token, expires_at) VALUES ('token-de-test', 'user-1', 'csrf-de-test', '2099-01-01T00:00:00Z')");
    const backup = await jsonBackup();
    expect(backup.tables.companies).toHaveLength(1);
    expect(backup.tables.document_lines).toHaveLength(2);
    expect(backup.tables.document_payments).toHaveLength(1);
    expect(backup.tables.users).toBeUndefined();
    expect(backup.tables.sessions).toBeUndefined();

    await query("UPDATE companies SET name = 'Nom modifié' WHERE id = 'default'");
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
    const company = await query("SELECT name, customer_account, sales_journal FROM companies WHERE id = 'default'");
    expect(company.rows[0]).toEqual({ name: 'Atelier Nova', customer_account: '411000', sales_journal: 'VT' });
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

  it('applique les valeurs par défaut aux anciennes sauvegardes comptables', async () => {
    await applySchema();
    await query(seedSql);
    await query("UPDATE companies SET customer_account = '411111', sales_account = '707111', vat_account = '445711', bank_account = '512111', sales_journal = 'VE', bank_journal = 'BA' WHERE id = 'default'");
    const backup = await jsonBackup();
    for (const column of ['customer_account', 'sales_account', 'vat_account', 'bank_account', 'sales_journal', 'bank_journal']) delete backup.tables.companies[0][column];
    await restoreBackup(pool!, backup);
    const result = await query("SELECT customer_account, sales_account, vat_account, bank_account, sales_journal, bank_journal FROM companies WHERE id = 'default'");
    expect(result.rows[0]).toEqual({ customer_account: '411000', sales_account: '707000', vat_account: '445710', bank_account: '512000', sales_journal: 'VT', bank_journal: 'BQ' });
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
