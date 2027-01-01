import { useState, type ChangeEvent } from 'react';
import { Download, Upload } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { Button, Card } from './UI';

interface BackupPanelProps {
  connection: string;
  notify: (message: string) => void;
}

export default function BackupPanel({ connection, notify }: BackupPanelProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const available = connection === 'PostgreSQL';
  const download = async () => {
    setBusy(true);
    setError('');
    try {
      const response = await apiFetch('/api/backup');
      if (!response.ok) {
        const result = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(result?.error ?? 'Export impossible.');
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `factufacile-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      notify('Sauvegarde PostgreSQL téléchargée.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Export impossible.');
    } finally {
      setBusy(false);
    }
  };
  const restore = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const content = await file.text();
      JSON.parse(content);
      if (!window.confirm('La restauration remplacera toutes les données métier actuelles. Les comptes et sessions seront conservés. Continuer ?')) return;
      const response = await apiFetch('/api/backup/restore', { method: 'POST', body: content });
      const result = await response.json().catch(() => null) as { error?: string } | null;
      if (!response.ok) throw new Error(result?.error ?? 'Restauration impossible.');
      notify('Restauration terminée. Rechargement des données…');
      window.setTimeout(() => window.location.reload(), 800);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Fichier de sauvegarde invalide.');
    } finally {
      setBusy(false);
      input.value = '';
    }
  };

  return <div className="backup-panel"><Card className="settings-card"><div className="settings-card-header"><span className="kpi-icon green"><Download size={20} /></span><div><h2>Exporter PostgreSQL</h2><p>Téléchargez une copie cohérente des données métier dans une transaction en lecture seule.</p></div></div><div className="form-notice"><span>Les comptes, sessions et secrets SMTP ne sont jamais inclus dans le fichier. La configuration SMTP restaurée reste désactivée.</span></div><div className="settings-save-bar"><span>Conservez le fichier chiffré dans un emplacement séparé.</span><Button variant="primary" icon={Download} disabled={!available || busy} onClick={() => void download()}>Télécharger la sauvegarde</Button></div></Card>
    <Card className="settings-card"><div className="settings-card-header"><span className="kpi-icon orange"><Upload size={20} /></span><div><h2>Restaurer une sauvegarde</h2><p>La restauration remplace les données métier dans une transaction unique. Elle est annulée automatiquement en cas d’erreur.</p></div></div><div className="form-notice"><span>Action destructive : testez d’abord la restauration sur une base jetable et conservez une copie de la base actuelle.</span></div>{error && <p className="form-error" role="alert">{error}</p>}<div className="settings-save-bar"><span>Fichiers JSON ou .enc produits par FactuFacile · 25 Mo maximum.</span><label className={`button button-secondary button-md ${!available || busy ? 'button-disabled' : ''}`}><Upload size={16} />Choisir un fichier<input type="file" accept="application/json,.json,.enc" disabled={!available || busy} onChange={(event) => void restore(event)} hidden /></label></div></Card>
    {!available && <p className="form-error">Connectez PostgreSQL pour utiliser l’export et la restauration.</p>}
  </div>;
}
