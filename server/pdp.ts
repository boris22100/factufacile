import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { normalizePdpEventInput as normalizeInput, PdpInputError } from '../src/lib/pdp';
import type { PdpEvent, PdpEventInput } from '../src/types';
import { recordAudit } from './audit';

const companyId = 'default';
type Row = Record<string, any>;

export class PdpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const cleanText = (value: unknown, maximum: number, label: string, multiline = false) => {
  const text = String(value ?? '').replace(/\0/g, '');
  const cleaned = (multiline ? text : text.replace(/[\r\n\t]+/g, ' ')).trim();
  if (cleaned.length > maximum) throw new PdpError(400, `${label} ne peut pas dépasser ${maximum} caractères.`);
  return cleaned;
};

export const normalizePdpEventInput = (input: unknown, now = new Date()): PdpEventInput => {
  try {
    return normalizeInput(input, now);
  } catch (error) {
    if (error instanceof PdpInputError) throw new PdpError(400, error.message);
    throw error;
  }
};

const dateTime = (value: unknown) => value instanceof Date ? value.toISOString() : new Date(String(value)).toISOString();
const dateOnly = (value: unknown) => value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);

export const mapPdpEvent = (row: Row): PdpEvent => ({
  id: row.id,
  documentId: row.document_id,
  actor: row.actor,
  status: row.status,
  providerReference: row.provider_reference ?? '',
  note: row.note ?? '',
  occurredAt: dateTime(row.occurred_at),
  recordedAt: dateTime(row.recorded_at),
});

export const recordPdpEvent = async (pool: Pool, documentId: string, input: unknown, actor = 'system', now = new Date()): Promise<PdpEvent> => {
  const normalized = normalizePdpEventInput(input, now);
  const cleanDocumentId = cleanText(documentId, 160, 'Le document');
  const cleanActor = cleanText(actor, 128, 'L’acteur') || 'system';
  if (!cleanDocumentId) throw new PdpError(400, 'Le document est requis.');
  const client: PoolClient = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query('SELECT id, kind, status, issue_date FROM documents WHERE id = $1 AND company_id = $2 FOR UPDATE', [cleanDocumentId, companyId]);
    const document = result.rows[0] as Row | undefined;
    if (!document) throw new PdpError(404, 'Facture introuvable.');
    if (document.kind === 'quote') throw new PdpError(409, 'Un devis ne peut pas avoir de cycle de vie PDP.');
    if (document.status === 'Brouillon') throw new PdpError(409, 'Émettez la facture avant de déclarer une étape PDP.');
    if (normalized.occurredAt.slice(0, 10) < dateOnly(document.issue_date)) throw new PdpError(400, 'L’événement PDP ne peut pas précéder la date d’émission de la facture.');
    const event: PdpEvent = {
      id: randomUUID(),
      documentId: cleanDocumentId,
      actor: cleanActor,
      ...normalized,
      recordedAt: now.toISOString(),
    };
    await client.query(`INSERT INTO pdp_events (id, company_id, document_id, actor, status, provider_reference, note, occurred_at, recorded_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`, [event.id, companyId, event.documentId, event.actor, event.status, event.providerReference, event.note, event.occurredAt, event.recordedAt]);
    await recordAudit(client, { actor: event.actor, action: 'pdp_status_manual', entityType: 'pdp_event', entityId: event.documentId, payload: { status: event.status, providerReference: event.providerReference, manual: true } });
    await client.query('COMMIT');
    return event;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};
