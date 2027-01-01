import type { Pool, PoolClient } from 'pg';
import { buildReminderContent } from '../src/lib/reminder-content';
import type { SmtpMessage } from './smtp';

export interface ReminderMailer {
  send: (message: SmtpMessage) => Promise<string>;
}

export interface ReminderBatchResult {
  disabled: boolean;
  eligible: number;
  sent: number;
  failed: number;
  skipped: number;
  alreadySent: number;
}

interface ReminderOptions {
  now?: Date;
  retryMinutes?: number;
  secrets?: string[];
}

const companyId = 'default';
const lockName = 'factufacile-reminders';
const emailPattern = /^[^\s@<>]+@[^\s@<>]+$/;
const round = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const emptyResult = (): ReminderBatchResult => ({ disabled: false, eligible: 0, sent: 0, failed: 0, skipped: 0, alreadySent: 0 });

const errorMessage = (error: unknown, secrets: string[]) => {
  let message = error instanceof Error ? error.message : String(error);
  for (const secret of secrets.filter(Boolean)) message = message.split(secret).join('[masqué]');
  return message.slice(0, 500);
};

const recordReminder = async (client: PoolClient, documentId: string, recipient: string, status: 'sending' | 'sent' | 'failed' | 'skipped', error: string, attemptedAt: Date, sentAt: Date | null, messageId = '') => {
  await client.query(`INSERT INTO document_reminders (document_id, recipient, status, error, message_id, attempted_at, sent_at)
    VALUES ($1, $2, $3, $4, $5, $6, $7)
    ON CONFLICT (document_id) DO UPDATE SET recipient = EXCLUDED.recipient, status = EXCLUDED.status, error = EXCLUDED.error, message_id = EXCLUDED.message_id, attempted_at = EXCLUDED.attempted_at, sent_at = EXCLUDED.sent_at`, [documentId, recipient, status, error, messageId, attemptedAt.toISOString(), sentAt?.toISOString() ?? null]);
};

export const runReminderBatch = async (pool: Pool, mailer: ReminderMailer, options: ReminderOptions = {}): Promise<ReminderBatchResult> => {
  const now = options.now ?? new Date();
  const retryMinutes = options.retryMinutes ?? 60;
  if (!Number.isFinite(retryMinutes) || retryMinutes < 0) throw new Error('Le délai de nouvelle tentative est invalide.');
  const retryMs = retryMinutes * 60000;
  const secrets = options.secrets ?? [];
  const result = emptyResult();
  const client = await pool.connect();
  let locked = false;
  try {
    await client.query('SELECT pg_advisory_lock(hashtext($1))', [lockName]);
    locked = true;
    const companyResult = await client.query('SELECT name, owner_name, email, email_notifications, automatic_reminders FROM companies WHERE id = $1', [companyId]);
    const company = companyResult.rows[0];
    if (!company) throw new Error('Entreprise absente.');
    if (!company.email_notifications || !company.automatic_reminders) {
      result.disabled = true;
      return result;
    }
    const today = now.toISOString().slice(0, 10);
    const candidates = await client.query(`SELECT d.id, d.number, d.due_date::text AS due_date, d.party_name,
      p.email AS recipient, p.contact,
      COALESCE((SELECT SUM(l.quantity * l.unit_price) FROM document_lines l WHERE l.document_id = d.id), 0) AS subtotal,
      COALESCE((SELECT SUM(l.quantity * l.unit_price * l.vat_rate / 100) FROM document_lines l WHERE l.document_id = d.id), 0) AS vat,
      COALESCE((SELECT SUM(pay.amount) FROM document_payments pay WHERE pay.document_id = d.id), 0) AS paid
      FROM documents d LEFT JOIN parties p ON p.id = d.party_id
      WHERE d.company_id = $1 AND d.kind = 'invoice' AND d.status NOT IN ('Brouillon', 'Payée') AND d.due_date < $2
      ORDER BY d.due_date, d.number`, [companyId, today]);
    const billable = candidates.rows.filter((row) => round(Math.max(0, Number(row.subtotal) + Number(row.vat) - Number(row.paid))) > 0);
    result.eligible = billable.length;
    if (billable.length === 0) return result;
    const existing = await client.query('SELECT document_id, status, attempted_at FROM document_reminders WHERE document_id = ANY($1::text[])', [billable.map((row) => row.id)]);
    const reminders = new Map(existing.rows.map((row) => [row.document_id, row]));
    for (const row of billable) {
      const current = reminders.get(row.id);
      if (current?.status === 'sent') {
        result.alreadySent += 1;
        continue;
      }
      if (current?.status === 'sending') {
        result.skipped += 1;
        continue;
      }
      if (current && now.getTime() - new Date(current.attempted_at).getTime() < retryMs) {
        result.skipped += 1;
        continue;
      }
      const recipient = String(row.recipient ?? '').trim();
      if (!emailPattern.test(recipient)) {
        await recordReminder(client, row.id, recipient, 'skipped', 'Adresse e-mail absente ou invalide.', now, null);
        result.skipped += 1;
        continue;
      }
      const balance = round(Math.max(0, Number(row.subtotal) + Number(row.vat) - Number(row.paid)));
      const content = buildReminderContent({
        document: { number: row.number, dueDate: row.due_date, partyName: row.party_name },
        company: { name: company.name, ownerName: company.owner_name, email: company.email },
        customer: { contact: row.contact ?? '', email: recipient },
        balance,
      });
      await recordReminder(client, row.id, recipient, 'sending', '', now, null);
      let messageId: string;
      try {
        messageId = await mailer.send({ to: recipient, subject: content.subject, text: content.body, date: now });
      } catch (error) {
        await recordReminder(client, row.id, recipient, 'failed', errorMessage(error, secrets), now, null);
        result.failed += 1;
        continue;
      }
      await recordReminder(client, row.id, recipient, 'sent', '', now, now, messageId);
      result.sent += 1;
    }
    return result;
  } finally {
    if (locked) await client.query('SELECT pg_advisory_unlock(hashtext($1))', [lockName]).catch(() => undefined);
    client.release();
  }
};
