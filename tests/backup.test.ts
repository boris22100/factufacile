import { describe, expect, it } from 'vitest';
import type { Pool, PoolClient } from 'pg';
import { backupValidationError, listBackupTables, restoreBackup, type BackupPayload } from '../server/backup';

const makePayload = (): BackupPayload => {
  const definitions = listBackupTables();
  const tables: BackupPayload['tables'] = Object.fromEntries(definitions.map((definition) => [definition.name, []]));
  const row = (table: string, id: string, values: Record<string, unknown> = {}) => {
    const definition = definitions.find((current) => current.name === table)!;
    return { ...Object.fromEntries(definition.columns.map((column) => [column, null])), id, ...values };
  };
  tables.companies = [row('companies', 'default')];
  tables.parties = [row('parties', 'party-1', { company_id: 'default' })];
  tables.documents = [row('documents', 'doc-1', { company_id: 'default', party_id: 'party-1' })];
  tables.document_lines = [row('document_lines', 'line-1', { document_id: 'doc-1' })];
  tables.document_payments = [row('document_payments', 'payment-1', { document_id: 'doc-1' })];
  tables.document_reminders = [row('document_reminders', 'reminder-1', { document_id: 'doc-1', status: 'sent' })];
  tables.pdp_events = [row('pdp_events', 'pdp-1', { company_id: 'default', document_id: 'doc-1', status: 'transmitted' })];
  return { version: 1, format: 'postgresql', exportedAt: new Date().toISOString(), tables };
};

describe('validation des sauvegardes', () => {
  it('accepte une sauvegarde complète avec des références cohérentes', () => {
    expect(backupValidationError(makePayload())).toBe('');
  });

  it('accepte une ancienne sauvegarde sans les colonnes ajoutées', () => {
    const payload = makePayload();
    for (const column of ['customer_account', 'sales_account', 'vat_account', 'bank_account', 'sales_journal', 'bank_journal', 'email_notifications', 'automatic_reminders']) delete payload.tables.companies[0][column];
    expect(backupValidationError(payload)).toBe('');
  });
  it('accepte une ancienne sauvegarde sans historique de relances', () => {
    const payload = makePayload();
    delete payload.tables.document_reminders;
    expect(backupValidationError(payload)).toBe('');
    expect(payload.tables.document_reminders).toBeUndefined();
  });
  it('accepte une ancienne sauvegarde sans historique PDP', () => {
    const payload = makePayload();
    delete payload.tables.pdp_events;
    expect(backupValidationError(payload)).toBe('');
  });
  it('refuse les colonnes inconnues et les changements d’entreprise', () => {
    const unknown = makePayload();
    unknown.tables.parties[0].unexpected = 'value';
    expect(backupValidationError(unknown)).toContain('non autorisée');
    const otherCompany = makePayload();
    otherCompany.tables.parties[0].company_id = 'other';
    expect(backupValidationError(otherCompany)).toContain('Entreprise invalide');
    const unknownTable = makePayload();
    unknownTable.tables.users = [];
    expect(backupValidationError(unknownTable)).toContain('Table non autorisée');
  });

  it('refuse les références clients ou factures hors sauvegarde', () => {
    const payload = makePayload();
    payload.tables.document_lines[0].document_id = 'other-document';
    expect(backupValidationError(payload)).toContain('Référence facture invalide');
  });
});

describe('restauration transactionnelle', () => {
  const fakePool = (failOnParties = false) => {
    const queries: { text: string; values?: unknown[] }[] = [];
    let released = false;
    const client = {
      query: async (text: string, values?: unknown[]) => {
        queries.push({ text, values });
        if (failOnParties && text.startsWith('INSERT INTO parties')) throw new Error('database failure');
        return { rows: [] };
      },
      release: () => { released = true; },
    } as unknown as PoolClient;
    const pool = { connect: async () => client } as unknown as Pool;
    return { pool, queries, released: () => released };
  };

  it('supprime puis réinsère les données dans une transaction validée', async () => {
    const { pool, queries, released } = fakePool();
    const counts = await restoreBackup(pool, makePayload());
    expect(counts.companies).toBe(1);
    expect(counts.document_payments).toBe(1);
    expect(counts.document_reminders).toBe(1);
    expect(counts.pdp_events).toBe(1);
    expect(queries[0].text).toBe('BEGIN');
    expect(queries.some((query) => query.text.startsWith('DELETE FROM documents'))).toBe(true);
    expect(queries.some((query) => query.text.startsWith('INSERT INTO document_payments'))).toBe(true);
    expect(queries.some((query) => query.text.includes('ON CONFLICT (id) DO UPDATE'))).toBe(true);
    expect(queries[queries.length - 1].text).toBe('COMMIT');
    expect(released()).toBe(true);
  });

  it('applique les valeurs comptables par défaut aux anciennes sauvegardes', async () => {
    const payload = makePayload();
    const defaults: Record<string, string> = { customer_account: '411000', sales_account: '707000', vat_account: '445710', bank_account: '512000', sales_journal: 'VT', bank_journal: 'BQ' };
    for (const column of Object.keys(defaults)) delete payload.tables.companies[0][column];
    const { pool, queries } = fakePool();
    await restoreBackup(pool, payload);
    const insert = queries.find((query) => query.text.startsWith('INSERT INTO companies'))!;
    const columns = listBackupTables().find((table) => table.name === 'companies')!.columns;
    for (const [column, value] of Object.entries(defaults)) expect(insert.values?.[columns.indexOf(column)]).toBe(value);
  });

  it('conserve le journal local et ignore les journaux importés', async () => {
    const payload = makePayload();
    payload.tables.audit_logs = [{ id: 'log-imported', company_id: 'default', actor: 'other', action: 'fake', entity_type: 'auth', entity_id: 'x', payload: {}, created_at: null }];
    const { pool, queries } = fakePool();
    const counts = await restoreBackup(pool, payload, 'user-1');
    expect(counts.audit_logs).toBe(0);
    expect(queries.some((query) => query.text.startsWith('DELETE FROM audit_logs'))).toBe(false);
    const inserts = queries.filter((query) => query.text.startsWith('INSERT INTO audit_logs'));
    expect(inserts).toHaveLength(1);
    expect(inserts[0].values?.slice(1, 3)).toEqual(['user-1', 'restore']);
  });

  it('annule toute la restauration en cas d’erreur SQL', async () => {
    const { pool, queries, released } = fakePool(true);
    await expect(restoreBackup(pool, makePayload())).rejects.toThrow('database failure');
    expect(queries.some((query) => query.text === 'ROLLBACK')).toBe(true);
    expect(queries.some((query) => query.text === 'COMMIT')).toBe(false);
    expect(released()).toBe(true);
  });

  it('ne se connecte pas à la base lorsque le fichier est invalide', async () => {
    const payload = makePayload();
    payload.tables.parties = null as unknown as [];
    let connections = 0;
    const pool = { connect: async () => { connections += 1; throw new Error('ne doit pas arriver'); } } as unknown as Pool;
    await expect(restoreBackup(pool, payload)).rejects.toThrow('Table absente');
    expect(connections).toBe(0);
  });
});
