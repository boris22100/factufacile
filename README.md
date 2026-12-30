# FactuFacile

Prototype de facturation et de gestion commerciale pour les indépendants et PME françaises, inspiré d’ERPNext.

## Fonctionnalités

- Dashboard, clients/fournisseurs et suivi des consentements RGPD.
- Agenda, rendez-vous et interventions facturables.
- Devis, factures, avoirs et règlements.
- TVA française, régimes BIC/BNC et exports CSV, pré-FEC et XML UBL.
- Onglets horizontaux/verticaux, thème clair/sombre et interface responsive.
- Mode démo local ou persistance PostgreSQL avec API Node.

## Démarrage local

Prérequis : Node.js 22 et npm.

```bash
npm ci
npm run dev
```

Ouvrir [l’interface](http://127.0.0.1:5173). Sans configuration, les données de démonstration sont conservées dans le navigateur et l’API utilise la mémoire.

## Sécurité

**Trivy analyse les dépendances avant les builds, puis l’image Docker avant tout push GHCR.** Les vulnérabilités `HIGH` et `CRITICAL`, y compris sans correctif, bloquent la CI et la publication. Aucun secret à configurer. Consulter la [politique de sécurité CI/CD](docs/security.md).

## Déploiement Docker

Prérequis : Docker Compose et PostgreSQL externe managé.

1. Publier ou tirer l’image avec le [guide GHCR](docs/publication-ghcr.md).
2. Copier `.env.example` vers `.env`, puis renseigner `FACTUFACILE_IMAGE` et `DATABASE_URL`.
3. Appliquer `db/schema.sql` et un `db/seed.sql` adapté à votre entreprise avec `psql`.

```bash
docker compose pull
docker compose up -d
curl --fail http://127.0.0.1:3001/api/health
```

Le Compose utilise l’image préconstruite sans la reconstruire. Le mode démo est désactivé et le healthcheck échoue tant que la base n’est pas initialisée. Le port est publié sur `127.0.0.1` par défaut.

## Vérifications

```bash
npm run typecheck
npm test
npm run build
npm audit
```

La CI enchaîne **Security** (dépendances), puis **Verify** (tests, build et scan de l’image). La publication GHCR suit la même chaîne et ne pousse l’image qu’après un scan réussi.

## Limites

Ce prototype ne certifie pas la conformité fiscale, comptable ou RGPD. Les exports FEC/UBL sont des bases de travail à valider avec un expert-comptable. Avant production : authentification, sauvegardes, archivage probant et intégration Factur-X avec une PDP immatriculée restent à mettre en place.
