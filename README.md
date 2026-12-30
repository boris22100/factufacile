# FactuFacile

Prototype de facturation et de gestion commerciale pour les indépendants et PME françaises, inspiré d’ERPNext.

## Fonctionnalités

- Dashboard, clients/fournisseurs et suivi des consentements RGPD.
- Agenda, rendez-vous et interventions facturables.
- Devis, factures, avoirs, règlements et transformation d’un devis accepté.
- TVA française, régimes BIC/BNC et mentions de facturation.
- Exports CSV, pré-FEC et XML UBL.
- Onglets horizontaux/verticaux, thème clair/sombre et interface responsive.
- Mode démo local ou persistance PostgreSQL avec API Node.

## Démarrage

Prérequis : Node.js 22 et npm.

```bash
npm install
npm run dev
```

Ouvrir [l’interface](http://127.0.0.1:5173). Sans configuration, les données de démonstration sont conservées dans le navigateur et l’API utilise la mémoire.

### Déploiement Docker

PostgreSQL est **externe et managé**. Copier `.env.example` vers `.env`, renseigner `FACTUFACILE_IMAGE` et `DATABASE_URL`, puis appliquer `db/schema.sql` et un `db/seed.sql` adapté à votre entreprise avec `psql`.

```bash
docker build -t factufacile:local .
docker compose up -d
```

Le Compose utilise l’image préconstruite sans la reconstruire. Le mode démo y est désactivé et le healthcheck échoue tant que la base n’est pas initialisée. Le port est publié sur `127.0.0.1` par défaut, derrière un reverse proxy si nécessaire.

### Publication GHCR

Le workflow manuel **Publish GHCR** publie une image privée avec `packages: write`. Le lancer depuis GitHub Actions, puis utiliser la commande `docker pull` affichée ; une authentification GHCR sera requise.

## Vérifications

```bash
npm run typecheck
npm test
npm run build
npm audit
```

La CI GitHub Actions exécute ces contrôles sur les pushs et les pull requests.

## Limites

Ce prototype ne certifie pas la conformité fiscale, comptable ou RGPD. Les exports FEC/UBL sont des bases de travail à valider avec un expert-comptable. Avant production : authentification, sauvegardes, archivage probant et intégration Factur-X avec une PDP immatriculée restent à mettre en place.
