INSERT INTO companies (id, name, legal_name, siren, siret, vat_number, regime, address, postal_code, city, email, phone, invoice_prefix, payment_delay, late_penalty, profile, setup_completed, owner_name, retention_years)
VALUES ('default', 'Atelier Nova', 'Atelier Nova SASU', '912 456 789', '912 456 789 00021', 'FR 42 912456789', 'BIC', '24 rue des Ateliers', '69003', 'Lyon', 'bonjour@atelier-nova.fr', '04 78 00 12 34', 'FAC-2026', 30, '3 fois le taux d’intérêt légal', 'business', false, 'Camille Robert', 3)
ON CONFLICT (id) DO NOTHING;

INSERT INTO parties (id, company_id, kind, name, contact, email, phone, address, postal_code, city, siren, siret, vat_number, regime, status, tags, consent, consent_date, retention_until, notes, last_activity, total_billed)
VALUES
  ('party-1', 'default', 'client', 'Maison Lambert', 'Sophie Lambert', 'sophie@maisonlambert.fr', '06 12 44 87 21', '18 rue de la République', '69002', 'Lyon', '834 221 090', '834 221 090 00018', 'FR 12 834221090', 'BIC', 'Actif', '["Régulier", "B2B"]'::jsonb, true, '2026-01-12', '2029-01-12', 'Contact privilégié pour les projets de rénovation.', '2026-12-28', 12840),
  ('party-2', 'default', 'client', 'Studio Moka', 'Thomas Morel', 'thomas@studiomoka.fr', '06 33 19 82 40', '7 cours Vitton', '69006', 'Lyon', '901 442 301', '901 442 301 00012', 'FR 40 901442301', 'BNC', 'Actif', '["Design", "B2B"]'::jsonb, true, '2026-02-03', '2029-02-03', 'Facturation mensuelle pour l’accompagnement produit.', '2026-12-22', 8600)
ON CONFLICT (id) DO NOTHING;

INSERT INTO consent_records (party_id, purpose, granted, source, recorded_at, expires_at)
SELECT id, 'Communications commerciales', consent, 'Formulaire de création', created_at, retention_until FROM parties
ON CONFLICT DO NOTHING;

INSERT INTO events (id, company_id, party_id, party_name, title, type, event_date, start_time, end_time, location, status, description, amount)
VALUES ('event-1', 'default', 'party-1', 'Maison Lambert', 'Atelier cadrage refonte', 'Rendez-vous', '2026-12-30', '09:30', '10:30', 'Visio · Lien envoyé', 'Confirmé', 'Valider le périmètre et les livrables du premier sprint.', 0)
ON CONFLICT (id) DO NOTHING;

INSERT INTO documents (id, company_id, party_id, party_name, kind, number, issue_date, due_date, status, regime, notes, payment_method, created_at, sent_at)
VALUES ('doc-1', 'default', 'party-1', 'Maison Lambert', 'invoice', 'FAC-2026-0048', '2026-12-28', '2027-01-27', 'Envoyée', 'BIC', 'Merci de votre confiance.', 'Virement bancaire', '2026-12-28T09:15:00Z', '2026-12-28T09:20:00Z')
ON CONFLICT (id) DO NOTHING;

INSERT INTO document_lines (id, document_id, position, description, quantity, unit_price, vat_rate)
VALUES
  ('line-1', 'doc-1', 0, 'Accompagnement refonte · décembre', 1, 1800, 20),
  ('line-2', 'doc-1', 1, 'Atelier de cadrage', 2, 350, 20)
ON CONFLICT (id) DO NOTHING;

INSERT INTO catalog_items (id, company_id, name, description, kind, unit, unit_price, vat_rate, active, created_at)
VALUES
  ('catalog-1', 'default', 'Accompagnement mensuel', 'Suivi et accompagnement administratif mensuel.', 'Prestation', 'Forfait', 1200, 20, true, '2026-01-05T09:00:00Z'),
  ('catalog-2', 'default', 'Atelier de cadrage', 'Atelier de cadrage et restitution des livrables.', 'Prestation', 'Atelier', 350, 20, true, '2026-01-05T09:00:00Z'),
  ('catalog-3', 'default', 'Écran d’accueil', 'Fourniture et installation d’un écran d’accueil.', 'Produit', 'Unité', 450, 20, true, '2026-01-05T09:00:00Z')
ON CONFLICT (id) DO NOTHING;
