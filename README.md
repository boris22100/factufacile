# FactuFacile

Prototype de facturation et de CRM pour indépendants et PME françaises, inspiré d’ERPNext : clients/fournisseurs RGPD, agenda, factures, TVA française, régimes BIC/BNC et exports comptables.

## Docker Compose

Prérequis : Docker Compose, une image FactuFacile préconstruite et PostgreSQL externe.

1. Copier `.env.example` vers `.env`, puis renseigner `FACTUFACILE_IMAGE` et `DATABASE_URL`.
2. Initialiser la base avec `db/schema.sql` et `psql`. Adapter `db/seed.sql` avant d’utiliser des données de démonstration.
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

## Sécurité

Trivy analyse les dépendances avant les builds et l’image Docker avant tout push GHCR, sans token à configurer. Les vulnérabilités `HIGH` et `CRITICAL`, même sans correctif, bloquent la CI et la publication. Consulter la [politique de sécurité CI/CD](docs/security.md).

Le suivi des consentements RGPD est intégré, mais ce prototype ne certifie pas la conformité fiscale, comptable ou RGPD. Faire valider les exports par un expert-comptable. Avant production : authentification, sauvegardes, archivage probant et Factur-X avec une PDP immatriculée restent à mettre en place.

## Vérifications

```bash
npm run typecheck
npm test
npm run build
npm audit
```
