# FactuFacile

Prototype de facturation et de CRM pour indépendants, PME et professionnels du paramédical, inspiré d’ERPNext. Un assistant initial paramètre l’activité et la facturation, avec des fiches clients, patients et fournisseurs distinctes.

Les documents sont téléchargeables en PDF A4. Les paiements partiels sont historisés, le solde et les retards sont calculés automatiquement. Une relance peut être préparée dans la messagerie ou envoyée par le planificateur SMTP optionnel, désactivé par défaut. Le catalogue centralise les produits et prestations réutilisables avec leur prix HT et leur TVA.

## Exports comptables

Les comptes clients, ventes, TVA et banque ainsi que les journaux de ventes et de banque sont paramétrables dans **Paramètres → Facturation**. Les exports FEC, Sage, Cegid et EBP reposent sur des écritures équilibrées et des contrôles bloquants avant téléchargement. Les trames Sage, Cegid et EBP restent à faire valider par un expert-comptable. Consulter le [guide des exports comptables](docs/exports-comptables.md).

## TVA et avoirs

Les lignes à TVA positive utilisent la catégorie `S`. Pour une ligne à **0 %**, il faut choisir explicitement `E` (exonération) ou `AE` (autoliquidation) et saisir le motif juridique, limité à 255 caractères. FactuFacile ne déduit pas ce régime du seul taux et n’ajoute plus automatiquement « TVA non applicable, article 293 B du CGI ». Les anciennes lignes positives sans catégorie restent compatibles avec `S` ; les anciennes lignes à 0 % incomplètes restent bloquées pour les exports concernés jusqu’à leur complétion.

Un avoir doit référencer une facture émise existante, pour le même client et à une date antérieure ou égale. Cette référence et les données de TVA sont conservées dans PostgreSQL et les sauvegardes, puis reprises dans les formulaires, l’API, le CII, l’UBL et le PDF.

## Facturation électronique et PDP

Le socle local de **Conformité → Facturation électronique** contrôle les factures et avoirs émis, produit un XML CII D16B de travail avec un rapport JSON, et conserve des statuts PDP déclarés manuellement par le propriétaire. Le CII groupe la TVA par catégorie et taux, émet les motifs d’exonération et place la référence de l’avoir dans `ApplicableHeaderTradeSettlement`. En mode démo, l’historique PDP reste dans le navigateur ; avec PostgreSQL, il est persisté dans `pdp_events`, sauvegardé et protégé par le rôle owner et le CSRF.

Ces artefacts ne sont **ni une certification EN 16931, ni un Factur-X, ni une transmission PDP**. La CI valide huit fixtures CII avec les XSD D16B et le Schematron EN 16931 officiels, sans réseau dans le conteneur ; chaque document métier et les tests avec la PDP restent à valider séparément. L’UBL de l’avoir reste une structure `Invoice` de type `381`, pas un `CreditNote` complet. Le PDF actuel n’est pas un PDF/A-3 avec pièce jointe CII et ne doit pas être présenté comme Factur-X. Consulter le [guide du socle CII / PDP](docs/facturation-electronique.md) et le [guide de validation CII officielle](validation/cii/README.md) pour les contrôles, les versions et les limites.

## Relances automatiques

Les préférences de notification sont persistées dans PostgreSQL et réservées au propriétaire. L’interface SMTP propose Gmail, Brevo et des champs libres pour un serveur auto-hébergé ; le mot de passe est chiffré avec AES-256-GCM dans une table séparée, exclue des sauvegardes. Le planificateur optionnel envoie au maximum une relance par facture en retard avec solde impayé, historise chaque tentative et évite les doublons. Il est désactivé par défaut et ne doit être activé qu’après un test explicite vers sa propre adresse. Consulter le [guide des relances automatiques](docs/relances.md).

### Configuration SMTP sur le serveur

Après une sauvegarde, générer une clé dédiée et la renseigner dans `.env`, sans la commiter ni la partager :

```bash
openssl rand -base64 32
```

```dotenv
SMTP_CREDENTIALS_KEY=remplacer-par-la-cle-generee
REMINDER_SCHEDULER=false
```

Cette clé doit être distincte de `BACKUP_ENCRYPTION_KEY`. Depuis une copie du dépôt à jour et avec une session GHCR authentifiée, appliquer la migration puis déployer :

```bash
set -a
. ./.env
set +a
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/schema.sql
docker compose pull
docker compose up -d
docker compose ps
```

Le propriétaire configure ensuite **Paramètres → Préférences → Serveur SMTP**, saisit le secret dans l’interface et utilise **Enregistrer et envoyer un test** vers sa propre adresse. Après réception, il peut activer les préférences et la configuration, puis passer `REMINDER_SCHEDULER=true`. Les préréglages, le repli `.env`, la restauration et le dépannage sont détaillés dans le [guide des relances](docs/relances.md).

## Comptes et sauvegardes

En production, l’authentification est obligatoire par défaut. Le premier lancement propose la création du compte propriétaire, puis la connexion par e-mail et mot de passe. Les rôles owner, member et readonly, les sessions HTTP-only et la protection CSRF sont documentés dans le [guide Comptes et sauvegardes](docs/auth-backup.md). Le propriétaire consulte dans **Paramètres → Journal d’audit** les connexions et actions sensibles, avec filtres et pagination ; les secrets sont masqués et les restaurations conservent l’historique local. Un MFA TOTP facultatif, avec codes de récupération et clé `MFA_CREDENTIALS_KEY` dédiée, peut être activé dans **Paramètres → Sécurité**.

## Docker Compose

Prérequis : Docker Compose, une image FactuFacile préconstruite et PostgreSQL externe.

1. Copier `.env.example` vers `.env`, puis renseigner `FACTUFACILE_IMAGE`, `DATABASE_URL` et `BACKUP_ENCRYPTION_KEY` avec une clé aléatoire base64 de 32 octets. Ajouter `MFA_CREDENTIALS_KEY` uniquement si vous activez le MFA propriétaire.
2. Initialiser ou mettre à jour la base avec `db/schema.sql` et `psql` (script idempotent). Adapter `db/seed.sql` avant d’utiliser des données de démonstration.
3. Avec l’image GHCR privée, s’authentifier puis démarrer :

```bash
docker login ghcr.io
docker compose pull
docker compose up -d
curl --fail http://127.0.0.1:3001/api/health
```

Le mode démo est désactivé et le port est publié sur `127.0.0.1` par défaut. Le healthcheck échoue tant que la base n’est pas initialisée. Le service `backup`, sans port exposé, écrit des sauvegardes chiffrées dans un volume Docker toutes les 24 heures par défaut. Consulter le [guide Docker Compose et GHCR](docs/publication-ghcr.md) pour le déploiement et le [guide Comptes et sauvegardes](docs/auth-backup.md) pour la clé, la surveillance et la restauration.

## Démarrage local

Prérequis : Node.js 22 et npm.

```bash
npm ci
npm run dev
```

Ouvrir [l’interface](http://127.0.0.1:5173). Sans configuration, les données de démonstration sont conservées dans le navigateur et l’API utilise la mémoire.

Au premier lancement, l’assistant demande le responsable, la profession si applicable, la structure, le régime fiscal, la numérotation et la durée de conservation. Consulter le [guide du profil paramédical](docs/paramedical.md) pour les informations requises et la distinction patients/clients & payeurs.

## Sécurité

Trivy analyse les dépendances avant les builds et l’image Docker avant tout push GHCR, sans token à configurer. Les vulnérabilités `HIGH` et `CRITICAL`, même sans correctif, bloquent la CI et la publication. Consulter la [politique de sécurité CI/CD](docs/security.md).

Le suivi des consentements RGPD est intégré, mais ce prototype ne certifie pas la conformité fiscale, comptable ou RGPD. Faire valider les exports par un expert-comptable. Avant une utilisation réelle, faire valider l’archivage probant, Factur-X avec une PDP, le MFA, la copie externe des sauvegardes et les exercices périodiques de restauration. Pour le paramédical, aucune donnée de santé ne doit être saisie ; les prérequis HDS et professionnels sont détaillés dans le [guide de confidentialité](docs/paramedical.md).

## Vérifications

```bash
npm run typecheck
npm test
npm run build
npm audit
```

La CI exécute aussi `npm run test:postgres` sur un PostgreSQL 16 jetable : migration des champs fiscaux, restauration, rollback, chiffrement et restauration HTTP des sauvegardes automatisées. Les tests API fiscale et SMTP utilisent uniquement `127.0.0.1` et les tests de relances un `mailer` factice : aucun e-mail réel ni appel PDP n’est effectué.
