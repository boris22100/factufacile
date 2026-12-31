import { useState, type FormEvent } from 'react';
import type { PublicUser } from '../types';
import { apiFetch } from '../lib/api';
import { Button, Field, Input } from './UI';

interface AuthProps {
  mode: 'login' | 'setup';
  onAuthenticated: (user: PublicUser, csrfToken: string) => void;
}

export default function Auth({ mode, onAuthenticated }: AuthProps) {
  const setup = mode === 'setup';
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    if (setup && password !== confirmation) { setError('Les deux mots de passe ne correspondent pas.'); return; }
    setSubmitting(true);
    try {
      const response = await apiFetch(setup ? '/api/auth/setup' : '/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(setup ? { name, email, password } : { email, password }),
      });
      const result = await response.json().catch(() => null) as { user?: PublicUser; csrfToken?: string; error?: string } | null;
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

  return <main className="auth-screen"><section className="auth-card"><div className="auth-brand">factu<span>facile</span></div><span className="auth-eyebrow">Espace sécurisé</span><h1>{setup ? 'Créez le compte propriétaire' : 'Connexion à FactuFacile'}</h1><p>{setup ? 'Le premier compte administrera les utilisateurs, les paramètres et les sauvegardes.' : 'Utilisez votre adresse e-mail et votre mot de passe pour accéder à votre espace.'}</p><form onSubmit={submit}><div className="auth-fields">{setup && <Field label="Nom complet *"><Input required autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} /></Field>}<Field label="Adresse e-mail *"><Input required type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="vous@entreprise.fr" /></Field><Field label="Mot de passe *" hint={setup ? '12 caractères minimum.' : undefined}><Input required type="password" minLength={setup ? 12 : undefined} autoComplete={setup ? 'new-password' : 'current-password'} value={password} onChange={(event) => setPassword(event.target.value)} /></Field>{setup && <Field label="Confirmer le mot de passe *"><Input required type="password" minLength={12} autoComplete="new-password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></Field>}</div>{error && <p className="form-error" role="alert">{error}</p>}<Button type="submit" variant="primary" className="auth-submit" disabled={submitting}>{submitting ? 'Connexion…' : setup ? 'Créer le compte propriétaire' : 'Se connecter'}</Button></form><small className="auth-security">Mot de passe hashé avec scrypt · session HTTP-only · protection CSRF</small></section></main>;
}
