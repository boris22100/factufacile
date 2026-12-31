import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { PublicUser, UserRole } from '../types';
import { apiFetch } from '../lib/api';
import { formatDate } from '../lib/utils';
import { Badge, Button, Card, Field, Input } from './UI';

export default function UsersPanel({ notify }: { notify: (message: string) => void }) {
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('member');
  const [busy, setBusy] = useState(false);
  const loadUsers = useCallback(async () => {
    try {
      const response = await apiFetch('/api/users');
      const result = await response.json().catch(() => null) as PublicUser[] | { error?: string } | null;
      if (!response.ok || !Array.isArray(result)) throw new Error(!Array.isArray(result) ? result?.error : 'Chargement impossible.');
      setUsers(result);
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Chargement impossible.');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void loadUsers(); }, [loadUsers]);

  const invite = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const response = await apiFetch('/api/users', { method: 'POST', body: JSON.stringify({ name, email, password, role }) });
      const result = await response.json().catch(() => null) as { error?: string } | null;
      if (!response.ok) throw new Error(result?.error ?? 'Invitation impossible.');
      setName(''); setEmail(''); setPassword(''); setRole('member');
      await loadUsers();
      notify('Utilisateur ajouté. Transmettez-lui son mot de passe temporaire par un canal sûr.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Invitation impossible.');
    } finally {
      setBusy(false);
    }
  };

  const update = async (user: PublicUser, changes: Partial<PublicUser>) => {
    setBusy(true);
    setError('');
    try {
      const response = await apiFetch(`/api/users/${user.id}`, { method: 'PUT', body: JSON.stringify({ ...user, ...changes }) });
      const result = await response.json().catch(() => null) as PublicUser | { error?: string } | null;
      if (!response.ok || !result || 'error' in result) throw new Error(result && 'error' in result ? result.error : 'Modification impossible.');
      setUsers((current) => current.map((item) => item.id === user.id ? result as PublicUser : item));
      notify('Permissions mises à jour.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Modification impossible.');
    } finally {
      setBusy(false);
    }
  };

  return <div className="users-panel"><Card className="settings-card"><div className="settings-card-header"><div><h2>Inviter un utilisateur</h2><p>Créez un compte membre ou en lecture seule. Aucun e-mail n’est envoyé automatiquement.</p></div></div><form onSubmit={invite}><div className="form-grid form-grid-2"><Field label="Nom complet *"><Input required value={name} onChange={(event) => setName(event.target.value)} /></Field><Field label="Adresse e-mail *"><Input required type="email" value={email} onChange={(event) => setEmail(event.target.value)} /></Field><Field label="Mot de passe temporaire *" hint="12 caractères minimum."><Input required type="password" minLength={12} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} /></Field><Field label="Rôle"><select className="select-input" value={role} onChange={(event) => setRole(event.target.value as UserRole)}><option value="member">Membre</option><option value="readonly">Lecture seule</option></select></Field></div><div className="settings-save-bar"><span>Le mot de passe est hashé avec scrypt avant stockage.</span><Button variant="primary" type="submit" disabled={busy}>Créer le compte</Button></div></form></Card>
    <Card className="settings-card"><div className="settings-card-header"><div><h2>Comptes et permissions</h2><p>Les membres modifient les données métier. Les comptes readonly ne peuvent que consulter.</p></div></div>{error && <p className="form-error" role="alert">{error}</p>}{loading ? <p>Chargement des comptes…</p> : <div className="table-wrap"><table className="data-table"><thead><tr><th>Utilisateur</th><th>Rôle</th><th>Statut</th><th>Créé le</th></tr></thead><tbody>{users.map((user) => <tr key={user.id}><td><strong>{user.name}</strong><small className="table-subtitle">{user.email}</small></td><td><select className="select-input" disabled={busy} value={user.role} onChange={(event) => void update(user, { role: event.target.value as UserRole })}><option value="owner">Propriétaire</option><option value="member">Membre</option><option value="readonly">Lecture seule</option></select></td><td><select className="select-input" disabled={busy} value={user.active ? 'active' : 'inactive'} onChange={(event) => void update(user, { active: event.target.value === 'active' })}><option value="active">Actif</option><option value="inactive">Désactivé</option></select></td><td><Badge tone={user.active ? 'success' : 'neutral'}>{user.active ? 'Actif' : 'Désactivé'}</Badge><small className="table-subtitle">{user.createdAt ? formatDate(user.createdAt) : ''}</small></td></tr>)}</tbody></table></div>}</Card>
  </div>;
}
