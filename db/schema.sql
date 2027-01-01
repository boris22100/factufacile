CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS companies (
  id text PRIMARY KEY DEFAULT 'default',
  profile text NOT NULL DEFAULT 'business',
  setup_completed boolean NOT NULL DEFAULT true,
  owner_name text NOT NULL DEFAULT 'Responsable',
  profession text NOT NULL DEFAULT '',
  professional_id text NOT NULL DEFAULT '',
  practice_type text NOT NULL DEFAULT '',
  retention_years integer NOT NULL DEFAULT 3,
  name text NOT NULL,
  legal_name text NOT NULL,
  siren text NOT NULL DEFAULT '',
  siret text NOT NULL DEFAULT '',
  vat_number text NOT NULL DEFAULT '',
  regime text NOT NULL CHECK (regime IN ('BIC', 'BNC')),
  address text NOT NULL DEFAULT '',
  postal_code text NOT NULL DEFAULT '',
  city text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  invoice_prefix text NOT NULL,
  payment_delay integer NOT NULL DEFAULT 30 CHECK (payment_delay >= 0),
  customer_account text NOT NULL DEFAULT '411000',
  sales_account text NOT NULL DEFAULT '707000',
  vat_account text NOT NULL DEFAULT '445710',
  bank_account text NOT NULL DEFAULT '512000',
  sales_journal text NOT NULL DEFAULT 'VT',
  bank_journal text NOT NULL DEFAULT 'BQ',
  email_notifications boolean NOT NULL DEFAULT false,
  automatic_reminders boolean NOT NULL DEFAULT false,
  late_penalty text NOT NULL DEFAULT '',
  pdp text NOT NULL DEFAULT 'Non configurée',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE companies ADD COLUMN IF NOT EXISTS profile text NOT NULL DEFAULT 'business';
ALTER TABLE companies ADD COLUMN IF NOT EXISTS setup_completed boolean NOT NULL DEFAULT true;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS owner_name text NOT NULL DEFAULT 'Responsable';
ALTER TABLE companies ADD COLUMN IF NOT EXISTS profession text NOT NULL DEFAULT '';
ALTER TABLE companies ADD COLUMN IF NOT EXISTS professional_id text NOT NULL DEFAULT '';
ALTER TABLE companies ADD COLUMN IF NOT EXISTS practice_type text NOT NULL DEFAULT '';
ALTER TABLE companies ADD COLUMN IF NOT EXISTS retention_years integer NOT NULL DEFAULT 3;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS customer_account text NOT NULL DEFAULT '411000';
ALTER TABLE companies ADD COLUMN IF NOT EXISTS sales_account text NOT NULL DEFAULT '707000';
ALTER TABLE companies ADD COLUMN IF NOT EXISTS vat_account text NOT NULL DEFAULT '445710';
ALTER TABLE companies ADD COLUMN IF NOT EXISTS bank_account text NOT NULL DEFAULT '512000';
ALTER TABLE companies ADD COLUMN IF NOT EXISTS sales_journal text NOT NULL DEFAULT 'VT';
ALTER TABLE companies ADD COLUMN IF NOT EXISTS bank_journal text NOT NULL DEFAULT 'BQ';
ALTER TABLE companies ADD COLUMN IF NOT EXISTS email_notifications boolean NOT NULL DEFAULT false;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS automatic_reminders boolean NOT NULL DEFAULT false;
ALTER TABLE companies DROP CONSTRAINT IF EXISTS companies_profile_check;
ALTER TABLE companies ADD CONSTRAINT companies_profile_check CHECK (profile IN ('business', 'paramedical'));
ALTER TABLE companies DROP CONSTRAINT IF EXISTS companies_retention_years_check;
ALTER TABLE companies ADD CONSTRAINT companies_retention_years_check CHECK (retention_years BETWEEN 1 AND 50);

CREATE TABLE IF NOT EXISTS parties (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  company_id text NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('client', 'patient', 'supplier')),
  name text NOT NULL,
  contact text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '',
  postal_code text NOT NULL DEFAULT '',
  city text NOT NULL DEFAULT '',
  country text NOT NULL DEFAULT 'France',
  siren text NOT NULL DEFAULT '',
  siret text NOT NULL DEFAULT '',
  vat_number text NOT NULL DEFAULT '',
  regime text NOT NULL CHECK (regime IN ('BIC', 'BNC')),
  status text NOT NULL CHECK (status IN ('Actif', 'Prospect', 'Archivé')),
  tags jsonb NOT NULL DEFAULT '[]'::jsonb,
  consent boolean NOT NULL DEFAULT false,
  consent_date date,
  retention_until date,
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  last_activity date,
  total_billed numeric(14,2) NOT NULL DEFAULT 0 CHECK (total_billed >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE parties DROP CONSTRAINT IF EXISTS parties_kind_check;
ALTER TABLE parties ADD CONSTRAINT parties_kind_check CHECK (kind IN ('client', 'patient', 'supplier'));

CREATE TABLE IF NOT EXISTS consent_records (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  party_id text NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
  purpose text NOT NULL,
  granted boolean NOT NULL,
  source text NOT NULL DEFAULT '',
  recorded_at timestamptz NOT NULL DEFAULT now(),
  expires_at date
);

CREATE TABLE IF NOT EXISTS gdpr_requests (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  party_id text REFERENCES parties(id) ON DELETE SET NULL,
  request_type text NOT NULL CHECK (request_type IN ('access', 'rectification', 'erasure', 'portability', 'opposition')),
  status text NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'in_progress', 'completed', 'rejected')),
  details text NOT NULL DEFAULT '',
  requested_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE TABLE IF NOT EXISTS events (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  company_id text NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  party_id text REFERENCES parties(id) ON DELETE SET NULL,
  party_name text NOT NULL DEFAULT '',
  title text NOT NULL,
  type text NOT NULL CHECK (type IN ('Rendez-vous', 'Intervention', 'Réunion', 'Échéance')),
  event_date date NOT NULL,
  start_time text NOT NULL,
  end_time text NOT NULL,
  location text NOT NULL DEFAULT '',
  status text NOT NULL CHECK (status IN ('Planifié', 'Confirmé', 'Terminé', 'Annulé')),
  description text NOT NULL DEFAULT '',
  amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS documents (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  company_id text NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  party_id text REFERENCES parties(id) ON DELETE SET NULL,
  party_name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('invoice', 'quote', 'credit')),
  number text NOT NULL,
  issue_date date NOT NULL,
  due_date date NOT NULL,
  status text NOT NULL CHECK (status IN ('Brouillon', 'Envoyée', 'Payée', 'En retard', 'Accepté', 'Refusé', 'Avoir')),
  regime text NOT NULL CHECK (regime IN ('BIC', 'BNC')),
  notes text NOT NULL DEFAULT '',
  payment_method text NOT NULL DEFAULT '',
  origin_document_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  paid_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, number)
);

ALTER TABLE documents ADD COLUMN IF NOT EXISTS origin_document_id text;

CREATE TABLE IF NOT EXISTS document_lines (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  document_id text NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  position integer NOT NULL DEFAULT 0,
  description text NOT NULL,
  quantity numeric(12,2) NOT NULL CHECK (quantity > 0),
  unit_price numeric(14,2) NOT NULL CHECK (unit_price >= 0),
  vat_rate numeric(5,2) NOT NULL CHECK (vat_rate IN (0, 2.1, 5.5, 10, 20)),
  vat_category text,
  vat_exemption_reason text NOT NULL DEFAULT '',
  CONSTRAINT document_lines_vat_category_check CHECK (vat_category IS NULL OR vat_category IN ('S', 'E', 'AE'))
);

ALTER TABLE document_lines ADD COLUMN IF NOT EXISTS vat_category text;
ALTER TABLE document_lines ADD COLUMN IF NOT EXISTS vat_exemption_reason text NOT NULL DEFAULT '';
ALTER TABLE document_lines DROP CONSTRAINT IF EXISTS document_lines_vat_category_check;
ALTER TABLE document_lines ADD CONSTRAINT document_lines_vat_category_check CHECK (vat_category IS NULL OR vat_category IN ('S', 'E', 'AE'));

CREATE TABLE IF NOT EXISTS document_payments (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  document_id text NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  payment_date date NOT NULL,
  method text NOT NULL DEFAULT '',
  reference text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS document_reminders (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  document_id text NOT NULL UNIQUE REFERENCES documents(id) ON DELETE CASCADE,
  recipient text NOT NULL DEFAULT '',
  status text NOT NULL CHECK (status IN ('sending', 'sent', 'failed', 'skipped')),
  error text NOT NULL DEFAULT '',
  message_id text NOT NULL DEFAULT '',
  attempted_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS pdp_events (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  company_id text NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  document_id text NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  actor text NOT NULL,
  status text NOT NULL CHECK (status IN ('prepared', 'transmitted', 'acknowledged', 'rejected', 'received', 'refused', 'cancelled')),
  provider_reference text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '',
  occurred_at timestamptz NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS smtp_settings (
  id text PRIMARY KEY DEFAULT 'default',
  company_id text NOT NULL UNIQUE REFERENCES companies(id) ON DELETE CASCADE,
  provider text NOT NULL DEFAULT 'custom' CHECK (provider IN ('gmail', 'brevo', 'custom')),
  host text NOT NULL DEFAULT '',
  port integer NOT NULL DEFAULT 587 CHECK (port BETWEEN 1 AND 65535),
  secure boolean NOT NULL DEFAULT false,
  start_tls boolean NOT NULL DEFAULT true,
  username text NOT NULL DEFAULT '',
  from_address text NOT NULL DEFAULT '',
  from_name text NOT NULL DEFAULT 'FactuFacile',
  helo_name text NOT NULL DEFAULT 'factufacile.local',
  timeout_ms integer NOT NULL DEFAULT 15000 CHECK (timeout_ms BETWEEN 1000 AND 60000),
  enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS smtp_secrets (
  company_id text PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  ciphertext text NOT NULL,
  iv text NOT NULL,
  tag text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS catalog_items (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  company_id text NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  kind text NOT NULL CHECK (kind IN ('Produit', 'Prestation')),
  unit text NOT NULL DEFAULT 'Unité',
  unit_price numeric(14,2) NOT NULL CHECK (unit_price >= 0),
  vat_rate numeric(5,2) NOT NULL CHECK (vat_rate IN (0, 2.1, 5.5, 10, 20)),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  company_id text NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name text NOT NULL,
  email text NOT NULL,
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('owner', 'member', 'readonly')),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, email)
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf_token text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS user_mfa (
  user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  ciphertext text NOT NULL,
  iv text NOT NULL,
  tag text NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS user_mfa_recovery (
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash text NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, code_hash)
);

CREATE TABLE IF NOT EXISTS user_mfa_challenges (
  token_hash text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS exports (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  company_id text NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name text NOT NULL,
  format text NOT NULL,
  status text NOT NULL CHECK (status IN ('Généré', 'Envoyé', 'Erreur')),
  size text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  company_id text NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  actor text NOT NULL DEFAULT 'system',
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS parties_company_kind_idx ON parties(company_id, kind);
CREATE INDEX IF NOT EXISTS parties_name_idx ON parties(company_id, name);
CREATE INDEX IF NOT EXISTS events_company_date_idx ON events(company_id, event_date, start_time);
CREATE INDEX IF NOT EXISTS documents_company_issue_idx ON documents(company_id, issue_date DESC);
CREATE INDEX IF NOT EXISTS documents_party_idx ON documents(party_id);
CREATE INDEX IF NOT EXISTS documents_origin_idx ON documents(company_id, origin_document_id);
CREATE INDEX IF NOT EXISTS document_lines_document_idx ON document_lines(document_id, position);
CREATE INDEX IF NOT EXISTS document_payments_document_idx ON document_payments(document_id, payment_date);
CREATE INDEX IF NOT EXISTS document_reminders_attempt_idx ON document_reminders(attempted_at, status);
CREATE INDEX IF NOT EXISTS pdp_events_document_idx ON pdp_events(company_id, document_id, occurred_at DESC, recorded_at DESC);
CREATE INDEX IF NOT EXISTS catalog_items_company_idx ON catalog_items(company_id, active, name);
CREATE INDEX IF NOT EXISTS users_company_email_idx ON users(company_id, email);
CREATE INDEX IF NOT EXISTS sessions_user_expiry_idx ON sessions(user_id, expires_at);
CREATE INDEX IF NOT EXISTS user_mfa_recovery_user_idx ON user_mfa_recovery(user_id, used_at);
CREATE INDEX IF NOT EXISTS user_mfa_challenges_user_expiry_idx ON user_mfa_challenges(user_id, expires_at);
CREATE INDEX IF NOT EXISTS audit_logs_entity_idx ON audit_logs(company_id, entity_type, entity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_created_idx ON audit_logs(company_id, created_at DESC, id);
CREATE INDEX IF NOT EXISTS audit_logs_action_idx ON audit_logs(company_id, action, created_at DESC);

CREATE OR REPLACE FUNCTION touch_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS companies_touch ON companies;
CREATE TRIGGER companies_touch BEFORE UPDATE ON companies FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
DROP TRIGGER IF EXISTS parties_touch ON parties;
CREATE TRIGGER parties_touch BEFORE UPDATE ON parties FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
DROP TRIGGER IF EXISTS events_touch ON events;
CREATE TRIGGER events_touch BEFORE UPDATE ON events FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
DROP TRIGGER IF EXISTS documents_touch ON documents;
CREATE TRIGGER documents_touch BEFORE UPDATE ON documents FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
DROP TRIGGER IF EXISTS document_reminders_touch ON document_reminders;
CREATE TRIGGER document_reminders_touch BEFORE UPDATE ON document_reminders FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
DROP TRIGGER IF EXISTS smtp_settings_touch ON smtp_settings;
CREATE TRIGGER smtp_settings_touch BEFORE UPDATE ON smtp_settings FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
DROP TRIGGER IF EXISTS smtp_secrets_touch ON smtp_secrets;
CREATE TRIGGER smtp_secrets_touch BEFORE UPDATE ON smtp_secrets FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
DROP TRIGGER IF EXISTS catalog_items_touch ON catalog_items;
CREATE TRIGGER catalog_items_touch BEFORE UPDATE ON catalog_items FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
DROP TRIGGER IF EXISTS users_touch ON users;
CREATE TRIGGER users_touch BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
DROP TRIGGER IF EXISTS user_mfa_touch ON user_mfa;
CREATE TRIGGER user_mfa_touch BEFORE UPDATE ON user_mfa FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
