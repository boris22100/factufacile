# Comptes et sauvegardes

## Authentification

En production, `AUTH_REQUIRED` vaut `true` par défaut. Au premier lancement, ouvrir FactuFacile et créer le compte propriétaire. Ce compte pourra inviter des membres et gérer les sauvegardes.

| Rôle | Permissions |
| --- | --- |
| `owner` | Données métier, paramètres, déclarations PDP, comptes utilisateurs et sauvegardes |
| `member` | Consultation et modification des données métier |
| `readonly` | Consultation uniquement |

Les mots de passe sont hashés avec `scrypt` et un sel aléatoire. Les sessions durent 7 jours. Le cookie de session est HTTP-only et SameSite=Lax ; les mutations exigent aussi le jeton CSRF fourni après connexion. Cinq tentatives de connexion ou d’initialisation sont autorisées par tranche de 15 minutes et par adresse IP.

`AUTH_REQUIRED=false` est réservé aux démonstrations locales et aux smoke tests. Ne pas l’utiliser pour une instance accessible à des utilisateurs non maîtrisés. Derrière un reverse proxy HTTPS, vérifier que le cookie est bien marqué `Secure` ; `COOKIE_SECURE=true` permet de l’imposer. Ne mettre `TRUST_PROXY=true` que si l’application est derrière un proxy de confiance qui nettoie les en-têtes `X-Forwarded-For` et `X-Forwarded-Proto`, afin que le rate limiting utilise la bonne adresse client.

## MFA propriétaire

Le MFA TOTP est **facultatif et désactivé par défaut**. Le propriétaire l’active dans **Paramètres → Sécurité → Authentification à deux facteurs**, avec PostgreSQL et l’authentification activées. Les membres ne peuvent pas gérer cette configuration.

Avant l’activation, générer une clé dédiée et la placer dans `.env`, sans la commiter ni la partager :

```bash
openssl rand -base64 32
```

```dotenv
MFA_CREDENTIALS_KEY=remplacer-par-la-cle-generee
```

Cette clé base64 de 32 octets doit être distincte de `BACKUP_ENCRYPTION_KEY` et `SMTP_CREDENTIALS_KEY`. Elle est transmise au service `app` par Compose mais reste facultative tant que le MFA n’est pas utilisé.

L’interface affiche une clé manuelle et un lien `otpauth://` à ouvrir dans l’application d’authentification ; aucun QR code n’est envoyé à un service externe. Les réponses contenant ces secrets sont marquées `Cache-Control: no-store`. L’activation n’est effective qu’après saisie d’un code à 6 chiffres. Huit codes de récupération sont alors affichés **une seule fois** : les conserver dans un gestionnaire de mots de passe.

À la connexion, le mot de passe est vérifié avant la création d’un défi MFA de 5 minutes, limité à 5 essais. Le TOTP utilise SHA-1, 30 secondes et 6 chiffres, avec une tolérance d’une période. Un code de récupération fonctionne une seule fois, y compris si la clé de chiffrement TOTP est indisponible. La désactivation d’un MFA actif exige un code valide et le jeton CSRF ; il faut la désactiver avant de le reconfigurer. L’activation et la désactivation révoquent les autres sessions en conservant la session courante. Un code TOTP restant valide dans sa fenêtre temporelle, utiliser HTTPS et synchroniser l’horloge du serveur.

Stockage et restauration :

- `user_mfa` contient le secret chiffré avec AES-256-GCM et un contexte propre à l’utilisateur ;
- `user_mfa_recovery` contient uniquement des hash scrypt des codes normalisés et leur état d’utilisation ;
- `user_mfa_challenges` contient seulement le hash du jeton de défi, ses essais et son expiration ;
- ces trois tables sont **exclues des sauvegardes** et conservées lors d’une restauration, comme les comptes et sessions.

En cas de perte du téléphone et de tous les codes, un administrateur de la base doit suivre une procédure de secours contrôlée pour supprimer la ligne `user_mfa` de l’utilisateur, puis lui faire réinitialiser le MFA. Ne pas désactiver le MFA silencieusement dans le code.

## Journal d’audit

Le propriétaire ouvre **Paramètres → Journal d’audit** pour consulter les événements avec filtres par action et par période (7, 30, 90 jours ou historique complet), puis pagination par 50 lignes. L’API `GET /api/audit-logs` exige le rôle `owner` et accepte `action`, `entity`, `period`, `limit` (1 à 100) et `offset`. Les membres et comptes readonly reçoivent HTTP 403.

Sont notamment tracés : initialisation du propriétaire, connexions réussies et échecs, déconnexions, activation/désactivation et connexions MFA, utilisation des codes de récupération, création/modification des comptes, configuration et tests SMTP, exports, déclarations PDP manuelles, sauvegardes manuelles, restaurations et modifications métier déjà historisées. L’acteur est enregistré par identifiant utilisateur puis résolu vers son nom et son e-mail ; les anciens acteurs génériques restent libellés `API`, `Propriétaire` ou `Système`.

Les mots de passe, jetons, cookies, clés et URL de connexion sont masqués à l’écriture et à la lecture. Les échecs de connexion ne journalisent ni e-mail saisi, ni mot de passe, ni adresse IP. Les détails sont limités en taille et en profondeur. Le journal reste une piste applicative, pas une chaîne de preuve cryptographique : un administrateur de la base peut toujours la modifier.

**La restauration ne supprime plus le journal local et n’importe pas les journaux contenus dans le fichier.** Elle ajoute seulement un événement `restore` avec l’acteur propriétaire ; le compteur `audit_logs` de la réponse vaut donc `0`. Les journaux restent présents dans les exports pour archivage externe. Aucune purge automatique n’est encore planifiée : définir une durée de conservation, souvent 6 à 12 mois selon le contexte RGPD, avant la production.

## Export PostgreSQL manuel

Dans **Paramètres → Sauvegardes**, le propriétaire peut télécharger un JSON contenant les tables métier : entreprise, préférences de notification et paramètres comptables, contacts, consentements, demandes RGPD, événements, documents et référence `origin_document_id`, lignes avec `vat_category` et `vat_exemption_reason`, paiements, historique des relances, déclarations PDP, catalogue, exports et journaux d’audit.

L’export utilise une transaction `REPEATABLE READ READ ONLY`. Les utilisateurs, hash de mots de passe et sessions ne sont jamais inclus. Le téléchargement manuel est en clair : le chiffrer avant de le conserver ou de le transmettre, dans un emplacement séparé de la base.

## Sauvegardes automatisées chiffrées

Le service Compose `backup` utilise la même image que l’application, sans port exposé. Il lance une sauvegarde au démarrage puis selon `BACKUP_INTERVAL_HOURS`, par défaut toutes les 24 heures. Après un échec, il réessaie après cinq minutes au plus tard. Les fichiers sont écrits dans le volume nommé `factufacile-backups` :

- chiffrement AES-256-GCM avec un IV aléatoire et une clé de 32 octets ;
- écriture atomique avec permissions `600` ;
- relecture, déchiffrement et comparaison avec la source avant validation ;
- empreinte SHA-256, taille et horodatage dans `status.json` ;
- rétention par défaut de 30 jours, en conservant toujours le fichier le plus récent ;
- healthcheck en échec si le dernier essai a échoué ou si le dernier succès est trop ancien.

Dans `.env`, renseigner une clé aléatoire encodée en base64. Sous Linux ou Termux, `openssl rand -base64 32` peut la générer. La même clé doit rester disponible pour les services `app` et `backup` :

```bash
BACKUP_ENCRYPTION_KEY=coller-ici-la-cle-generee
BACKUP_INTERVAL_HOURS=24
BACKUP_RETENTION_DAYS=30
```

Ne jamais committer ni journaliser cette clé. Sans elle, les fichiers `.enc` ne peuvent pas être restaurés. Il n’existe pas encore de rotation automatique des clés.

Démarrer puis contrôler les deux services :

```bash
docker compose up -d
docker compose ps
docker compose logs backup
docker compose exec backup cat /backups/status.json
```

Le statut contient `lastAttempt`, `lastSuccess`, `lastError`, le dernier fichier, son empreinte et sa taille. Les erreurs sont assainies pour ne pas écrire `DATABASE_URL` ou la clé de chiffrement.

Pour forcer une exécution immédiate sans attendre la planification :

```bash
docker compose stop backup
docker compose run --rm --no-deps backup node --import tsx server/backup-job.ts --once
docker compose start backup
```

`docker compose down` conserve le volume nommé. **`docker compose down -v` le supprime avec les sauvegardes.** Un volume local ne protège ni contre le vol, ni contre la panne ou la destruction de la machine : organiser une copie chiffrée externe et des exercices périodiques de restauration.

## Restauration

La restauration remplace les données métier dans une seule transaction. Elle est annulée automatiquement si une insertion échoue. Les comptes, sessions et journaux d’audit locaux sont conservés ; seul un nouvel événement de restauration est ajouté au journal.

Avant toute restauration :

1. Faire un export de la base actuelle.
2. Tester le fichier sur une base PostgreSQL jetable avec le même schéma.
3. Vérifier les comptes, documents, paiements et références.
4. Seulement ensuite, restaurer sur la base cible avec un compte propriétaire.

Dans **Paramètres → Sauvegardes**, choisir un fichier JSON manuel ou un fichier `.enc` produit par le service automatisé. Pour un `.enc`, l’application utilise `BACKUP_ENCRYPTION_KEY` pour le déchiffrer en mémoire : aucun JSON en clair temporaire n’est créé. La session propriétaire et le jeton CSRF restent obligatoires.

Le fichier doit provenir de FactuFacile et contenir exactement l’entreprise courante. Les colonnes inconnues, entreprises différentes et références clients/factures absentes sont refusées avant toute suppression. Lorsqu’une référence `origin_document_id` est présente, sa cible, l’absence d’auto-référence, le type émis, le client et les dates sont validés. La taille du fichier est limitée à 25 Mo. Les anciennes sauvegardes sans les colonnes de comptes, journaux ou préférences de notification sont acceptées avec les valeurs par défaut documentées dans les guides [Exports comptables](exports-comptables.md) et [Relances](relances.md). Celles sans `origin_document_id`, `vat_category` ou `vat_exemption_reason` restaurent respectivement `NULL`, `NULL` et une chaîne vide ; un ancien avoir sans origine reste restaurable, mais devra être complété avant toute nouvelle modification ou export soumis à ces contrôles. Celles sans les tables `document_reminders`, `pdp_events` ou `smtp_settings` sont restaurées avec un historique de relances ou PDP vide, ou sans configuration SMTP interface. La configuration SMTP non secrète est incluse, mais `smtp_secrets` et son mot de passe chiffré sont exclus. Après toute restauration, la configuration SMTP interface est désactivée jusqu’à un nouveau test et une réactivation explicite par le propriétaire.

## Migration

Appliquer le schéma idempotent avant d’utiliser ces fonctions :

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/schema.sql
```

Cette commande ajoute notamment `users`, `sessions`, `user_mfa`, `user_mfa_recovery`, `user_mfa_challenges`, les tables métier nécessaires aux sauvegardes, les tables `document_reminders` et `pdp_events`, les colonnes comptables et de notification existantes, ainsi que `documents.origin_document_id`, `document_lines.vat_category`, `document_lines.vat_exemption_reason`, leur contrainte de catégorie et l’index `documents_origin_idx`. La colonne d’origine reste nullable pour préserver l’ordre de restauration ; sa cohérence est contrôlée par l’application et la validation des sauvegardes.

## Vérifications PostgreSQL réelles

La CI démarre PostgreSQL 16 jetable et vérifie la migration d’une ancienne base, la double application du schéma, les colonnes et la contrainte de TVA, la restauration complète des références d’avoir et motifs, le rollback SQL, les valeurs par défaut des anciennes sauvegardes, le fichier automatisé chiffré et sa restauration HTTP avec cookie propriétaire et CSRF. Elle contrôle également l’écriture du conteneur non root dans le volume Docker, la déduplication des relances, le refus HTTP 403 des membres et la consultation propriétaire du journal d’audit. Les scénarios vérifient le masquage des secrets, les filtres, les acteurs et la conservation du journal pendant une restauration. Ils couvrent aussi les vecteurs TOTP RFC 6238, l’activation MFA, le défi de connexion, les codes de récupération à usage unique, la désactivation et l’exclusion des secrets MFA des sauvegardes. Les déclarations PDP manuelles sont vérifiées avec leur audit et leur restauration ; la route HTTP exige le rôle owner et le CSRF, et refuse les membres sans contacter une PDP. Voir le [guide CII / PDP](facturation-electronique.md).

Pour exécuter les tests d’intégration localement :

```bash
TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/factufacile_test npm run test:postgres
```

**Attention : ces tests réinitialisent le schéma `public` de la base ciblée.** Le garde-fou impose un hôte local et un nom terminant par `_test`. Utiliser uniquement une base jetable dédiée.
