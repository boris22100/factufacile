import { useState, type FormEvent } from 'react';
import type { PublicUser } from '../types';
import { apiFetch } from '../lib/api';
import { Button, Field, Input } from './UI';

interface AuthProps {
  mode: 'login' | 'setup';
  onAuthenticated: (user: PublicUser, csrfToken: string) => void;
}

interface AuthResult {
  user?: PublicUser;
  csrfToken?: string;
  mfaRequired?: boolean;
  mfaToken?: string;
  error?: string;
}

export default function Auth({ mode, onAuthenticated }: AuthProps) {
  const setup = mode === 'setup';
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [mfaToken, setMfaToken] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    if (setup && password !== confirmation) { setError('Les deux mots de passe ne correspondent pas.'); return; }
    setSubmitting(true);
    try {
      const response = await apiFetch(mfaToken ? '/api/auth/mfa' : setup ? '/api/auth/setup' : '/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(mfaToken ? { mfaToken, code: mfaCode } : setup ? { name, email, password } : { email, password }),
      });
      const result = await response.json().catch(() => null) as AuthResult | null;
      if (!mfaToken && result?.mfaRequired && result.mfaToken) {
        setMfaToken(result.mfaToken);
        setPassword('');
        setMfaCode('');
        return;
      }
      if (!response.ok || !result?.user || !result.csrfToken) {
        setError(result?.error ?? 'La connexion a échoué. Vérifiez les informations puis réessayez.');
        return;
      }
      onAuthenticated(result.user, result.csrfToken);
    } catch {
      setError('Le serveur est injoignable. Réessayez dans quelques instants.');
    } finally {
      setSubmitting(false);
    }
  };

  const title = mfaToken ? 'Validation en deux étapes' : setup ? 'Créez le compte propriétaire' : 'Connexion à FactuFacile';
  const description = mfaToken ? 'Saisissez le code à 6 chiffres de votre application ou un code de récupération à usage unique.' : setup ? 'Le premier compte administrera les utilisateurs, les paramètres et les sauvegardes.' : 'Utilisez votre adresse e-mail et votre mot de passe pour accéder à votre espace.';
  return <main className="auth-screen"><section className="auth-card"><div className="auth-brand">factu<span>facile</span></div><span className="auth-eyebrow">Espace sécurisé</span><h1>{title}</h1><p>{description}</p><form onSubmit={submit}><div className="auth-fields">{mfaToken ? <Field label="Code MFA ou code de récupération *"><Input required autoFocus autoComplete="one-time-code" autoCapitalize="characters" spellCheck={false} value={mfaCode} onChange={(event) => setMfaCode(event.target.value)} placeholder="000000 ou XXXX-XXXX-XXXX-XXXX" /></Field> : <>{setup && <Field label="Nom complet *"><Input required autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} /></Field>}<Field label="Adresse e-mail *"><Input required type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="vous@entreprise.fr" /></Field><Field label="Mot de passe *" hint={setup ? '12 caractères minimum.' : undefined}><Input required type="password" minLength={setup ? 12 : undefined} autoComplete={setup ? 'new-password' : 'current-password'} value={password} onChange={(event) => setPassword(event.target.value)} /></Field>{setup && <Field label="Confirmer le mot de passe *"><Input required type="password" minLength={12} autoComplete="new-password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></Field>}</>}</div>{error && <p className="form-error" role="alert">{error}</p>}<Button type="submit" variant="primary" className="auth-submit" disabled={submitting}>{submitting ? 'Validation…' : mfaToken ? 'Valider le code' : setup ? 'Créer le compte propriétaire' : 'Se connecter'}</Button>{mfaToken && <Button type="button" variant="ghost" className="auth-submit" disabled={submitting} onClick={() => { setMfaToken(''); setMfaCode(''); setError(''); }}>Retour à la connexion</Button>}</form><small className="auth-security">Mot de passe hashé avec scrypt · session HTTP-only · protection CSRF{mfaToken ? ' · MFA TOTP' : ''}</small></section></main>;
}
