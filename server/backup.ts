import type { Pool, PoolClient } from 'pg';
import { recordAudit } from './audit';
import { creditOriginError } from '../src/lib/fiscal';
import type { BusinessDocument } from '../src/types';

const companyId = 'default';

type Row = Record<string, unknown>;
export interface BackupPayload {
  version: 1;
  format: 'postgresql';
  exportedAt: string;
  tables: Record<string, Row[]>;
}

interface TableDefinition {
  name: string;
  columns: string[];
  query: string;
  deleteQuery: string;
}

const columns = (names: string[]) => names;
const selectColumns = (names: string[]) => names.map((name) => `t.${name}`).join(', ');
const definition = (name: string, tableColumns: string[], from: string, deleteQuery: string): TableDefinition => ({
  name,
  columns: tableColumns,
  query: `SELECT ${selectColumns(tableColumns)} FROM ${from}`,
  deleteQuery,
});

const definitions: TableDefinition[] = [
  definition('companies', columns(['id', 'profile', 'setup_completed', 'owner_name', 'profession', 'professional_id', 'practice_type', 'retention_years', 'name', 'legal_name', 'siren', 'siret', 'vat_number', 'regime', 'address', 'postal_code', 'city', 'email', 'phone', 'invoice_prefix', 'payment_delay', 'customer_account', 'sales_account', 'vat_account', 'bank_account', 'sales_journal', 'bank_journal', 'email_notifications', 'automatic_reminders', 'late_penalty', 'pdp', 'created_at', 'updated_at']), 'companies t WHERE t.id = $1', ''),
  definition('parties', columns(['id', 'company_id', 'kind', 'name', 'contact', 'email', 'phone', 'address', 'postal_code', 'city', 'country', 'siren', 'siret', 'vat_number', 'regime', 'status', 'tags', 'consent', 'consent_date', 'retention_until', 'notes', 'created_at', 'last_activity', 'total_billed', 'updated_at']), 'parties t WHERE t.company_id = $1', 'DELETE FROM parties WHERE company_id = $1'),
  definition('consent_records', columns(['id', 'party_id', 'purpose', 'granted', 'source', 'recorded_at', 'expires_at']), 'consent_records t JOIN parties p ON p.id = t.party_id WHERE p.company_id = $1', 'DELETE FROM consent_records WHERE party_id IN (SELECT id FROM parties WHERE company_id = $1)'),
  definition('gdpr_requests', columns(['id', 'party_id', 'request_type', 'status', 'details', 'requested_at', 'completed_at']), 'gdpr_requests t JOIN parties p ON p.id = t.party_id WHERE p.company_id = $1', 'DELETE FROM gdpr_requests WHERE party_id IN (SELECT id FROM parties WHERE company_id = $1)'),
  definition('events', columns(['id', 'company_id', 'party_id', 'party_name', 'title', 'type', 'event_date', 'start_time', 'end_time', 'location', 'status', 'description', 'amount', 'created_at', 'updated_at']), 'events t WHERE t.company_id = $1', 'DELETE FROM events WHERE company_id = $1'),
  definition('documents', columns(['id', 'company_id', 'party_id', 'party_name', 'kind', 'number', 'issue_date', 'due_date', 'status', 'regime', 'notes', 'payment_method', 'origin_document_id', 'created_at', 'sent_at', 'paid_at', 'updated_at']), 'documents t WHERE t.company_id = $1', 'DELETE FROM documents WHERE company_id = $1'),
  definition('document_lines', columns(['id', 'document_id', 'position', 'description', 'quantity', 'unit_price', 'vat_rate', 'vat_category', 'vat_exemption_reason']), 'document_lines t JOIN documents d ON d.id = t.document_id WHERE d.company_id = $1', 'DELETE FROM document_lines WHERE document_id IN (SELECT id FROM documents WHERE company_id = $1)'),
  definition('document_payments', columns(['id', 'document_id', 'amount', 'payment_date', 'method', 'reference', 'created_at']), 'document_payments t JOIN documents d ON d.id = t.document_id WHERE d.company_id = $1', 'DELETE FROM document_payments WHERE document_id IN (SELECT id FROM documents WHERE company_id = $1)'),
  definition('document_reminders', columns(['id', 'document_id', 'recipient', 'status', 'error', 'message_id', 'attempted_at', 'sent_at', 'created_at', 'updated_at']), 'document_reminders t JOIN documents d ON d.id = t.document_id WHERE d.company_id = $1', 'DELETE FROM document_reminders WHERE document_id IN (SELECT id FROM documents WHERE company_id = $1)'),
  definition('pdp_events', columns(['id', 'company_id', 'document_id', 'actor', 'status', 'provider_reference', 'note', 'occurred_at', 'recorded_at']), 'pdp_events t WHERE t.company_id = $1', 'DELETE FROM pdp_events WHERE company_id = $1'),
  definition('smtp_settings', columns(['id', 'company_id', 'provider', 'host', 'port', 'secure', 'start_tls', 'username', 'from_address', 'from_name', 'helo_name', 'timeout_ms', 'enabled', 'created_at', 'updated_at']), 'smtp_settings t WHERE t.company_id = $1', 'DELETE FROM smtp_settings WHERE company_id = $1'),
  definition('catalog_items', columns(['id', 'company_id', 'name', 'description', 'kind', 'unit', 'unit_price', 'vat_rate', 'active', 'created_at', 'updated_at']), 'catalog_items t WHERE t.company_id = $1', 'DELETE FROM catalog_items WHERE company_id = $1'),
  definition('exports', columns(['id', 'company_id', 'name', 'format', 'status', 'size', 'created_at']), 'exports t WHERE t.company_id = $1', 'DELETE FROM exports WHERE company_id = $1'),
  definition('audit_logs', columns(['id', 'company_id', 'actor', 'action', 'entity_type', 'entity_id', 'payload', 'created_at']), 'audit_logs t WHERE t.company_id = $1', 'DELETE FROM audit_logs WHERE company_id = $1'),
];

const deleteOrder = ['gdpr_requests', 'consent_records', 'document_reminders', 'pdp_events', 'document_payments', 'document_lines', 'documents', 'events', 'catalog_items', 'exports', 'smtp_settings', 'parties'];

const tableColumnDefaults: Record<string, Row> = {
  companies: {
    customer_account: '411000',
    sales_account: '707000',
    vat_account: '445710',
    bank_account: '512000',
    sales_journal: 'VT',
    bank_journal: 'BQ',
    email_notifications: false,
    automatic_reminders: false,
  },
  documents: { origin_document_id: null },
  document_lines: { vat_category: null, vat_exemption_reason: '' },
};

const columnDefaults = (table: string) => tableColumnDefaults[table] ?? {};

export const listBackupTables = () => definitions.map((definition) => ({ name: definition.name, columns: [...definition.columns] }));

const normalizeBackupTables = (payload: BackupPayload): BackupPayload => ({ ...payload, tables: { document_reminders: [], pdp_events: [], smtp_settings: [], ...payload.tables } });

export const backupValidationError = (payload: BackupPayload) => {
  if (!payload || payload.version !== 1 || payload.format !== 'postgresql' || !payload.tables || typeof payload.tables !== 'object') return 'Format de sauvegarde invalide.';
  payload = normalizeBackupTables(payload);
  for (const table of Object.keys(payload.tables)) if (!definitions.some((definition) => definition.name === table)) return `Table non autorisée : ${table}.`;
  for (const definition of definitions) {
    const rows = payload.tables[definition.name];
    if (!Array.isArray(rows)) return `Table absente ou invalide : ${definition.name}.`;
    if (definition.name === 'companies' && (rows.length !== 1 || rows[0]?.id !== companyId)) return 'La sauvegarde doit contenir exactement l’entreprise courante.';
    for (const row of rows) {
      if (!row || typeof row !== 'object' || Array.isArray(row) || typeof row.id !== 'string' || !row.id) return `Ligne invalide dans ${definition.name}.`;
      if ('company_id' in row && row.company_id !== companyId) return `Entreprise invalide dans ${definition.name}.`;
      for (const column of definition.columns) if (!(column in row) && !(column in columnDefaults(definition.name))) return `Colonne ${column} absente dans ${definition.name}.`;
      for (const column of Object.keys(row)) if (!definition.columns.includes(column)) return `Colonne non autorisée dans ${definition.name} : ${column}.`;
    }
  }
  const partyIds = new Set(payload.tables.parties.map((row) => row.id));
  const documentIds = new Set(payload.tables.documents.map((row) => row.id));
  const documentRows = new Map(payload.tables.documents.map((row) => [row.id, row]));
  const backupDocument = (row: Row | undefined) => row ?({
    id: row.id,
    kind: row.kind,
    status: String(row.status ?? ''),
    number: String(row.number ?? ''),
    partyId: String(row.party_id ?? ''),
    partyName: String(row.party_name ?? ''),
    issueDate: row.issue_date instanceof Date ? row.issue_date.toISOString().slice(0, 10) : String(row.issue_date ?? '').slice(0, 10),
    originDocumentId: row.origin_document_id ? String(row.origin_document_id) : undefined,
  } as BusinessDocument) : undefined;
  for (const row of payload.tables.documents) {
    const originId = row.origin_document_id ? String(row.origin_document_id) : undefined;
    if (!originId) continue;
    if (!documentIds.has(originId)) return 'Référence de facture d’origine invalide dans documents.';
    const originError = creditOriginError(backupDocument(row)!, backupDocument(documentRows.get(originId)));
    if (originError) return `${originError} Sauvegarde documents invalide.`;
  }
  for (const definition of definitions) {
    for (const row of payload.tables[definition.name]) {
      if ('party_id' in row && row.party_id && !partyIds.has(String(row.party_id))) return `Référence client invalide dans ${definition.name}.`;
      if (['document_lines', 'document_payments', 'document_reminders', 'pdp_events'].includes(definition.name) && !documentIds.has(String(row.document_id))) return `Référence facture invalide dans ${definition.name}.`;
    }
  }
  return '';
};

export const createBackup = async (pool: Pool): Promise<BackupPayload> => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const tables: Record<string, Row[]> = {};
    for (const definition of definitions) {
      const result = await client.query(definition.query, [companyId]);
      tables[definition.name] = result.rows as Row[];
    }
    await client.query('COMMIT');
    return { version: 1, format: 'postgresql', exportedAt: new Date().toISOString(), tables };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

const databaseValue = (value: unknown) => {
  if (value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (value !== null && typeof value === 'object') return JSON.stringify(value);
  return value;
};

const insertRow = async (client: PoolClient, definition: TableDefinition, row: Row) => {
  const names = definition.columns;
  const defaults = columnDefaults(definition.name);
  const values = names.map((name) => databaseValue(row[name] === undefined ? defaults[name] : row[name]));
  const updates = names.filter((name) => name !== 'id').map((name) => `${name} = EXCLUDED.${name}`).join(', ');
  await client.query(`INSERT INTO ${definition.name} (${names.join(', ')}) VALUES (${names.map((_, index) => `$${index + 1}`).join(', ')}) ON CONFLICT (id) DO UPDATE SET ${updates}`, values);
};

export const restoreBackup = async (pool: Pool, payload: BackupPayload, actor = 'system') => {
  const validationError = backupValidationError(payload);
  if (validationError) throw new Error(validationError);
  payload = normalizeBackupTables(payload);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const name of deleteOrder) {
      const definition = definitions.find((current) => current.name === name)!;
      await client.query(definition.deleteQuery, [companyId]);
    }
    const counts: Record<string, number> = {};
    for (const definition of definitions) {
      const rows = payload.tables[definition.name];
      if (definition.name === 'audit_logs') {
        counts[definition.name] = 0;
        continue;
      }
      for (const row of rows) await insertRow(client, definition, row);
      counts[definition.name] = rows.length;
    }
    await client.query('UPDATE smtp_settings SET enabled = false WHERE company_id = $1', [companyId]);
    await recordAudit(client, { actor, action: 'restore', entityType: 'backup', entityId: 'all', payload: counts });
    await client.query('COMMIT');
    return counts;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};
