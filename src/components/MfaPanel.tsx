import { useCallback, useEffect, useState } from 'react';
import { KeyRound, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { Badge, Button, Card, Field, Input } from './UI';

interface MfaStatus {
  enabled: boolean;
  pending: boolean;
  recoveryRemaining: number;
}

interface MfaSetup {
  secret: string;
  otpauthUrl: string;
}

const responseError = async (response: Response, fallback: string) => {
  const body = await response.json().catch(() => null) as { error?: string } | null;
  return body?.error ?? fallback;
};

export default function MfaPanel({ notify }: { notify: (message: string) => void }) {
  const [status, setStatus] = useState<MfaStatus | null>(null);
  const [setup, setSetup] = useState<MfaSetup | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const response = await apiFetch('/api/auth/mfa/status');
      if (!response.ok) throw new Error(await responseError(response, 'Statut MFA indisponible.'));
      setStatus(await response.json() as MfaStatus);
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Statut MFA indisponible.');
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const start = async () => {
    setBusy(true);
    setError('');
    try {
      const response = await apiFetch('/api/auth/mfa/setup', { method: 'POST' });
      if (!response.ok) throw new Error(await responseError(response, 'Initialisation MFA impossible.'));
      setSetup(await response.json() as MfaSetup);
      setRecoveryCodes([]);
      setCode('');
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Initialisation MFA impossible.');
    } finally {
      setBusy(false);
    }
  };

  const enable = async () => {
    setBusy(true);
    setError('');
    try {
      const response = await apiFetch('/api/auth/mfa/enable', { method: 'POST', body: JSON.stringify({ code }) });
      const body = await response.json().catch(() => null) as { recoveryCodes?: string[]; error?: string } | null;
      if (!response.ok || !body?.recoveryCodes) throw new Error(body?.error ?? 'Activation MFA impossible.');
      setRecoveryCodes(body.recoveryCodes);
      setSetup(null);
      setCode('');
      await load();
      notify('MFA activé. Sauvegardez maintenant les codes de récupération.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Activation MFA impossible.');
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    if (!window.confirm('Désactiver le MFA avec ce code ? La protection du compte sera réduite.')) return;
    setBusy(true);
    setError('');
    try {
      const response = await apiFetch('/api/auth/mfa', { method: 'DELETE', body: JSON.stringify({ code }) });
      if (!response.ok) throw new Error(await responseError(response, 'Désactivation MFA impossible.'));
      setCode('');
      setRecoveryCodes([]);
      await load();
      notify('MFA désactivé.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Désactivation MFA impossible.');
    } finally {
      setBusy(false);
    }
  };

  return <Card className="settings-card"><div className="settings-card-header"><span className="kpi-icon green"><ShieldCheck size={20} /></span><div><h2>Authentification à deux facteurs</h2><p>Protégez la connexion propriétaire avec une application TOTP et des codes de récupération.</p></div>{status && <Badge tone={status.enabled ? 'success' : status.pending ? 'warning' : 'neutral'}>{status.enabled ? 'Actif' : status.pending ? 'En attente' : 'Inactif'}</Badge>}</div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {!status && !error && <p>Chargement du statut MFA…</p>}
    {recoveryCodes.length > 0 && <div className="mfa-recovery"><div className="form-notice"><KeyRound size={16} /><span>Copiez ces codes dans un gestionnaire de mots de passe. Ils ne seront plus affichés et chacun ne fonctionne qu’une fois.</span></div><ul className="mfa-recovery-codes">{recoveryCodes.map((recoveryCode) => <li key={recoveryCode}><code>{recoveryCode}</code></li>)}</ul><Button variant="primary" onClick={() => setRecoveryCodes([])}>J’ai sauvegardé les codes</Button></div>}
    {setup && <div className="mfa-setup"><Field label="Clé secrète manuelle" hint="Ajoutez cette clé dans votre application TOTP. Elle ne sera plus affichée après l’activation."><Input readOnly value={setup.secret} onFocus={(event) => event.target.select()} autoComplete="off" /></Field><p><a className="text-link" href={setup.otpauthUrl}>Ouvrir cette configuration dans mon application d’authentification</a></p><Field label="Code à 6 chiffres de l’application *"><Input required autoComplete="one-time-code" inputMode="numeric" value={code} onChange={(event) => setCode(event.target.value)} placeholder="000000" /></Field><div className="settings-save-bar"><span>L’activation n’est effective qu’après validation de ce code.</span><Button variant="primary" disabled={busy || !code} onClick={() => void enable()}>Confirmer et activer</Button><Button variant="ghost" disabled={busy} onClick={() => { setSetup(null); setCode(''); void load(); }}>Annuler</Button></div></div>}
    {status && !setup && recoveryCodes.length === 0 && <>{status.enabled ? <div className="mfa-enabled"><p>Le MFA est actif. Il reste <strong>{status.recoveryRemaining}</strong> code{status.recoveryRemaining > 1 ? 's' : ''} de récupération inutilisé{status.recoveryRemaining > 1 ? 's' : ''}.</p><Field label="Code actuel ou code de récupération pour désactiver"><Input autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value)} placeholder="000000 ou XXXX-XXXX-XXXX-XXXX" /></Field><Button variant="danger" disabled={busy || !code} onClick={() => void disable()}>Désactiver le MFA</Button></div> : <div className="settings-save-bar"><span>{status.pending ? 'Une inscription est en attente. Reprenez-la pour afficher une nouvelle clé.' : 'Le MFA est facultatif et reste désactivé tant que vous ne l’activez pas.'}</span><Button variant="primary" disabled={busy} onClick={() => void start()}>{status.pending ? 'Reprendre la configuration' : 'Activer le MFA'}</Button></div>}</>}
  </Card>;
}
