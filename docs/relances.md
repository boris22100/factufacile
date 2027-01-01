# Relances automatiques par e-mail

## Fonctionnement

Le service serveur recherche les factures qui cumulent toutes les conditions suivantes :

- facture émise, hors brouillon et non marquée `Payée` ;
- date d’échéance antérieure à la date UTC courante ;
- solde restant strictement positif après déduction des paiements partiels ;
- adresse e-mail valide sur la fiche client ;
- options `Notifications par e-mail` et `Relances automatiques` activées ;
- planificateur `REMINDER_SCHEDULER=true` et configuration SMTP valide.

Le contenu reprend le même modèle que la relance manuelle : numéro, solde, échéance et coordonnées de l’entreprise. Le bouton **Préparer une relance** dans la messagerie reste disponible comme solution de secours.

**Une seule relance automatique est envoyée par facture.** Il n’existe pas de relance périodique automatique. Un verrou PostgreSQL empêche deux planificateurs de traiter le même lot simultanément.

## Préférences et permissions

Les deux options sont désactivées par défaut et persistées dans `companies` :

- `email_notifications` ;
- `automatic_reminders`.

Seul le rôle `owner` peut les modifier. Une tentative d’un membre reçoit HTTP 403 et l’interface affiche **Propriétaire requis**. Les préférences et l’historique `document_reminders` sont inclus dans les sauvegardes JSON et chiffrées. Les anciennes sauvegardes sans ces colonnes ou sans la table sont acceptées avec les valeurs désactivées et un historique vide.

Les identifiants SMTP ne sont jamais stockés dans PostgreSQL, dans les sauvegardes ou dans le code source.

## Configuration SMTP

| Variable | Défaut | Rôle |
| --- | --- | --- |
| `REMINDER_SCHEDULER` | `false` | Active le planificateur uniquement à `true` |
| `REMINDER_INTERVAL_MINUTES` | `60` | Intervalle entre deux lots, de 5 à 10080 minutes |
| `REMINDER_RETRY_MINUTES` | `60` | Délai avant nouvelle tentative après échec, de 5 à 10080 minutes |
| `SMTP_HOST` | vide | Serveur SMTP, requis pour activer le planificateur |
| `SMTP_PORT` | `587` | Port du serveur ; souvent 465 en TLS implicite |
| `SMTP_SECURE` | `false` | `true` pour une connexion TLS implicite, généralement sur 465 |
| `SMTP_STARTTLS` | `true` | Négociation STARTTLS après EHLO ; obligatoire hors boucle locale |
| `SMTP_USER` | vide | Utilisateur AUTH PLAIN ou LOGIN, si requis |
| `SMTP_PASSWORD` | vide | Mot de passe ou secret du fournisseur, à conserver dans `.env` |
| `SMTP_FROM` | vide | Adresse d’expédition valide, requise |
| `SMTP_FROM_NAME` | `FactuFacile` | Nom affiché dans l’en-tête From |
| `SMTP_HELO_NAME` | `factufacile.local` | Nom présenté au serveur dans EHLO |
| `SMTP_TIMEOUT_MS` | `15000` | Délai réseau de 1000 à 60000 ms |

Exemple de préparation, **sans activer les envois** :

```bash
REMINDER_SCHEDULER=false
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_STARTTLS=true
SMTP_USER=utilisateur-fournisseur
SMTP_PASSWORD=secret-a-remplir-sur-le-serveur
SMTP_FROM=factures@example.com
SMTP_FROM_NAME=Atelier Nova
```

Ne pas committer `.env`, ne pas journaliser `SMTP_PASSWORD` et ne pas réutiliser un mot de passe principal. Le client refuse une connexion distante sans TLS et valide le certificat TLS par défaut. `SMTP_STARTTLS=false` est accepté uniquement sur `127.0.0.1`, `localhost` ou `::1` pour les tests.

## Activation progressive

1. Appliquer la migration sur la base :

   ```bash
   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/schema.sql
   ```

2. Configurer le fournisseur SMTP dans `.env` en laissant `REMINDER_SCHEDULER=false`, puis redéployer. Valider la connectivité et l’authentification avec les outils du fournisseur avant tout envoi client.
3. Avec le compte propriétaire, activer **Notifications par e-mail** et **Relances automatiques** dans **Paramètres → Préférences**, puis enregistrer.
4. Après validation explicite des destinataires et du contenu, passer `REMINDER_SCHEDULER=true` et redémarrer l’application.
5. Contrôler le statut avec une session propriétaire :

   ```bash
   curl --cookie /chemin/vers/cookies-proprietaire.txt http://127.0.0.1:3001/api/reminders/status
   ```

Le statut expose `enabled`, `running`, `lastRun`, `lastSuccess`, `lastError` et le dernier résultat. Une configuration SMTP invalide désactive le planificateur sans empêcher l’application de facturation de démarrer.

## Historique et nouvelles tentatives

La table `document_reminders` contient une ligne par facture :

| Statut | Signification | Comportement |
| --- | --- | --- |
| `sending` | Envoi commencé mais non confirmé en base | Ne jamais renvoyer automatiquement ; vérifier chez le fournisseur |
| `sent` | Message accepté et historisé | Ne plus renvoyer pour cette facture |
| `failed` | Échec SMTP ou réseau | Nouvelle tentative après `REMINDER_RETRY_MINUTES` |
| `skipped` | Adresse absente/invalide ou attente du délai | Réexaminer après le délai ou après correction de la fiche |

`message_id`, `recipient`, `error`, `attempted_at` et `sent_at` permettent le contrôle. Les erreurs sont limitées à 500 caractères et les secrets connus sont masqués.

Exemple de consultation par le propriétaire sur le serveur :

```bash
psql "$DATABASE_URL" -c "SELECT document_id, recipient, status, error, message_id, attempted_at, sent_at FROM document_reminders ORDER BY attempted_at DESC LIMIT 20;"
```

En cas d’état `sending` après un crash, rechercher le `message_id` et les logs du fournisseur avant toute action manuelle. Renvoyer sans cette vérification peut créer un doublon client.

## Sécurité et limites

- Les tests SMTP utilisent un faux serveur sur `127.0.0.1` ; les tests PostgreSQL utilisent un `mailer` factice. **La CI n’envoie aucun e-mail réel.**
- Les en-têtes sont encodés et les adresses validées pour empêcher l’injection d’en-têtes. Le corps échappe les points en fin de protocole DATA.
- Les relances sont transactionnelles et ne constituent pas une campagne marketing. Faire valider la base légale, les mentions et la gestion des oppositions avant usage réel.
- La CI ne valide pas la connexion à un fournisseur réel, STARTTLS avec son certificat ou sa politique anti-spam. Ces contrôles restent à effectuer avant activation.
- Les rebonds, plaintes, désabonnements et listes de suppression ne sont pas encore automatisés. Surveiller le fournisseur et les états `failed`.
- Pour le paramédical, ne saisir aucune donnée de santé dans les documents ou les messages.
