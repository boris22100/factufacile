import { useState, type FormEvent } from 'react';
import {
  ArrowLeft, ArrowRight, Building2, Check, FileText, HeartPulse, LockKeyhole,
  Moon, ShieldCheck, Sparkles, Sun, UserRound, Users,
} from 'lucide-react';
import type { Company, Theme } from '../types';
import { companySetupError, isParamedical, normalizeCompany } from '../lib/workspace';
import { Button, Field, Input } from './UI';

interface SetupWizardProps {
  company: Company;
  theme: Theme;
  error?: string;
  onToggleTheme: () => void;
  onComplete: (company: Company, keepDemoData: boolean) => void;
  onExploreDemo: () => void;
}

const steps = ['Activité', 'Structure', 'Facturation'];

export default function SetupWizard({ company, theme, error, onToggleTheme, onComplete, onExploreDemo }: SetupWizardProps) {
  const [step, setStep] = useState(0);
  const [form, setForm] = useState<Company>({ ...normalizeCompany(company), setupCompleted: false });
  const [keepDemoData, setKeepDemoData] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [localError, setLocalError] = useState('');
  const paramedical = isParamedical(form);

  function update<K extends keyof Company>(field: K, value: Company[K]) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  const selectProfile = (profile: Company['profile']) => {
    setForm((current) => ({
      ...current,
      profile,
      regime: profile === 'paramedical' ? 'BNC' : 'BIC',
      practiceType: profile === 'paramedical' ? current.practiceType || 'Libéral' : '',
    }));
    setLocalError('');
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (step < steps.length - 1) {
      setLocalError('');
      setStep((current) => current + 1);
      return;
    }
    const validationError = companySetupError(form);
    if (validationError || !confirmed) {
      setLocalError(validationError || 'Confirmez avoir vérifié les informations et les mentions applicables à votre activité.');
      return;
    }
    onComplete({ ...form, setupCompleted: true }, keepDemoData);
  };

  return <div className={`app-shell setup-shell theme-${theme}`}>
    <header className="setup-header">
      <div className="brand setup-brand"><span className="brand-mark"><span /><span /><span /></span><span>factu<span>facile</span></span></div>
      <div className="setup-header-actions">
        <button className="setup-demo-link" onClick={onExploreDemo}><Sparkles size={15} /> Explorer la démo</button>
        <button className="icon-button" onClick={onToggleTheme} aria-label="Changer de thème">{theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}</button>
      </div>
    </header>
    <main className="setup-main">
      <div className="setup-heading">
        <span className="setup-eyebrow"><Sparkles size={15} /> Assistant de paramétrage</span>
        <h1>Paramétrons votre espace de travail.</h1>
        <p>Quelques informations administratives suffisent pour adapter les fiches, l’agenda et la facturation à votre activité.</p>
      </div>
      <ol className="setup-steps" aria-label="Étapes du paramétrage">{steps.map((label, index) => <li key={label} className={`${index === step ? 'active' : ''} ${index < step ? 'done' : ''}`} aria-current={index === step ? 'step' : undefined}><span>{index < step ? <Check size={14} /> : index + 1}</span><strong>{label}</strong></li>)}</ol>
      <div className="setup-layout">
        <form className="setup-form card" onSubmit={submit}>
          {step === 0 && <section>
            <div className="setup-section-heading"><span><UserRound size={20} /></span><div><h2>Quelle est votre activité ?</h2><p>Ce choix distingue les relations commerciales des suivis patients.</p></div></div>
            <div className="setup-profile-grid">
              <button type="button" className={`setup-profile-card ${!paramedical ? 'selected' : ''}`} onClick={() => selectProfile('business')} aria-pressed={!paramedical}>
                <span className="setup-profile-icon"><Building2 size={23} /></span><strong>Commerce & services</strong><p>Clients, fournisseurs, devis, interventions et factures.</p><span className="setup-profile-check">{!paramedical && <Check size={15} />}</span>
              </button>
              <button type="button" className={`setup-profile-card ${paramedical ? 'selected' : ''}`} onClick={() => selectProfile('paramedical')} aria-pressed={paramedical}>
                <span className="setup-profile-icon"><HeartPulse size={23} /></span><strong>Paramédical</strong><p>Patients séparés des clients & payeurs, rendez-vous et facturation administrative.</p><span className="setup-profile-check">{paramedical && <Check size={15} />}</span>
              </button>
            </div>
            {paramedical && <div className="form-grid form-grid-2 setup-profile-fields">
              <Field label="Profession ou spécialité *" hint="Indiquez votre exercice réel, sans choisir une nomenclature de facturation automatique."><Input required value={form.profession} onChange={(event) => update('profession', event.target.value)} placeholder="Ex. Infirmier, kinésithérapeute, orthophoniste…" /></Field>
              <Field label="Identifiant professionnel" hint="RPPS, ADELI ou identifiant applicable, selon votre profession."><Input value={form.professionalId} onChange={(event) => update('professionalId', event.target.value)} placeholder="Facultatif si non applicable" /></Field>
            </div>}
            <div className="form-notice"><ShieldCheck size={16} /><span>{paramedical ? 'Les patients et les clients & payeurs auront des annuaires distincts. Cet assistant ne demande aucune donnée médicale.' : 'Vous pourrez modifier ces informations dans les Paramètres après la configuration.'}</span></div>
          </section>}
          {step === 1 && <section>
            <div className="setup-section-heading"><span><Building2 size={20} /></span><div><h2>Votre structure et vos coordonnées</h2><p>Ces informations identifient l’émetteur des documents et le responsable de l’espace.</p></div></div>
            <div className="form-grid form-grid-2">
              <Field label="Nom du responsable *"><Input required value={form.ownerName} onChange={(event) => update('ownerName', event.target.value)} placeholder="Prénom et nom" autoComplete="name" /></Field>
              <Field label="Nom commercial *"><Input required value={form.name} onChange={(event) => update('name', event.target.value)} placeholder="Nom affiché dans l’interface" /></Field>
              <Field label="Raison sociale *"><Input required value={form.legalName} onChange={(event) => update('legalName', event.target.value)} placeholder="Nom légal de l’émetteur" /></Field>
              <Field label="Régime fiscal"><select className="select-input" value={form.regime} onChange={(event) => update('regime', event.target.value as Company['regime'])}><option value="BIC">BIC</option><option value="BNC">BNC</option></select></Field>
              <Field label="SIREN" hint="Selon votre statut et vos obligations."><Input value={form.siren} onChange={(event) => update('siren', event.target.value)} placeholder="000 000 000" /></Field>
              <Field label="SIRET"><Input value={form.siret} onChange={(event) => update('siret', event.target.value)} placeholder="000 000 000 00000" /></Field>
              <Field label="Adresse" className="field-full"><Input value={form.address} onChange={(event) => update('address', event.target.value)} autoComplete="street-address" /></Field>
              <Field label="Code postal"><Input value={form.postalCode} onChange={(event) => update('postalCode', event.target.value)} autoComplete="postal-code" /></Field>
              <Field label="Ville"><Input value={form.city} onChange={(event) => update('city', event.target.value)} autoComplete="address-level2" /></Field>
              <Field label="E-mail professionnel"><Input type="email" value={form.email} onChange={(event) => update('email', event.target.value)} autoComplete="email" /></Field>
              <Field label="Téléphone"><Input value={form.phone} onChange={(event) => update('phone', event.target.value)} autoComplete="tel" /></Field>
              {paramedical && <><Field label="Mode d’exercice"><select className="select-input" value={form.practiceType} onChange={(event) => update('practiceType', event.target.value)}><option value="Libéral">Libéral</option><option value="Cabinet / structure">Cabinet / structure</option><option value="Salarié">Salarié</option><option value="Autre">Autre</option></select></Field><Field label="N° de TVA intracommunautaire" hint="Si applicable à votre situation."><Input value={form.vatNumber} onChange={(event) => update('vatNumber', event.target.value)} /></Field></>}
            </div>
          </section>}
          {step === 2 && <section>
            <div className="setup-section-heading"><span><FileText size={20} /></span><div><h2>Facturation et confidentialité</h2><p>Définissez les règles utilisées par les prochains documents et les nouvelles fiches.</p></div></div>
            <div className="form-grid form-grid-2">
              <Field label="Préfixe des factures *"><Input required value={form.invoicePrefix} onChange={(event) => update('invoicePrefix', event.target.value)} /></Field>
              <Field label="Délai de règlement (jours)"><Input required type="number" min="0" value={form.paymentDelay} onChange={(event) => update('paymentDelay', Number(event.target.value))} /></Field>
              {!paramedical && <Field label="N° de TVA intracommunautaire"><Input value={form.vatNumber} onChange={(event) => update('vatNumber', event.target.value)} /></Field>}
              <Field label="Conservation des fiches (années) *" hint="À adapter à vos obligations et à votre politique documentée."><Input required type="number" min="1" max="50" value={form.retentionYears} onChange={(event) => update('retentionYears', Number(event.target.value))} /></Field>
              <Field label="Pénalités de retard" className="field-full"><Input value={form.latePenalty} onChange={(event) => update('latePenalty', event.target.value)} /></Field>
              <Field label="Plateforme de dématérialisation" className="field-full" hint="Facultatif à ce stade."><Input value={form.pdp} onChange={(event) => update('pdp', event.target.value)} placeholder="Non configurée" /></Field>
            </div>
            <fieldset className="setup-data-choice"><legend>Données au démarrage</legend><label className={!keepDemoData ? 'selected' : ''}><input type="radio" name="data-choice" checked={!keepDemoData} onChange={() => setKeepDemoData(false)} /><span><strong>Espace vierge — recommandé</strong><small>Ne conserver aucune fiche, écriture ou facture de démonstration.</small></span></label><label className={keepDemoData ? 'selected' : ''}><input type="radio" name="data-choice" checked={keepDemoData} onChange={() => setKeepDemoData(true)} /><span><strong>Conserver les données de démonstration</strong><small>Pour découvrir le prototype avec des exemples fictifs.</small></span></label></fieldset>
            {paramedical && <div className="form-notice setup-health-notice"><LockKeyhole size={16} /><span>N’effectuez aucune saisie de diagnostic, traitement, NIR ou donnée de santé dans ce prototype. Avant tout usage réel : validez le secret professionnel, les habilitations, l’hébergement HDS si applicable, les sauvegardes et les règles propres à votre profession.</span></div>}
            <label className="checkbox-row setup-confirm"><input type="checkbox" required checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} /><span><strong>J’ai vérifié ces informations</strong><small>Je validerai les mentions fiscales, sociales et professionnelles applicables à mon exercice.</small></span></label>
          </section>}
          {(localError || error) && <div className="setup-error" role="alert">{localError || error}</div>}
          <div className="setup-form-actions">{step > 0 ? <Button type="button" icon={ArrowLeft} onClick={() => { setLocalError(''); setStep((current) => current - 1); }}>Précédent</Button> : <span />}<Button type="submit" variant="primary" icon={step === steps.length - 1 ? Check : ArrowRight}>{step === steps.length - 1 ? 'Terminer le paramétrage' : 'Continuer'}</Button></div>
        </form>
        <aside className="setup-summary card">
          <span className="setup-summary-icon">{paramedical ? <HeartPulse size={22} /> : <Building2 size={22} />}</span>
          <h2>Votre espace en un coup d’œil</h2>
          <dl><div><dt>Profil</dt><dd>{paramedical ? 'Paramédical' : 'Commerce & services'}</dd></div><div><dt>Responsable</dt><dd>{form.ownerName || 'À renseigner'}</dd></div><div><dt>Structure</dt><dd>{form.name || 'À renseigner'}</dd></div><div><dt>Régime</dt><dd>{form.regime}</dd></div></dl>
          {paramedical ? <div className="setup-summary-note"><Users size={17} /><p><strong>Patients</strong> pour les suivis individuels.<br /><strong>Clients & payeurs</strong> pour les organismes et relations de facturation.<br /><strong>Aucune donnée médicale</strong> dans ce prototype.</p></div> : <div className="setup-summary-note"><Users size={17} /><p><strong>Clients</strong> pour vos ventes et <strong>fournisseurs</strong> pour vos achats, dans deux annuaires distincts.</p></div>}
        </aside>
      </div>
    </main>
  </div>;
}
