import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, RefreshCw, ScrollText } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatAuditAction, formatAuditEntity, formatAuditPayload } from '../lib/audit';
import { formatDateTime } from '../lib/utils';
import type { AuditLogResponse } from '../types';
import { Badge, Button, Card, Field } from './UI';

const pageSize = 50;
const actionOptions = [
  ['login', 'Connexions réussies'],
  ['login_failed', 'Échecs de connexion'],
  ['logout', 'Déconnexions'],
  ['mfa_setup_started', 'Initialisation MFA'],
  ['mfa_enable', 'Activation MFA'],
  ['mfa_disable', 'Désactivation MFA'],
  ['mfa_login', 'Connexions MFA'],
  ['mfa_login_failed', 'Échecs MFA'],
  ['mfa_recovery_used', 'Codes de récupération utilisés'],
  ['owner_setup', 'Initialisation du propriétaire'],
  ['user_create', 'Création utilisateur'],
  ['user_update', 'Modification utilisateur'],
  ['update_smtp_settings', 'Modification SMTP'],
  ['delete_smtp_settings', 'Suppression SMTP'],
  ['smtp_test', 'Tests SMTP'],
  ['backup_export', 'Exports de sauvegarde'],
  ['restore', 'Restaurations'],
  ['create', 'Créations métier'],
  ['update', 'Modifications entreprise'],
  ['upsert', 'Modifications métier'],
  ['export_download', 'Téléchargements FEC'],
  ['pdp_status_manual', 'Déclarations PDP manuelles'],
];

export default function AuditLogPanel({ connection }: { connection: string }) {
  const [result, setResult] = useState<AuditLogResponse>({ items: [], total: 0, limit: pageSize, offset: 0 });
  const [action, setAction] = useState('');
  const [period, setPeriod] = useState('30');
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const available = connection === 'PostgreSQL';

  const load = useCallback(async () => {
    if (!available) { setLoading(false); return; }
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ period, limit: String(pageSize), offset: String(offset) });
      if (action) params.set('action', action);
      const response = await apiFetch(`/api/audit-logs?${params}`);
      const body = await response.json().catch(() => null) as AuditLogResponse | { error?: string } | null;
      if (!response.ok || !body || !('items' in body)) throw new Error(body && 'error' in body ? body.error : 'Chargement du journal impossible.');
      setResult(body);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Chargement du journal impossible.');
    } finally {
      setLoading(false);
    }
  }, [action, available, offset, period]);

  useEffect(() => { void load(); }, [load]);

  const pages = Math.max(1, Math.ceil(result.total / pageSize));
  const page = Math.min(pages, Math.floor(offset / pageSize) + 1);
  return <Card className="settings-card"><div className="settings-card-header"><span className="kpi-icon violet"><ScrollText size={20} /></span><div><h2>Journal d’audit</h2><p>Connexions et actions sensibles, avec acteurs et horodatage. Les secrets sont masqués.</p></div><Badge tone="neutral">{result.total} événement{result.total > 1 ? 's' : ''}</Badge></div>
    {!available ? <p className="form-error">Connectez PostgreSQL et l’authentification pour consulter le journal.</p> : <>
      <div className="audit-filters"><Field label="Action"><select className="select-input" value={action} onChange={(event) => { setAction(event.target.value); setOffset(0); }}><option value="">Toutes les actions</option>{actionOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field><Field label="Période"><select className="select-input" value={period} onChange={(event) => { setPeriod(event.target.value); setOffset(0); }}><option value="7">7 derniers jours</option><option value="30">30 derniers jours</option><option value="90">90 derniers jours</option><option value="all">Tout l’historique</option></select></Field><div className="audit-refresh"><Button icon={RefreshCw} disabled={loading} onClick={() => void load()}>Actualiser</Button></div></div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="table-wrap"><table className="data-table audit-table"><thead><tr><th>Date</th><th>Action</th><th>Acteur</th><th>Entité</th><th>Détails</th></tr></thead><tbody>{loading ? <tr><td colSpan={5}>Chargement du journal…</td></tr> : result.items.length === 0 ? <tr><td colSpan={5}>Aucun événement pour ces filtres.</td></tr> : result.items.map((entry) => <tr key={entry.id}><td className="muted-cell">{formatDateTime(entry.createdAt)}</td><td><strong>{formatAuditAction(entry.action, entry.entityType)}</strong></td><td><strong>{entry.actorName}</strong>{entry.actorEmail && <small className="table-subtitle">{entry.actorEmail}</small>}</td><td>{formatAuditEntity(entry.entityType)}<small className="table-subtitle audit-entity-id">{entry.entityId}</small></td><td className="audit-payload">{formatAuditPayload(entry.payload)}</td></tr>)}</tbody></table></div>
      <div className="settings-save-bar audit-pagination"><span>Page {page} / {pages} · {result.total} événement{result.total > 1 ? 's' : ''}</span><div><Button size="sm" icon={ChevronLeft} disabled={loading || offset === 0} onClick={() => setOffset((current) => Math.max(0, current - pageSize))}>Précédent</Button><Button size="sm" icon={ChevronRight} disabled={loading || offset + pageSize >= result.total} onClick={() => setOffset((current) => current + pageSize)}>Suivant</Button></div></div>
    </>}
  </Card>;
}
