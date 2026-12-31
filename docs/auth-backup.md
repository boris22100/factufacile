# Comptes et sauvegardes

## Authentification

En production, `AUTH_REQUIRED` vaut `true` par défaut. Au premier lancement, ouvrir FactuFacile et créer le compte propriétaire. Ce compte pourra inviter des membres et gérer les sauvegardes.

| Rôle | Permissions |
| --- | --- |
| `owner` | Données métier, paramètres, comptes utilisateurs et sauvegardes |
| `member` | Consultation et modification des données métier |
| `readonly` | Consultation uniquement |

Les mots de passe sont hashés avec `scrypt` et un sel aléatoire. Les sessions durent 7 jours. Le cookie de session est HTTP-only et SameSite=Lax ; les mutations exigent aussi le jeton CSRF fourni après connexion. Cinq tentatives de connexion ou d’initialisation sont autorisées par tranche de 15 minutes et par adresse IP.

`AUTH_REQUIRED=false` est réservé aux démonstrations locales et aux smoke tests. Ne pas l’utiliser pour une instance accessible à des utilisateurs non maîtrisés. Derrière un reverse proxy HTTPS, vérifier que le cookie est bien marqué `Secure` ; `COOKIE_SECURE=true` permet de l’imposer. Ne mettre `TRUST_PROXY=true` que si l’application est derrière un proxy de confiance qui nettoie les en-têtes `X-Forwarded-For` et `X-Forwarded-Proto`, afin que le rate limiting utilise la bonne adresse client.

## Export PostgreSQL

Dans **Paramètres → Sauvegardes**, le propriétaire peut télécharger un JSON contenant les tables métier : entreprise et paramètres comptables, contacts, consentements, demandes RGPD, événements, documents, lignes, paiements, catalogue, exports et journaux d’audit.

L’export utilise une transaction `REPEATABLE READ READ ONLY`. Les utilisateurs, hash de mots de passe et sessions ne sont jamais inclus. Conserver le fichier chiffré dans un emplacement séparé de la base.

## Restauration

La restauration remplace les données métier dans une seule transaction. Elle est annulée automatiquement si une insertion échoue. Les comptes et sessions actuels sont conservés.

Avant toute restauration :

1. Faire un export de la base actuelle.
2. Tester le fichier sur une base PostgreSQL jetable avec le même schéma.
3. Vérifier les comptes, documents, paiements et références.
4. Seulement ensuite, restaurer sur la base cible avec un compte propriétaire.

Le fichier doit provenir de FactuFacile et contenir exactement l’entreprise courante. Les colonnes inconnues, entreprises différentes et références clients/factures absentes sont refusées avant toute suppression. La taille du fichier est limitée à 25 Mo. Les anciennes sauvegardes sans les six colonnes de comptes et journaux sont acceptées avec les valeurs par défaut documentées dans le [guide des exports comptables](exports-comptables.md).

## Migration

Appliquer le schéma idempotent avant d’utiliser ces fonctions :

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/schema.sql
```

Cette commande ajoute notamment `users`, `sessions`, les tables métier nécessaires aux sauvegardes et les colonnes `customer_account`, `sales_account`, `vat_account`, `bank_account`, `sales_journal` et `bank_journal`. Les exports manuels ne remplacent pas une politique de sauvegardes automatiques, de rétention et de tests périodiques de restauration.
