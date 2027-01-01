import type { Pool, PoolClient } from 'pg';
import type { AuditLogEntry, AuditLogResponse } from '../src/types';

const companyId = 'default';
type Database = Pool | PoolClient;
type Row = Record<string, any>;

export interface AuditEvent {
  actor?: string;
  action: string;
  entityType: string;
  entityId: string;
  payload?: Record<string, unknown>;
}

export class AuditError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const sensitiveKey = /(password|secret|token|cookie|authorization|credential|api_?key|private_?key|database_?url|csrf|(?:^|_)key$)/i;

const cleanValue = (value: unknown, key: string, depth: number): unknown => {
  if (!(key === 'passwordChanged' && typeof value === 'boolean') && sensitiveKey.test(key)) return '[masqué]';
  if (value === null || typeof value === 'boolean' || typeof value === 'number') return value;
  if (typeof value === 'string') return value.slice(0, 500);
  if (depth >= 3) return '[tronqué]';
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => cleanValue(item, '', depth + 1));
  if (typeof value === 'object') return sanitizeAuditPayload(value as Record<string, unknown>, depth + 1);
  return String(value).slice(0, 500);
};

export const sanitizeAuditPayload = (payload: Record<string, unknown>, depth = 0): Record<string, unknown> => Object.fromEntries(
  Object.entries(payload ?? {}).slice(0, 20).map(([key, value]) => [key.slice(0, 100), cleanValue(value, key, depth)]),
);

const cleanText = (value: string, maximum: number, label: string) => {
  const cleaned = String(value ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, maximum);
  if (!cleaned) throw new AuditError(400, `${label} est requis.`);
  return cleaned;
};

export const recordAudit = async (database: Database, event: AuditEvent) => {
  const actor = cleanText(event.actor ?? 'system', 128, 'Acteur');
  const action = cleanText(event.action, 64, 'Action');
  const entityType = cleanText(event.entityType, 64, 'Type d’entité');
  const entityId = cleanText(event.entityId, 160, 'Entité');
  const payload = JSON.stringify(sanitizeAuditPayload(event.payload ?? {}));
  if (payload.length > 10000) throw new AuditError(400, 'Détails d’audit trop volumineux.');
  await database.query('INSERT INTO audit_logs (company_id, actor, action, entity_type, entity_id, payload) VALUES ($1, $2, $3, $4, $5, $6)', [companyId, actor, action, entityType, entityId, payload]);
};

const identifier = (value: unknown, label: string) => {
  if (value === undefined || value === '') return '';
  const text = String(value);
  if (!/^[a-z][a-z0-9_]{0,63}$/.test(text)) throw new AuditError(400, `${label} est invalide.`);
  return text;
};

const integer = (value: unknown, fallback: number, maximum: number, label: string) => {
  if (value === undefined || value === '') return fallback;
  const text = String(value);
  if (!/^\d+$/.test(text)) throw new AuditError(400, `${label} est invalide.`);
  const parsed = Number(text);
  if (parsed > maximum) throw new AuditError(400, `${label} est invalide.`);
  return parsed;
};

export const parseAuditListQuery = (input: unknown) => {
  const query = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const period = String(query.period ?? '30');
  if (!['7', '30', '90', 'all'].includes(period)) throw new AuditError(400, 'Période invalide.');
  const limit = integer(query.limit, 50, 100, 'Limite');
  if (limit < 1) throw new AuditError(400, 'Limite invalide.');
  return {
    action: identifier(query.action, 'Action'),
    entity: identifier(query.entity, 'Entité'),
    period,
    limit,
    offset: integer(query.offset, 0, 100000, 'Offset'),
  };
};

const actorLabel = (row: Row) => {
  if (row.actor_name) return row.actor_name as string;
  const labels: Record<string, string> = { api: 'API', owner: 'Propriétaire', system: 'Système', anonymous: 'Anonyme', 'backup-job': 'Sauvegarde automatique' };
  return labels[row.actor] ?? row.actor;
};

export const listAuditLogs = async (pool: Pool, input: unknown): Promise<AuditLogResponse> => {
  const filters = parseAuditListQuery(input);
  const values: unknown[] = [companyId];
  const conditions = ['a.company_id = $1'];
  if (filters.action) { values.push(filters.action); conditions.push(`a.action = $${values.length}`); }
  if (filters.entity) { values.push(filters.entity); conditions.push(`a.entity_type = $${values.length}`); }
  if (filters.period !== 'all') { values.push(Number(filters.period)); conditions.push(`a.created_at >= now() - ($${values.length} * interval '1 day')`); }
  const where = conditions.join(' AND ');
  const count = await pool.query(`SELECT COUNT(*)::int AS count FROM audit_logs a WHERE ${where}`, values);
  const pageValues = [...values, filters.limit, filters.offset];
  const result = await pool.query(`SELECT a.id, a.actor, a.action, a.entity_type, a.entity_id, a.payload, a.created_at, u.name AS actor_name, u.email AS actor_email
    FROM audit_logs a LEFT JOIN users u ON u.id = a.actor AND u.company_id = a.company_id
    WHERE ${where} ORDER BY a.created_at DESC, a.id DESC LIMIT $${values.length + 1} OFFSET $${values.length + 2}`, pageValues);
  const items: AuditLogEntry[] = result.rows.map((row) => ({
    id: row.id,
    actor: row.actor,
    actorName: actorLabel(row),
    actorEmail: row.actor_email ?? undefined,
    action: row.action,
    entityType: row.entity_type,
    entityId: row.entity_id,
    payload: sanitizeAuditPayload(row.payload ?? {}),
    createdAt: new Date(row.created_at).toISOString(),
  }));
  return { items, total: Number(count.rows[0].count), limit: filters.limit, offset: filters.offset };
};
