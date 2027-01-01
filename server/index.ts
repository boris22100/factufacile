import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import { Pool, type PoolClient } from 'pg';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { demoData } from '../src/data';
import { AuthService, type AuthRequest } from './auth';
import { AuditError, listAuditLogs, recordAudit } from './audit';
import { createReminderScheduler } from './reminder-scheduler';
import { deleteSmtpSettings, getSmtpSettings, saveSmtpSettings, SmtpSettingsError, testSmtpSettings } from './smtp-settings';
import { backupValidationError, createBackup, restoreBackup, type BackupPayload } from './backup';
import { decryptBackup, readBackupKey } from './backup-vault';
import { documentTotals } from '../src/lib/utils';
import { mapPdpEvent, PdpError, recordPdpEvent } from './pdp';
import { accountingExportError, documentsToFec } from '../src/lib/accounting';
import { documentFiscalError } from '../src/lib/fiscal';
import { canUsePartyKind, companySetupError, normalizeCompany } from '../src/lib/workspace';
import type { AppData, BusinessDocument, CalendarEvent, CatalogItem, Company, DocumentLine, DocumentPayment, ExportRecord, Party, SmtpSettingsInput } from '../src/types';

const app = express();
if (process.env.TRUST_PROXY === 'true') app.set('trust proxy', 1);
const pool = process.env.DATABASE_URL ? new Pool({ connectionString: process.env.DATABASE_URL, max: 10 }) : null;
const demoModeAllowed = process.env.ALLOW_DEMO_MODE !== 'false';
const authRequired = process.env.AUTH_REQUIRED ? process.env.AUTH_REQUIRED === 'true' : process.env.NODE_ENV === 'production';
const auth = new AuthService(pool, authRequired);
const reminderScheduler = pool ? createReminderScheduler(pool) : null;
const companyId = 'default';
const requestActor = (req: Request) => (req as AuthRequest).authUser?.id ?? 'system';
let memoryData: AppData = JSON.parse(JSON.stringify(demoData)) as AppData;
type Row = Record<string, any>;

app.use('/api', auth.optional);
app.use('/api', auth.requireAuth);

app.get('/api/backup', auth.requireOwner, async (req, res, next) => {
  try {
    if (!pool || !await useDatabase()) { res.status(503).json({ error: 'Sauvegarde PostgreSQL indisponible.' }); return; }
    const backup = await createBackup(pool);
    await recordAudit(pool, { actor: requestActor(req), action: 'backup_export', entityType: 'backup', entityId: 'manual', payload: { format: 'json' } });
    res.setHeader('Content-Disposition', `attachment; filename="factufacile-backup-${new Date().toISOString().slice(0, 10)}.json"`);
    res.type('application/json').send(JSON.stringify(backup));
  } catch (error) {
    next(error);
  }
});
app.post('/api/backup/restore', auth.requireOwner, express.json({ limit: '25mb' }), async (req, res, next) => {
  try {
    if (!pool || !await useDatabase()) { res.status(503).json({ error: 'Restauration PostgreSQL indisponible.' }); return; }
    const body = req.body as { format?: string };
    let payload: BackupPayload;
    if (body?.format === 'factufacile-backup-encrypted') {
      if (!process.env.BACKUP_ENCRYPTION_KEY) { res.status(503).json({ error: 'Restauration chiffrée non configurée.' }); return; }
      try { payload = decryptBackup(JSON.stringify(body), readBackupKey(process.env.BACKUP_ENCRYPTION_KEY)); }
      catch { res.status(400).json({ error: 'Sauvegarde chiffrée invalide ou clé incorrecte.' }); return; }
    } else payload = body as BackupPayload;
    const validationError = backupValidationError(payload);
    if (validationError) { res.status(400).json({ error: validationError }); return; }
    res.json({ restored: await restoreBackup(pool, payload, requestActor(req)) });
  } catch (error) {
    next(error);
  }
});

app.use(express.json({ limit: '1mb' }));
app.use('/api', auth.router());

const cloneDemo = () => JSON.parse(JSON.stringify(demoData)) as AppData;
const dateOnly = (value: unknown) => {
  if (!value) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
};
const dateTime = (value: unknown) => {
  if (!value) return '';
  if (value instanceof Date) return value.toISOString();
  return String(value);
};
const nullable = (value: string) => value ? value : null;
const mapCompany = (row: Row): Company => normalizeCompany({
  profile: row.profile ?? 'business',
  setupCompleted: row.setup_completed ?? true,
  ownerName: row.owner_name ?? 'Responsable',
  profession: row.profession ?? '',
  professionalId: row.professional_id ?? '',
  practiceType: row.practice_type ?? '',
  retentionYears: Number(row.retention_years ?? 3),
  name: row.name,
  legalName: row.legal_name,
  siren: row.siren,
  siret: row.siret,
  vatNumber: row.vat_number,
  regime: row.regime,
  address: row.address,
  postalCode: row.postal_code,
  city: row.city,
  email: row.email,
  phone: row.phone,
  invoicePrefix: row.invoice_prefix,
  paymentDelay: Number(row.payment_delay),
  customerAccount: row.customer_account ?? '411000',
  salesAccount: row.sales_account ?? '707000',
  vatAccount: row.vat_account ?? '445710',
  bankAccount: row.bank_account ?? '512000',
  salesJournal: row.sales_journal ?? 'VT',
  bankJournal: row.bank_journal ?? 'BQ',
  emailNotifications: row.email_notifications ?? false,
  automaticReminders: row.automatic_reminders ?? false,
  latePenalty: row.late_penalty,
  pdp: row.pdp,
});
const mapParty = (row: Row): Party => ({
  id: row.id, kind: row.kind, name: row.name, contact: row.contact, email: row.email, phone: row.phone,
  address: row.address, postalCode: row.postal_code, city: row.city, country: row.country, siren: row.siren,
  siret: row.siret, vatNumber: row.vat_number, regime: row.regime, status: row.status, tags: Array.isArray(row.tags) ? row.tags : [],
  consent: row.consent, consentDate: dateOnly(row.consent_date), retentionUntil: dateOnly(row.retention_until), notes: row.notes,
  createdAt: dateTime(row.created_at), lastActivity: dateOnly(row.last_activity), totalBilled: Number(row.total_billed),
});
const mapEvent = (row: Row): CalendarEvent => ({
  id: row.id, title: row.title, type: row.type, partyId: row.party_id ?? '', partyName: row.party_name,
  date: dateOnly(row.event_date), start: row.start_time, end: row.end_time, location: row.location,
  status: row.status, description: row.description, amount: Number(row.amount),
});
const mapCatalogItem = (row: Row): CatalogItem => ({ id: row.id, name: row.name, description: row.description, kind: row.kind, unit: row.unit, unitPrice: Number(row.unit_price), vatRate: Number(row.vat_rate), active: row.active, createdAt: dateTime(row.created_at) });
const mapLine = (row: Row): DocumentLine => ({ id: row.id, description: row.description, quantity: Number(row.quantity), unitPrice: Number(row.unit_price), vatRate: Number(row.vat_rate), vatCategory: row.vat_category ?? undefined, vatExemptionReason: row.vat_exemption_reason ?? '' });
const mapPayment = (row: Row): DocumentPayment => ({ id: row.id, amount: Number(row.amount), date: dateOnly(row.payment_date), method: row.method, reference: row.reference, createdAt: dateTime(row.created_at) });
const mapDocument = (row: Row, lines: Row[], payments: Row[]): BusinessDocument => ({
  id: row.id, kind: row.kind, number: row.number, partyId: row.party_id ?? '', partyName: row.party_name,
  issueDate: dateOnly(row.issue_date), dueDate: dateOnly(row.due_date), status: row.status, regime: row.regime,
  lines: lines.filter((line) => line.document_id === row.id).sort((a, b) => a.position - b.position).map(mapLine),
  payments: payments.filter((payment) => payment.document_id === row.id).sort((a, b) => String(a.payment_date).localeCompare(String(b.payment_date))).map(mapPayment),
  notes: row.notes, paymentMethod: row.payment_method, originDocumentId: row.origin_document_id ?? undefined, createdAt: dateTime(row.created_at), sentAt: dateTime(row.sent_at) || undefined, paidAt: dateTime(row.paid_at) || undefined,
});
const mapExport = (row: Row): ExportRecord => ({ id: row.id, name: row.name, format: row.format, date: dateTime(row.created_at), status: row.status, size: row.size });
const documentPaymentError = (document: BusinessDocument) => {
  const payments = document.payments ?? [];
  for (const payment of payments) {
    if (!payment.id || !payment.date || !Number.isFinite(payment.amount) || payment.amount <= 0) return 'Identifiant, date et montant positif requis pour chaque paiement';
  }
  const paid = payments.reduce((sum, payment) => sum + payment.amount, 0);
  const total = documentTotals(document).total;
  if (paid > total + 0.001) return 'Le total des paiements dépasse le total du document';
  if (document.status === 'Payée' && payments.length > 0 && paid < total - 0.001) return 'Le statut Payée est incompatible avec un historique de paiement partiel';
  return '';
};
const catalogItemError = (item: CatalogItem) => {
  if (!item.name?.trim() || !['Produit', 'Prestation'].includes(item.kind)) return 'Nom et type d’article requis';
  if (!item.unit?.trim() || !Number.isFinite(item.unitPrice) || item.unitPrice < 0) return 'Unité et prix unitaire valide requis';
  if (![0, 2.1, 5.5, 10, 20].includes(item.vatRate)) return 'Taux de TVA invalide';
  return '';
};

async function databaseAvailable() {
  if (!pool) return false;
  try {
    const result = await pool.query('SELECT 1 FROM companies WHERE id = $1 LIMIT 1', [companyId]);
    return result.rowCount === 1;
  } catch {
    return false;
  }
}

async function useDatabase() {
  const available = await databaseAvailable();
  if (available) return true;
  if (!demoModeAllowed) throw new Error('PostgreSQL externe non initialisé ou indisponible');
  return false;
}

async function readPostgresData(): Promise<AppData> {
  if (!pool) throw new Error('PostgreSQL non configuré');
  const companyResult = await pool.query('SELECT * FROM companies WHERE id = $1', [companyId]);
  if (!companyResult.rows[0]) return cloneDemo();
  const [partiesResult, eventsResult, documentsResult, linesResult, paymentsResult, catalogResult, exportsResult, pdpEventsResult] = await Promise.all([
    pool.query('SELECT * FROM parties WHERE company_id = $1 ORDER BY created_at DESC', [companyId]),
    pool.query('SELECT * FROM events WHERE company_id = $1 ORDER BY event_date, start_time', [companyId]),
    pool.query('SELECT * FROM documents WHERE company_id = $1 ORDER BY created_at DESC', [companyId]),
    pool.query('SELECT * FROM document_lines WHERE document_id IN (SELECT id FROM documents WHERE company_id = $1) ORDER BY position', [companyId]),
    pool.query('SELECT * FROM document_payments WHERE document_id IN (SELECT id FROM documents WHERE company_id = $1) ORDER BY payment_date, created_at', [companyId]),
    pool.query('SELECT * FROM catalog_items WHERE company_id = $1 ORDER BY created_at DESC', [companyId]),
    pool.query('SELECT * FROM exports WHERE company_id = $1 ORDER BY created_at DESC', [companyId]),
    pool.query('SELECT * FROM pdp_events WHERE company_id = $1 ORDER BY occurred_at, recorded_at', [companyId]),
  ]);
  return {
    company: mapCompany(companyResult.rows[0]),
    parties: partiesResult.rows.map(mapParty),
    events: eventsResult.rows.map(mapEvent),
    documents: documentsResult.rows.map((row) => mapDocument(row, linesResult.rows, paymentsResult.rows)),
    catalog: catalogResult.rows.map(mapCatalogItem),
    exports: exportsResult.rows.map(mapExport),
    pdpEvents: pdpEventsResult.rows.map(mapPdpEvent),
  };
}

async function getData() {
  if (await useDatabase()) {
    try { return await readPostgresData(); } catch (error) { if (!demoModeAllowed) throw error; }
  }
  return memoryData;
}

async function audit(client: PoolClient | Pool, action: string, entityType: string, entityId: string, actor = 'api', payload: Record<string, unknown> = {}) {
  await recordAudit(client, { actor, action, entityType, entityId, payload });
}

async function upsertParty(party: Party) {
  if (!pool) return;
  const values = [party.id, companyId, party.kind, party.name, party.contact, party.email, party.phone, party.address, party.postalCode, party.city, party.country, party.siren, party.siret, party.vatNumber, party.regime, party.status, JSON.stringify(party.tags), party.consent, nullable(party.consentDate), nullable(party.retentionUntil), party.notes, party.createdAt || new Date().toISOString(), nullable(party.lastActivity), party.totalBilled];
  await pool.query(`INSERT INTO parties (id, company_id, kind, name, contact, email, phone, address, postal_code, city, country, siren, siret, vat_number, regime, status, tags, consent, consent_date, retention_until, notes, created_at, last_activity, total_billed)
    VALUES (${values.map((_, index) => `$${index + 1}`).join(', ')})
    ON CONFLICT (id) DO UPDATE SET kind = EXCLUDED.kind, name = EXCLUDED.name, contact = EXCLUDED.contact, email = EXCLUDED.email, phone = EXCLUDED.phone, address = EXCLUDED.address, postal_code = EXCLUDED.postal_code, city = EXCLUDED.city, country = EXCLUDED.country, siren = EXCLUDED.siren, siret = EXCLUDED.siret, vat_number = EXCLUDED.vat_number, regime = EXCLUDED.regime, status = EXCLUDED.status, tags = EXCLUDED.tags, consent = EXCLUDED.consent, consent_date = EXCLUDED.consent_date, retention_until = EXCLUDED.retention_until, notes = EXCLUDED.notes, last_activity = EXCLUDED.last_activity, total_billed = EXCLUDED.total_billed`, values);
  await audit(pool, 'upsert', 'party', party.id);
}

async function upsertEvent(event: CalendarEvent) {
  if (!pool) return;
  const values = [event.id, companyId, nullable(event.partyId), event.partyName, event.title, event.type, event.date, event.start, event.end, event.location, event.status, event.description, event.amount];
  await pool.query(`INSERT INTO events (id, company_id, party_id, party_name, title, type, event_date, start_time, end_time, location, status, description, amount)
    VALUES (${values.map((_, index) => `$${index + 1}`).join(', ')})
    ON CONFLICT (id) DO UPDATE SET party_id = EXCLUDED.party_id, party_name = EXCLUDED.party_name, title = EXCLUDED.title, type = EXCLUDED.type, event_date = EXCLUDED.event_date, start_time = EXCLUDED.start_time, end_time = EXCLUDED.end_time, location = EXCLUDED.location, status = EXCLUDED.status, description = EXCLUDED.description, amount = EXCLUDED.amount`, values);
  await audit(pool, 'upsert', 'event', event.id);
}

async function upsertCatalogItem(item: CatalogItem) {
  if (!pool) return;
  const values = [item.id, companyId, item.name, item.description, item.kind, item.unit, item.unitPrice, item.vatRate, item.active, item.createdAt || new Date().toISOString()];
  await pool.query(`INSERT INTO catalog_items (id, company_id, name, description, kind, unit, unit_price, vat_rate, active, created_at)
    VALUES (${values.map((_, index) => `$${index + 1}`).join(', ')})
    ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description, kind = EXCLUDED.kind, unit = EXCLUDED.unit, unit_price = EXCLUDED.unit_price, vat_rate = EXCLUDED.vat_rate, active = EXCLUDED.active`, values);
  await audit(pool, 'upsert', 'catalog_item', item.id);
}

async function upsertDocument(document: BusinessDocument) {
  if (!pool) return;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const values = [document.id, companyId, nullable(document.partyId), document.partyName, document.kind, document.number, document.issueDate, document.dueDate, document.status, document.regime, document.notes, document.paymentMethod, document.originDocumentId ?? null, document.createdAt || new Date().toISOString(), document.sentAt ?? null, document.paidAt ?? null];
    await client.query(`INSERT INTO documents (id, company_id, party_id, party_name, kind, number, issue_date, due_date, status, regime, notes, payment_method, origin_document_id, created_at, sent_at, paid_at)
      VALUES (${values.map((_, index) => `$${index + 1}`).join(', ')})
      ON CONFLICT (id) DO UPDATE SET party_id = EXCLUDED.party_id, party_name = EXCLUDED.party_name, kind = EXCLUDED.kind, number = EXCLUDED.number, issue_date = EXCLUDED.issue_date, due_date = EXCLUDED.due_date, status = EXCLUDED.status, regime = EXCLUDED.regime, notes = EXCLUDED.notes, payment_method = EXCLUDED.payment_method, origin_document_id = EXCLUDED.origin_document_id, sent_at = EXCLUDED.sent_at, paid_at = EXCLUDED.paid_at`, values);
    await client.query('DELETE FROM document_lines WHERE document_id = $1', [document.id]);
    for (const [index, line] of document.lines.entries()) {
      await client.query('INSERT INTO document_lines (id, document_id, position, description, quantity, unit_price, vat_rate, vat_category, vat_exemption_reason) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)', [line.id, document.id, index, line.description, line.quantity, line.unitPrice, line.vatRate, line.vatCategory ?? null, line.vatExemptionReason ?? '']);
    }
    await client.query('DELETE FROM document_payments WHERE document_id = $1', [document.id]);
    for (const payment of document.payments ?? []) {
      await client.query('INSERT INTO document_payments (id, document_id, amount, payment_date, method, reference, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)', [payment.id, document.id, payment.amount, payment.date, payment.method, payment.reference, payment.createdAt]);
    }
    await audit(client, 'upsert', 'document', document.id);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function upsertCompany(company: Company, client: PoolClient | Pool, action = 'update', actor = 'api', payload: Record<string, unknown> = {}) {
  const normalized = normalizeCompany(company);
  const values = [companyId, normalized.profile, normalized.setupCompleted, normalized.ownerName, normalized.profession, normalized.professionalId, normalized.practiceType, normalized.retentionYears, normalized.name, normalized.legalName, normalized.siren, normalized.siret, normalized.vatNumber, normalized.regime, normalized.address, normalized.postalCode, normalized.city, normalized.email, normalized.phone, normalized.invoicePrefix, normalized.paymentDelay, normalized.customerAccount, normalized.salesAccount, normalized.vatAccount, normalized.bankAccount, normalized.salesJournal, normalized.bankJournal, normalized.emailNotifications, normalized.automaticReminders, normalized.latePenalty, normalized.pdp];
  await client.query(`INSERT INTO companies (id, profile, setup_completed, owner_name, profession, professional_id, practice_type, retention_years, name, legal_name, siren, siret, vat_number, regime, address, postal_code, city, email, phone, invoice_prefix, payment_delay, customer_account, sales_account, vat_account, bank_account, sales_journal, bank_journal, email_notifications, automatic_reminders, late_penalty, pdp)
    VALUES (${values.map((_, index) => `$${index + 1}`).join(', ')})
    ON CONFLICT (id) DO UPDATE SET profile = EXCLUDED.profile, setup_completed = EXCLUDED.setup_completed, owner_name = EXCLUDED.owner_name, profession = EXCLUDED.profession, professional_id = EXCLUDED.professional_id, practice_type = EXCLUDED.practice_type, retention_years = EXCLUDED.retention_years, name = EXCLUDED.name, legal_name = EXCLUDED.legal_name, siren = EXCLUDED.siren, siret = EXCLUDED.siret, vat_number = EXCLUDED.vat_number, regime = EXCLUDED.regime, address = EXCLUDED.address, postal_code = EXCLUDED.postal_code, city = EXCLUDED.city, email = EXCLUDED.email, phone = EXCLUDED.phone, invoice_prefix = EXCLUDED.invoice_prefix, payment_delay = EXCLUDED.payment_delay, customer_account = EXCLUDED.customer_account, sales_account = EXCLUDED.sales_account, vat_account = EXCLUDED.vat_account, bank_account = EXCLUDED.bank_account, sales_journal = EXCLUDED.sales_journal, bank_journal = EXCLUDED.bank_journal, email_notifications = EXCLUDED.email_notifications, automatic_reminders = EXCLUDED.automatic_reminders, late_penalty = EXCLUDED.late_penalty, pdp = EXCLUDED.pdp`, values);
  await audit(client, action, 'company', companyId, actor, payload);
}

const route = (handler: (req: Request, res: Response) => Promise<void>) => (req: Request, res: Response, next: NextFunction) => { handler(req, res).catch(next); };

async function partyValidationError(party: Party) {
  if (!party.name?.trim() || !['client', 'patient', 'supplier'].includes(party.kind)) return 'Nom et type de fiche requis';
  if (party.kind === 'patient' && !canUsePartyKind((await getData()).company, party.kind)) return 'Les patients sont réservés au profil paramédical';
  return '';
}

async function documentRouteValidationError(document: BusinessDocument) {
  const data = await getData();
  const originDocument = data.documents.find((item) => item.id === document.originDocumentId);
  const fiscalError = documentFiscalError(document, originDocument);
  if (fiscalError) return fiscalError;
  const current = data.documents.find((item) => item.id === document.id);
  const referencedCredit = data.documents.find((item) => item.kind === 'credit' && item.originDocumentId === document.id);
  if (current && referencedCredit && (document.kind !== 'invoice' || document.status === 'Brouillon' || document.number !== current.number || document.partyId !== current.partyId || document.partyName !== current.partyName || document.issueDate !== current.issueDate)) return 'Cette facture est utilisée comme origine d’un avoir : son numéro, son client, sa date, son type et son émission ne peuvent plus être modifiés.';
  return '';
}

app.get('/api/reminders/status', auth.requireOwner, (_req, res) => {
  res.json(reminderScheduler?.getStatus() ?? { enabled: false, running: false, lastRun: null, lastSuccess: null, lastError: null, lastResult: null });
});

const requireSmtpPool = () => {
  if (!pool) throw new SmtpSettingsError(503, 'PostgreSQL est requis pour la configuration SMTP.');
  return pool;
};

app.get('/api/smtp-settings', auth.requireOwner, route(async (_req, res) => {
  res.json(await getSmtpSettings(requireSmtpPool(), (await getData()).company));
}));
app.put('/api/smtp-settings', auth.requireOwner, route(async (req, res) => {
  res.json(await saveSmtpSettings(requireSmtpPool(), (await getData()).company, req.body as SmtpSettingsInput, requestActor(req)));
}));
app.delete('/api/smtp-settings', auth.requireOwner, route(async (req, res) => {
  await deleteSmtpSettings(requireSmtpPool(), requestActor(req));
  res.status(204).end();
}));
app.post('/api/smtp-settings/test', auth.requireOwner, route(async (req, res) => {
  const body = req.body as { to?: string };
  res.json(await testSmtpSettings(requireSmtpPool(), (await getData()).company, String(body?.to ?? ''), requestActor(req)));
}));

const requireAuditPool = () => {
  if (!pool) throw new AuditError(503, 'PostgreSQL est requis pour consulter le journal d’audit.');
  return pool;
};

app.get('/api/audit-logs', auth.requireOwner, route(async (req, res) => {
  res.json(await listAuditLogs(requireAuditPool(), req.query));
}));

app.get('/api/health', route(async (_req, res) => {
  const available = await databaseAvailable();
  if (!available && !demoModeAllowed) {
    res.status(503).json({ status: 'unavailable', database: pool ? 'postgresql' : 'demo' });
    return;
  }
  res.json({ status: 'ok', database: available ? 'postgresql' : 'demo' });
}));
app.get('/api/bootstrap', route(async (_req, res) => { res.json(await getData()); }));

app.post('/api/parties', route(async (req, res) => {
  const party = req.body as Party;
  const validationError = await partyValidationError(party);
  if (validationError) { res.status(400).json({ error: validationError }); return; }
  if (await useDatabase()) await upsertParty(party);
  else memoryData = { ...memoryData, parties: [party, ...memoryData.parties.filter((item) => item.id !== party.id)] };
  res.status(201).json(party);
}));
app.put('/api/parties/:id', route(async (req, res) => {
  const party = { ...(req.body as Party), id: String(req.params.id) };
  const validationError = await partyValidationError(party);
  if (validationError) { res.status(400).json({ error: validationError }); return; }
  if (await useDatabase()) await upsertParty(party);
  else memoryData = { ...memoryData, parties: memoryData.parties.map((item) => item.id === party.id ? party : item) };
  res.json(party);
}));
app.delete('/api/parties/:id', route(async (req, res) => {
  if (await useDatabase() && pool) await pool.query('DELETE FROM parties WHERE id = $1 AND company_id = $2', [String(req.params.id), companyId]);
  else memoryData = { ...memoryData, parties: memoryData.parties.filter((party) => party.id !== String(req.params.id)) };
  res.status(204).end();
}));

app.post('/api/events', route(async (req, res) => {
  const event = req.body as CalendarEvent;
  if (!event.title || !event.date) { res.status(400).json({ error: 'Titre et date requis' }); return; }
  if (await useDatabase()) await upsertEvent(event);
  else memoryData = { ...memoryData, events: [...memoryData.events.filter((item) => item.id !== event.id), event] };
  res.status(201).json(event);
}));
app.put('/api/events/:id', route(async (req, res) => {
  const event = { ...(req.body as CalendarEvent), id: String(req.params.id) };
  if (await useDatabase()) await upsertEvent(event);
  else memoryData = { ...memoryData, events: memoryData.events.map((item) => item.id === event.id ? event : item) };
  res.json(event);
}));

app.post('/api/catalog', route(async (req, res) => {
  const item = req.body as CatalogItem;
  const validationError = catalogItemError(item);
  if (validationError) { res.status(400).json({ error: validationError }); return; }
  if (await useDatabase()) await upsertCatalogItem(item);
  else memoryData = { ...memoryData, catalog: [item, ...(memoryData.catalog ?? []).filter((current) => current.id !== item.id)] };
  res.status(201).json(item);
}));
app.put('/api/catalog/:id', route(async (req, res) => {
  const item = { ...(req.body as CatalogItem), id: String(req.params.id) };
  const validationError = catalogItemError(item);
  if (validationError) { res.status(400).json({ error: validationError }); return; }
  if (await useDatabase()) await upsertCatalogItem(item);
  else memoryData = { ...memoryData, catalog: (memoryData.catalog ?? []).map((current) => current.id === item.id ? item : current) };
  res.json(item);
}));
app.delete('/api/catalog/:id', route(async (req, res) => {
  if (await useDatabase() && pool) await pool.query('DELETE FROM catalog_items WHERE id = $1 AND company_id = $2', [String(req.params.id), companyId]);
  else memoryData = { ...memoryData, catalog: (memoryData.catalog ?? []).filter((item) => item.id !== String(req.params.id)) };
  res.status(204).end();
}));

app.post('/api/documents', route(async (req, res) => {
  const document = req.body as BusinessDocument;
  if (!document.number || !document.partyName || !document.lines?.length) { res.status(400).json({ error: 'Numéro, destinataire et lignes requis' }); return; }
  const fiscalError = await documentRouteValidationError(document);
  if (fiscalError) { res.status(400).json({ error: fiscalError }); return; }
  const paymentError = documentPaymentError(document);
  if (paymentError) { res.status(400).json({ error: paymentError }); return; }
  if (await useDatabase()) await upsertDocument(document);
  else memoryData = { ...memoryData, documents: [document, ...memoryData.documents.filter((item) => item.id !== document.id)] };
  res.status(201).json(document);
}));
app.put('/api/documents/:id', route(async (req, res) => {
  const document = { ...(req.body as BusinessDocument), id: String(req.params.id) };
  const fiscalError = await documentRouteValidationError(document);
  if (fiscalError) { res.status(400).json({ error: fiscalError }); return; }
  const paymentError = documentPaymentError(document);
  if (paymentError) { res.status(400).json({ error: paymentError }); return; }
  if (await useDatabase()) await upsertDocument(document);
  else memoryData = { ...memoryData, documents: memoryData.documents.map((item) => item.id === document.id ? document : item) };
  res.json(document);
}));
app.post('/api/documents/:id/pdp-events', auth.requireOwner, route(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!pool || !await useDatabase()) throw new PdpError(503, 'PostgreSQL est requis pour conserver l’historique PDP.');
  res.status(201).json(await recordPdpEvent(pool, String(req.params.id), req.body, requestActor(req)));
}));
app.delete('/api/documents/:id', route(async (req, res) => {
  const current = memoryData.documents.find((document) => document.id === String(req.params.id));
  if (await useDatabase() && pool) {
    const result = await pool.query('SELECT status FROM documents WHERE id = $1 AND company_id = $2', [String(req.params.id), companyId]);
    if (result.rows[0] && result.rows[0].status !== 'Brouillon') { res.status(409).json({ error: 'Une pièce émise ne peut pas être supprimée' }); return; }
    await pool.query('DELETE FROM documents WHERE id = $1 AND company_id = $2', [String(req.params.id), companyId]);
  } else {
    if (current && current.status !== 'Brouillon') { res.status(409).json({ error: 'Une pièce émise ne peut pas être supprimée' }); return; }
    memoryData = { ...memoryData, documents: memoryData.documents.filter((document) => document.id !== String(req.params.id)), pdpEvents: memoryData.pdpEvents.filter((event) => event.documentId !== String(req.params.id)) };
  }
  res.status(204).end();
}));

app.post('/api/setup', route(async (req, res) => {
  const input = req.body as { company?: Company; keepDemoData?: boolean };
  const company = normalizeCompany({ ...input.company, setupCompleted: true } as Company);
  const validationError = companySetupError(company);
  if (validationError) { res.status(400).json({ error: validationError }); return; }
  const keepDemoData = input.keepDemoData === true;
  if (await useDatabase()) {
    if (!pool) throw new Error('PostgreSQL non configuré');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const current = await client.query('SELECT setup_completed FROM companies WHERE id = $1 FOR UPDATE', [companyId]);
      if (current.rows[0]?.setup_completed !== false) {
        await client.query('ROLLBACK');
        res.status(409).json({ error: 'Le paramétrage initial est déjà terminé' });
        return;
      }
      if (!keepDemoData) {
        for (const table of ['documents', 'events', 'catalog_items', 'parties', 'exports']) {
          await client.query(`DELETE FROM ${table} WHERE company_id = $1`, [companyId]);
        }
      }
      await upsertCompany(company, client, 'setup', requestActor(req));
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  } else {
    if (memoryData.company.setupCompleted !== false) { res.status(409).json({ error: 'Le paramétrage initial est déjà terminé' }); return; }
    if (!keepDemoData) memoryData = { ...memoryData, parties: [], events: [], documents: [], catalog: [], exports: [], pdpEvents: [] };
    memoryData = { ...memoryData, company };
  }
  res.json(await getData());
}));

app.put('/api/company', route(async (req, res) => {
  const current = await getData();
  if (current.company.setupCompleted === false) { res.status(409).json({ error: 'Terminez d’abord l’assistant de paramétrage' }); return; }
  const company = normalizeCompany({ ...req.body, setupCompleted: true } as Company);
  const validationError = companySetupError(company);
  if (validationError) { res.status(400).json({ error: validationError }); return; }
  const preferencesChanged = current.company.emailNotifications !== company.emailNotifications || current.company.automaticReminders !== company.automaticReminders;
  if (authRequired && preferencesChanged && (req as AuthRequest).authUser?.role !== 'owner') { res.status(403).json({ error: 'Seul le propriétaire peut modifier les préférences de relance.' }); return; }
  if (await useDatabase()) {
    if (!pool) throw new Error('PostgreSQL non configuré');
    await upsertCompany(company, pool, 'update', requestActor(req), { preferencesChanged });
  } else memoryData = { ...memoryData, company };
  res.json(company);
}));
app.post('/api/exports', route(async (req, res) => {
  const record = req.body as ExportRecord;
  if (await useDatabase() && pool) {
    await pool.query('INSERT INTO exports (id, company_id, name, format, status, size, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (id) DO NOTHING', [record.id, companyId, record.name, record.format, record.status, record.size, record.date]);
    await audit(pool, 'create', 'export', record.id, requestActor(req), { status: ['Généré', 'Envoyé', 'Erreur'].includes(record.status) ? record.status : 'Inconnu' });
  } else memoryData = { ...memoryData, exports: [record, ...memoryData.exports.filter((item) => item.id !== record.id)] };
  res.status(201).json(record);
}));
app.get('/api/exports/fec', route(async (req, res) => {
  const data = await getData();
  const period = req.query.period === undefined ? undefined : String(req.query.period);
  const validationError = accountingExportError(data.documents, data.company, period);
  if (validationError) { res.status(400).json({ error: validationError }); return; }
  if (pool && await useDatabase()) await audit(pool, 'export_download', 'export', `FEC-${period ?? 'factufacile'}`, requestActor(req), { format: 'FEC', period: period ?? '' });
  res.setHeader('Content-Disposition', `attachment; filename="FEC-${period ?? 'factufacile'}.txt"`);
  res.type('text/plain').send(documentsToFec(data.documents, data.company, period));
}));

if (process.env.NODE_ENV === 'production') {
  const distPath = fileURLToPath(new URL('../dist/', import.meta.url));
  app.use(express.static(distPath));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) { next(); return; }
    res.sendFile(join(distPath, 'index.html'));
  });
}

app.use((error: Error & { type?: string }, _req: Request, res: Response, _next: NextFunction) => {
  if (error instanceof AuditError) { res.status(error.status).json({ error: error.message }); return; }
  if (error instanceof SmtpSettingsError) { res.status(error.status).json({ error: error.message }); return; }
  if (error instanceof PdpError) { res.status(error.status).json({ error: error.message }); return; }
  if (error.type === 'entity.parse.failed') { res.status(400).json({ error: 'JSON invalide.' }); return; }
  if (error.type === 'entity.too.large') { res.status(413).json({ error: 'Corps de requête trop volumineux.' }); return; }
  res.status(500).json({ error: 'Erreur interne du serveur' });
});

const port = Number(process.env.FACTUFACILE_PORT ?? 3001);
const host = process.env.FACTUFACILE_HOST ?? '127.0.0.1';
app.listen(port, host, () => {
  reminderScheduler?.start();
  console.log(`FactuFacile API écoutant sur ${host}:${port}`);
});
