import { useEffect, useState, type FormEvent } from 'react';
import { KeyRound, Mail, Save, Send, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { Company, SmtpProvider, SmtpSecurity, SmtpSettingsResponse } from '../types';
import { Badge, Button, Card, Field, Input, Toggle } from './UI';

interface SmtpSettingsPanelProps {
  company: Company;
  notify: (message: string) => void;
}

const defaults = (company: Company): SmtpSettingsResponse => ({
  provider: 'custom',
  host: '',
  port: 587,
  secure: false,
  startTls: true,
  username: '',
  fromAddress: company.email,
  fromName: company.name || 'FactuFacile',
  heloName: 'factufacile.local',
  timeoutMs: 15000,
  enabled: false,
  hasPassword: false,
});

const errorFrom = async (response: Response, fallback: string) => {
  const result = await response.json().catch(() => null) as { error?: string } | null;
  return result?.error ?? fallback;
};

export default function SmtpSettingsPanel({ company, notify }: SmtpSettingsPanelProps) {
  const [settings, setSettings] = useState<SmtpSettingsResponse>(() => defaults(company));
  const [password, setPassword] = useState('');
  const [recipient, setRecipient] = useState(company.email);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void apiFetch('/api/smtp-settings').then(async (response) => {
      if (!response.ok) throw new Error(await errorFrom(response, 'Configuration SMTP indisponible.'));
      const result = await response.json() as SmtpSettingsResponse;
      if (active) {
        setSettings(result);
        setRecipient((current) => current || result.fromAddress || company.email);
      }
    }).catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : 'Configuration SMTP indisponible.'); });
    return () => { active = false; };
  }, [company.email]);

  const update = <K extends keyof SmtpSettingsResponse>(key: K, value: SmtpSettingsResponse[K]) => setSettings((current) => ({ ...current, [key]: value }));
  const security: SmtpSecurity = settings.secure ? 'tls' : settings.startTls ? 'starttls' : 'none';
  const changeSecurity = (value: SmtpSecurity) => setSettings((current) => ({ ...current, secure: value === 'tls', startTls: value === 'starttls', port: value === 'tls' && current.port === 587 ? 465 : value !== 'tls' && current.port === 465 ? 587 : current.port }));
  const changeProvider = (provider: SmtpProvider) => {
    const presets = {
      gmail: { host: 'smtp.gmail.com', port: 587, secure: false, startTls: true, username: company.email },
      brevo: { host: 'smtp-relay.brevo.com', port: 587, secure: false, startTls: true, username: '' },
      custom: { host: '', port: 587, secure: false, startTls: true, username: '' },
    };
    setSettings((current) => ({ ...current, ...presets[provider], provider, fromAddress: current.fromAddress || company.email, fromName: current.fromName || company.name }));
    setPassword('');
  };

  const persist = async () => {
    setError('');
    try {
      const response = await apiFetch('/api/smtp-settings', { method: 'PUT', body: JSON.stringify({ ...settings, password }) });
      if (!response.ok) throw new Error(await errorFrom(response, 'Enregistrement SMTP impossible.'));
      const result = await response.json() as SmtpSettingsResponse;
      setSettings(result);
      setPassword('');
      return result;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Enregistrement SMTP impossible.');
      return null;
    }
  };

  const save = async (event?: FormEvent) => {
    event?.preventDefault();
    setBusy('save');
    const result = await persist();
    if (result) notify('Configuration SMTP enregistrée. Le mot de passe reste chiffré.');
    setBusy('');
  };

  const test = async () => {
    const to = recipient.trim() || company.email;
    if (!window.confirm(`Envoyer un e-mail de test à ${to} ? Ce message ne contient aucune donnée client ou facture.`)) return;
    setBusy('test');
    const saved = await persist();
    if (saved) {
      try {
        const response = await apiFetch('/api/smtp-settings/test', { method: 'POST', body: JSON.stringify({ to }) });
        if (!response.ok) throw new Error(await errorFrom(response, 'Échec du test SMTP.'));
        notify(`E-mail de test accepté par le serveur SMTP pour ${to}.`);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Échec du test SMTP.');
      }
    }
    setBusy('');
  };

  const remove = async () => {
    if (!window.confirm('Supprimer la configuration SMTP et son secret chiffré ? Les relances utiliseront alors uniquement le repli .env s’il existe.')) return;
    setBusy('delete');
    setError('');
    try {
      const response = await apiFetch('/api/smtp-settings', { method: 'DELETE' });
      if (!response.ok) throw new Error(await errorFrom(response, 'Suppression SMTP impossible.'));
      setSettings(defaults(company));
      setPassword('');
      notify('Configuration SMTP et secret supprimés.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Suppression SMTP impossible.');
    } finally {
      setBusy('');
    }
  };

  return <Card className="settings-card"><div className="settings-card-header"><span className="kpi-icon blue"><Mail size={20} /></span><div><h2>Serveur SMTP</h2><p>Gmail, Brevo ou votre serveur auto-hébergé, avec un secret chiffré séparé.</p></div><Badge tone={settings.hasPassword ? 'success' : 'neutral'}>{settings.hasPassword ? 'Secret chiffré' : 'Aucun secret'}</Badge></div>
    <form onSubmit={(event) => void save(event)}><div className="form-grid form-grid-2">
      <Field label="Fournisseur"><select className="select-input" value={settings.provider} onChange={(event) => changeProvider(event.target.value as SmtpProvider)}><option value="gmail">Gmail</option><option value="brevo">Brevo</option><option value="custom">Libre / auto-hébergé</option></select></Field>
      <Field label="Chiffrement de la connexion"><select className="select-input" value={security} onChange={(event) => changeSecurity(event.target.value as SmtpSecurity)}><option value="starttls">STARTTLS (recommandé, port 587)</option><option value="tls">TLS implicite (souvent port 465)</option><option value="none">Sans TLS (boucle locale uniquement)</option></select></Field>
      <Field label="Serveur SMTP *"><Input required value={settings.host} onChange={(event) => update('host', event.target.value)} placeholder="smtp.example.com" autoComplete="off" /></Field>
      <Field label="Port *"><Input required type="number" min="1" max="65535" value={settings.port} onChange={(event) => update('port', Number(event.target.value))} /></Field>
      <Field label="Nom d’utilisateur SMTP" hint={settings.provider === 'gmail' ? 'Adresse Gmail ; utilisez un mot de passe d’application Google.' : settings.provider === 'brevo' ? 'Identifiant SMTP fourni par Brevo.' : 'Laissez vide si votre relais local n’exige pas d’authentification.'}><Input value={settings.username} onChange={(event) => update('username', event.target.value)} autoComplete="off" /></Field>
      <Field label="Mot de passe ou clé SMTP" hint={settings.hasPassword ? 'Laisser vide pour conserver le secret chiffré existant.' : 'Stocké avec AES-256-GCM, jamais renvoyé par l’API ni inclus dans les sauvegardes.'}><Input type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder={settings.hasPassword ? '•••••••• (conservé)' : 'Secret du fournisseur'} autoComplete="new-password" /></Field>
      <Field label="Adresse d’expédition *"><Input required type="email" value={settings.fromAddress} onChange={(event) => update('fromAddress', event.target.value)} /></Field>
      <Field label="Nom d’expédition"><Input value={settings.fromName} onChange={(event) => update('fromName', event.target.value)} /></Field>
      <Field label="Destinataire du test" hint="Le bouton demande une confirmation avant tout envoi réel."><Input type="email" value={recipient} onChange={(event) => setRecipient(event.target.value)} /></Field>
    </div><div className="setting-row"><div><strong>Configuration active pour le planificateur</strong><p>Les trois validations restent nécessaires : cette option, les préférences de relance et REMINDER_SCHEDULER=true sur le serveur.</p></div><Toggle checked={settings.enabled} onChange={(checked) => update('enabled', checked)} label="Configuration SMTP active" /></div>
    <div className="form-notice"><KeyRound size={16} /><span>Pour enregistrer un mot de passe, configurez une clé base64 de 32 octets distincte dans SMTP_CREDENTIALS_KEY. Gmail exige un mot de passe d’application ; Brevo exige une clé SMTP et un expéditeur vérifié.</span></div>
    {error && <p className="form-error" role="alert">{error}</p>}<div className="settings-save-bar"><span>Les modifications sont rechargées au prochain passage du planificateur.</span><Button type="submit" variant="primary" icon={Save} disabled={Boolean(busy)}>Enregistrer</Button><Button type="button" icon={Send} disabled={Boolean(busy)} onClick={() => void test()}>{busy === 'test' ? 'Test en cours…' : 'Enregistrer et envoyer un test'}</Button><Button type="button" variant="danger" icon={Trash2} disabled={Boolean(busy)} onClick={() => void remove()}>Supprimer</Button></div></form>
  </Card>;
}
