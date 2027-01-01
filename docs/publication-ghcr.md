# Publication et utilisation de l’image GHCR

Le workflow **Publish GHCR** construit l’image Docker localement, la scanne avec Trivy, puis la publie seulement si le scan réussit sous :

```text
ghcr.io/boris22100/factufacile:<tag>
```

Le tag demandé et un tag `sha-<commit>` sont publiés. Le package reste **privé** : son pull nécessite une authentification GitHub.

## 1. Prérequis

- Le workflow doit être présent sur `main`.
- Les politiques du dépôt ou de l’organisation doivent autoriser `packages: write` pour `GITHUB_TOKEN`.
- L’intégration GitHub doit disposer des droits Packages nécessaires. Un workflow ne peut pas contourner une restriction imposée par ces politiques.
- Pour tirer une image privée, prévoir un **personal access token classic** avec la portée `read:packages` et un compte autorisé à lire le package.

Ne jamais committer de token dans `.env`, le README ou un workflow. Le workflow utilise uniquement `secrets.GITHUB_TOKEN` dans GitHub Actions.

## 2. Publier une image

Dans GitHub, ouvrir **Actions → Publish GHCR → Run workflow**, sélectionner `main` et renseigner le tag, par exemple `latest` ou `0.1.0`.

Équivalent en CLI :

```bash
gh workflow run publish.yml --repo boris22100/factufacile --ref main --raw-field tag=latest
```

Le workflow valide le tag, analyse les dépendances, construit l’image localement et la scanne avec Trivy. Seul un scan réussi autorise le login puis le push vers GHCR. Le workflow vérifie ensuite que le package est privé et affiche la commande de pull et le digest. Le détail des contrôles est dans la [politique de sécurité CI/CD](security.md).

> **Attention :** un package GHCR public permet un pull anonyme. Éviter de changer sa visibilité sans validation explicite ; le passage de public à privé peut être irréversible.

## 3. Tirer l’image

Se connecter interactivement pour éviter d’écrire le token dans l’historique du shell :

```bash
docker login ghcr.io --username boris22100
docker pull ghcr.io/boris22100/factufacile:latest
```

Le mot de passe demandé est le personal access token, pas le mot de passe GitHub. Pour un déploiement reproductible, utiliser le digest affiché par le workflow plutôt que le tag mutable `latest`.

## 4. Utiliser l’image dans Compose

Dans `.env`, renseigner au minimum :

```bash
FACTUFACILE_IMAGE=ghcr.io/boris22100/factufacile:latest
ALLOW_DEMO_MODE=false
DATABASE_URL=postgresql://USER:PASSWORD@DB_HOST:5432/DB_NAME?sslmode=require
BACKUP_ENCRYPTION_KEY=coller-ici-une-cle-base64-de-32-octets
BACKUP_INTERVAL_HOURS=24
BACKUP_RETENTION_DAYS=30
```

Générer la clé avec `openssl rand -base64 32` puis la copier dans `.env`, sans la committer ni la journaliser. Sur une installation existante, ajouter cette variable avant de recréer les conteneurs : elle est requise par l’application pour restaurer les fichiers `.enc` et par le service de sauvegarde.

Après `docker login`, lancer :

```bash
docker compose pull
docker compose up -d
docker compose ps
```

Le Compose ne reconstruit pas l’image. Il utilise celle qui vient d’être tirée et attend une base PostgreSQL externe. Il démarre aussi le service `backup`, sans port exposé, qui écrit des fichiers AES-256-GCM dans le volume `factufacile-backups`. Vérifier que `app` et `backup` sont sains avec `docker compose ps`. La clé, le statut, la rétention et la restauration sont détaillés dans le [guide Comptes et sauvegardes](auth-backup.md). Les relances SMTP sont désactivées par défaut ; leur configuration et leur activation progressive sont décrites dans le [guide des relances](relances.md).

## 5. Initialiser la base externe

Adapter `db/seed.sql` à l’entreprise : il contient des données de démonstration. Après avoir exporté `DATABASE_URL` dans le shell, appliquer :

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/schema.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/seed.sql
```

Sur une base existante, rejouer uniquement `db/schema.sql` pour appliquer les évolutions sans réinitialiser les données. Cette mise à jour ajoute notamment les tables `document_payments` et `catalog_items` utilisées par l’historique des règlements et le catalogue, ainsi que les six colonnes de comptes et journaux comptables. Après migration, vérifier ces paramètres dans **Paramètres → Facturation** selon le [guide des exports comptables](exports-comptables.md). Ne rejouer `db/seed.sql` que pour un environnement de démonstration.

Vérifier ensuite l’état du service :

```bash
curl --fail http://127.0.0.1:3001/api/health
```

La réponse attendue est `{"status":"ok","database":"postgresql"}`.

Au premier lancement, ouvrir l’application et créer le compte propriétaire. `AUTH_REQUIRED=true` est la valeur par défaut en production. Ne désactiver l’authentification que pour une démonstration locale isolée. Consulter le [guide Comptes et sauvegardes](auth-backup.md) pour les rôles, les cookies et la procédure de restauration.

## 6. Dépannage

### `Resource not accessible by integration` ou HTTP 403

Les droits Packages sont insuffisants ou bloqués par une politique GitHub. Faire vérifier par un administrateur les permissions `packages: write` du workflow et les droits de l’intégration. Relancer ensuite le workflow manuellement.

### `unauthorized` ou `denied` pendant `docker pull`

Refaire `docker login ghcr.io` avec un personal access token classic `read:packages`. Vérifier aussi que le compte possède le droit de lecture sur le package privé.

### `manifest unknown` ou `not found`

Vérifier le propriétaire, le nom du dépôt et le tag. Contrôler que le run **Publish GHCR** est terminé avec succès et utiliser la référence exacte affichée dans ses logs.

### Le scan Trivy échoue

Aucune image n’est poussée si les dépendances ou l’image présentent une vulnérabilité bloquante. Consulter le rapport d’artefact et la [politique de sécurité CI/CD](security.md), corriger la cause, puis relancer la publication.

### Healthcheck 503 ou `database: unavailable`

La base externe est injoignable ou son initialisation est incomplète. Vérifier `DATABASE_URL`, le SSL, les règles réseau, puis appliquer le schéma et le seed. Le mode démo est volontairement désactivé : l’application ne bascule pas silencieusement en mémoire.

### Le service `backup` est `unhealthy`

Contrôler `docker compose logs backup` et `docker compose exec backup cat /backups/status.json`. Vérifier `DATABASE_URL`, la clé base64 de 32 octets, les permissions du volume et la place disque. Le healthcheck échoue aussi si le dernier succès dépasse l’intervalle configuré, avec cinq minutes de tolérance. Ne pas supprimer le volume pour faire disparaître l’alerte.

### Visibilité inattendue

Le workflow échoue si le package n’est pas privé. Ne pas poursuivre le déploiement avant d’avoir vérifié les paramètres du package dans GHCR.

## Référence

[Documentation officielle du GitHub Container Registry](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry)
