# FactuFacile

Prototype de logiciel de facturation et de gestion commerciale pour les indépendants et les PME françaises. L’interface s’inspire de la logique d’ERPNext : une vue d’ensemble, des listes filtrables, des fiches détaillées et un cycle de vente relié à l’activité.

## Fonctionnalités du prototype

- **Pilotage** : indicateurs d’encaissement, factures en attente, rendez-vous, clients actifs, chiffre d’affaires, pipeline et derniers documents.
- **CRM clients / fournisseurs** : recherche, filtres, étiquettes, coordonnées, SIREN/SIRET, TVA, régime BIC/BNC et historique d’activité.
- **RGPD** : consentement, finalité, date de conservation, export JSON d’une fiche, archivage et suppression avec confirmation. Le centre de conformité contient un registre simplifié.
- **Agenda & interventions** : rendez-vous, réunions, échéances et interventions, vues semaine/liste, statuts, lieu, contact et valeur estimée. Une intervention peut être transformée en facture.
- **Cycle de vente** : devis, factures et avoirs, lignes multiples, calculs HT/TVA/TTC, numérotation séquentielle, statuts, règlement et transformation d’un devis accepté.
- **TVA française** : taux 20 %, 10 %, 5,5 %, 2,1 % et 0 %. Les régimes BIC et BNC sont portés par les fiches et les documents.
- **Exports** : CSV générique, pré-export FEC tabulé, trames d’import pour Sage/Cegid/EBP et XML UBL de travail avec échappement des données.
- **Interface** : onglets horizontaux ou verticaux, thème clair/sombre persistant, recherche globale, création rapide et mise en page responsive.
- **Persistance** : mode démonstration dans le navigateur, API Node en mémoire ou PostgreSQL avec schéma relationnel, contraintes, index et journal d’audit.

## Démarrage rapide sans base de données

Prérequis : Node.js 22 et npm.

```bash
npm install
npm run dev
```

- Interface Vite : `http://127.0.0.1:5173`
- API : `http://127.0.0.1:3001/api/health`

Le mode démo utilise les données de `src/data.ts` et conserve les modifications dans le `localStorage` du navigateur. L’API utilise alors un stockage en mémoire. Ces deux modes sont volontairement séparés : pour un essai persistant et partagé, configurez PostgreSQL.

## Démarrage avec PostgreSQL

Prérequis supplémentaires : Docker avec Docker Compose.

```bash
cp .env.example .env
docker compose up -d
npm run dev
```

Le fichier `.env` contient une `DATABASE_URL` locale à adapter. Ne commitez jamais le fichier `.env` ni un mot de passe réel. Le conteneur PostgreSQL est publié uniquement sur `127.0.0.1:5432`. Au premier démarrage du volume, Docker exécute :

1. `db/schema.sql` : tables, contraintes, index, triggers et audit.
2. `db/seed.sql` : entreprise et jeu de données initial minimal.

Si le volume existe déjà, appliquez les migrations avec votre outil PostgreSQL habituel avant de redémarrer l’API. L’interface affiche **Base connectée** lorsque la requête de santé PostgreSQL réussit, sinon **Mode démo**.

Pour servir le build de production sur le loopback :

```bash
npm run build
npm run start
```

L’adresse est alors `http://127.0.0.1:3001`. Le port se règle avec `FACTUFACILE_PORT`, et non avec le `PORT` potentiellement imposé par la plateforme hôte.

## Vérifications

```bash
npm run typecheck
npm test
npm run build
npm audit
```

Les tests couvrent les calculs HT/TVA/TTC, la TVA à zéro, le CSV UTF-8, l’équilibre débit/crédit du pré-export FEC, les totaux UBL et l’échappement XML.

## Structure

```text
db/                 Schéma PostgreSQL et seed
server/             API Express, persistance PostgreSQL et repli mémoire
src/components/     Shell, onglets, formulaires et composants UI
src/pages/          Dashboard, CRM, agenda, facturation, exports, conformité
src/lib/            Calculs, formats et générateurs CSV/FEC/UBL
src/data.ts         Jeu de démonstration
tests/              Tests Vitest
```

## Conformité : périmètre et limites

Ce dépôt est un **prototype fonctionnel**, pas une certification juridique, fiscale ou de sécurité. Les écrans de conformité indiquent les contrôles à effectuer avant production.

- La franchise en base et la mention « TVA non applicable, article 293 B du CGI » doivent être validées selon la situation réelle de l’entreprise.
- Le FEC fourni est un **pré-export de travail**. Le plan comptable, les journaux, les comptes auxiliaires, les lettrages, les dates de validation et les écritures de paiement doivent être mappés et validés avec l’expert-comptable.
- Les exports Sage, Cegid et EBP sont des trames génériques : leurs formats d’import exacts dépendent de la version et du paramétrage du logiciel.
- Le XML UBL est une base de travail. L’assemblage **Factur-X**, le PDF/A-3, les profils EN 16931, les signatures, l’annuaire et la transmission à une **PDP immatriculée** restent à implémenter et à tester.
- Le calendrier 2026/2027 affiché est indicatif et doit être vérifié selon la taille de l’entreprise et l’actualité réglementaire applicable.
- Avant production : authentification et contrôle d’accès par rôle, chiffrement TLS, sauvegardes testées, archivage à valeur probante, registre des traitements complet, information des personnes, contrats de sous-traitance, DPO et procédure de violation de données.

## Prochaines étapes recommandées

1. Valider le modèle fiscal et le plan comptable avec un expert-comptable.
2. Ajouter l’authentification, les rôles et l’isolation multi-entreprise côté serveur.
3. Brancher une PDP et automatiser les statuts du cycle de vie électronique.
4. Générer les PDF légaux et Factur-X, puis ajouter l’archivage probant.
5. Industrialiser les migrations, les sauvegardes PostgreSQL et les tests d’intégration.
