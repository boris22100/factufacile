# FactuFacile

Prototype de facturation et de CRM pour indépendants, PME et professionnels du paramédical, inspiré d’ERPNext. Un assistant initial paramètre l’activité et la facturation, avec des fiches clients, patients et fournisseurs distinctes.

Les documents sont téléchargeables en PDF A4. Les paiements partiels sont historisés, le solde et les retards sont calculés automatiquement, et une relance peut être préparée dans la messagerie pour les factures en retard. Le catalogue centralise les produits et prestations réutilisables avec leur prix HT et leur TVA.

## Docker Compose

Prérequis : Docker Compose, une image FactuFacile préconstruite et PostgreSQL externe.

1. Copier `.env.example` vers `.env`, puis renseigner `FACTUFACILE_IMAGE` et `DATABASE_URL`.
2. Initialiser ou mettre à jour la base avec `db/schema.sql` et `psql` (script idempotent). Adapter `db/seed.sql` avant d’utiliser des données de démonstration.
3. Avec l’image GHCR privée, s’authentifier puis démarrer :

```bash
docker login ghcr.io
docker compose pull
docker compose up -d
curl --fail http://127.0.0.1:3001/api/health
```

Le mode démo est désactivé et le port est publié sur `127.0.0.1` par défaut. Le healthcheck échoue tant que la base n’est pas initialisée. Consulter le [guide Docker Compose et GHCR](docs/publication-ghcr.md) pour la publication, le pull et l’initialisation détaillée.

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

Le suivi des consentements RGPD est intégré, mais ce prototype ne certifie pas la conformité fiscale, comptable ou RGPD. Faire valider les exports par un expert-comptable. Avant production : authentification, sauvegardes, archivage probant et Factur-X avec une PDP immatriculée restent à mettre en place. Pour le paramédical, aucune donnée de santé ne doit être saisie ; les prérequis HDS et professionnels sont détaillés dans le [guide de confidentialité](docs/paramedical.md).

## Vérifications

```bash
npm run typecheck
npm test
npm run build
npm audit
```
