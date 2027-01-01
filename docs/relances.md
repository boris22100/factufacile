# Relances automatiques par e-mail

## Fonctionnement

Le service serveur recherche les factures qui cumulent toutes les conditions suivantes :

- facture émise, hors brouillon et non marquée `Payée` ;
- date d’échéance antérieure à la date UTC courante ;
- solde restant strictement positif après déduction des paiements partiels ;
- adresse e-mail valide sur la fiche client ;
- options `Notifications par e-mail` et `Relances automatiques` activées ;
- planificateur `REMINDER_SCHEDULER=true`, configuration SMTP active et identifiants valides.

Le contenu reprend le même modèle que la relance manuelle : numéro, solde, échéance et coordonnées de l’entreprise. Le bouton **Préparer une relance** dans la messagerie reste disponible comme solution de secours.

**Une seule relance automatique est envoyée par facture.** Il n’existe pas de relance périodique automatique. Un verrou PostgreSQL empêche deux planificateurs de traiter le même lot simultanément.

## Configuration dans l’interface

Le propriétaire ouvre **Paramètres → Préférences → Serveur SMTP**. Les membres et comptes en lecture seule ne voient pas ce panneau ; les API exigent également le rôle `owner` et un jeton CSRF pour toute modification ou tout envoi.

| Préréglage | Serveur et port | Chiffrement | Identifiants |
| --- | --- | --- | --- |
| Gmail | `smtp.gmail.com:587` | STARTTLS | Adresse Gmail et **mot de passe d’application Google**, pas le mot de passe principal |
| Brevo | `smtp-relay.brevo.com:587` | STARTTLS | Identifiant et clé SMTP Brevo, avec expéditeur vérifié |
| Libre / auto-hébergé | Champs libres | STARTTLS, TLS implicite ou sans TLS sur boucle locale | Selon la configuration du serveur |

Les champs libre couvrent le serveur, le port, le mode TLS, le nom d’utilisateur, le mot de passe, l’adresse et le nom d’expédition. Un serveur distant sans STARTTLS ou TLS implicite est refusé. Le certificat TLS est validé par le client Node.js.

Le bouton **Enregistrer et envoyer un test** enregistre d’abord la configuration, puis demande une confirmation nominative avant d’envoyer un message sans donnée client ni facture. Le destinataire est modifiable et vaut par défaut l’e-mail de l’entreprise. Le test fonctionne même lorsque les envois automatiques sont encore désactivés.

## Stockage et chiffrement du secret

- `smtp_settings` contient uniquement la configuration non secrète : fournisseur, serveur, port, TLS, identifiant, expéditeur et activation. Elle est incluse dans les sauvegardes métier chiffrées.
- `smtp_secrets` contient séparément le mot de passe chiffré avec **AES-256-GCM**, un IV aléatoire de 12 octets et un tag d’authentification de 16 octets. Cette table est **exclue de toutes les sauvegardes JSON et `.enc`**.
- `SMTP_CREDENTIALS_KEY` doit contenir une clé base64 de 32 octets, distincte de `BACKUP_ENCRYPTION_KEY`. Elle reste uniquement dans le `.env` du serveur.
- Les API renvoient seulement `hasPassword`, jamais le mot de passe ou le texte chiffré. Laisser le champ vide conserve le secret uniquement si le fournisseur et l’identifiant sont inchangés.
- Les erreurs du planificateur et du test masquent les secrets connus. Les actions de configuration sont auditées sans payload secrète.

Après une restauration, `smtp_settings.enabled` est toujours remis à `false`. Le secret local est conservé lorsqu’il existe, mais le propriétaire doit vérifier la configuration, faire un test puis la réactiver. Sur un serveur neuf, il devra saisir à nouveau le mot de passe. Les anciennes sauvegardes sans `smtp_settings` restent acceptées.

## Activation progressive

1. Appliquer la migration sur la base :

   ```bash
   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/schema.sql
   ```

2. Sur le serveur, générer une clé dédiée et la placer dans `.env`, sans la commiter ni la coller dans l’interface :

   ```bash
   openssl rand -base64 32
   ```

   ```dotenv
   SMTP_CREDENTIALS_KEY=remplacer-par-la-cle-generee
   REMINDER_SCHEDULER=false
   ```

3. Redéployer en laissant les envois automatiques désactivés. Dans **Paramètres → Préférences**, choisir Gmail, Brevo ou Libre, saisir les identifiants chez le fournisseur puis enregistrer.
4. Utiliser **Enregistrer et envoyer un test** vers sa propre adresse et confirmer explicitement. Ne passer à l’étape suivante qu’après réception et vérification du message.
5. Activer **Notifications par e-mail**, **Relances automatiques** et **Configuration active pour le planificateur**.
6. Passer `REMINDER_SCHEDULER=true`, redémarrer l’application, puis contrôler le statut avec une session propriétaire :

   ```bash
   curl --cookie /chemin/vers/cookies-proprietaire.txt http://127.0.0.1:3001/api/reminders/status
   ```

Le planificateur recharge la configuration PostgreSQL à chaque lot : une correction ou une désactivation dans l’interface prend effet au passage suivant, sans redémarrage. `enabled` dans le statut indique si le dernier chargement SMTP est utilisable ; `lastError` conserve le dernier échec sans empêcher une correction ultérieure.

## Repli par variables d’environnement

Les variables SMTP historiques restent utilisables **uniquement lorsqu’aucune ligne `smtp_settings` n’existe**. Créer ou restaurer une configuration dans l’interface remplace ce repli ; la supprimer le réactive si les variables sont présentes.

| Variable | Défaut | Rôle |
| --- | --- | --- |
| `REMINDER_SCHEDULER` | `false` | Interrupteur global, actif uniquement à `true` |
| `REMINDER_INTERVAL_MINUTES` | `60` | Intervalle entre deux lots, de 5 à 10080 minutes |
| `REMINDER_RETRY_MINUTES` | `60` | Délai avant nouvelle tentative après échec, de 5 à 10080 minutes |
| `SMTP_CREDENTIALS_KEY` | vide | Clé AES-256 pour le secret saisi dans l’interface |
| `SMTP_HOST` | vide | Serveur SMTP du repli `.env` |
| `SMTP_PORT` | `587` | Port du serveur ; souvent 465 en TLS implicite |
| `SMTP_SECURE` | `false` | `true` pour TLS implicite |
| `SMTP_STARTTLS` | `true` | STARTTLS après EHLO ; obligatoire hors boucle locale |
| `SMTP_USER` | vide | Utilisateur AUTH PLAIN ou LOGIN du repli |
| `SMTP_PASSWORD` | vide | Secret du repli `.env`, jamais utilisé pour chiffrer le secret de l’interface |
| `SMTP_FROM` | vide | Adresse d’expédition du repli |
| `SMTP_FROM_NAME` | `FactuFacile` | Nom affiché dans From |
| `SMTP_HELO_NAME` | `factufacile.local` | Nom présenté dans EHLO |
| `SMTP_TIMEOUT_MS` | `15000` | Délai réseau de 1000 à 60000 ms |

Ne pas committer `.env`, ne pas journaliser les secrets et ne pas réutiliser un mot de passe principal. `SMTP_STARTTLS=false` est accepté uniquement sur `127.0.0.1`, `localhost` ou `::1` pour les tests.

## Historique et nouvelles tentatives

La table `document_reminders` contient une ligne par facture :

| Statut | Signification | Comportement |
| --- | --- | --- |
| `sending` | Envoi commencé mais non confirmé en base | Ne jamais renvoyer automatiquement ; vérifier chez le fournisseur |
| `sent` | Message accepté et historisé | Ne plus renvoyer pour cette facture |
| `failed` | Échec SMTP ou réseau | Nouvelle tentative après `REMINDER_RETRY_MINUTES` |
| `skipped` | Adresse absente/invalide ou attente du délai | Réexaminer après le délai ou après correction de la fiche |

`message_id`, `recipient`, `error`, `attempted_at` et `sent_at` permettent le contrôle. Les erreurs sont limitées à 500 caractères et les secrets connus sont masqués.

```bash
psql "$DATABASE_URL" -c "SELECT document_id, recipient, status, error, message_id, attempted_at, sent_at FROM document_reminders ORDER BY attempted_at DESC LIMIT 20;"
```

En cas d’état `sending` après un crash, rechercher le `message_id` et les logs du fournisseur avant toute action manuelle. Renvoyer sans cette vérification peut créer un doublon client.

## Sécurité et limites

- Les tests SMTP utilisent un faux serveur sur `127.0.0.1` ; les tests PostgreSQL utilisent un `mailer` factice. **La CI n’envoie aucun e-mail réel.**
- Servir l’interface en HTTPS : le mot de passe transite du navigateur vers l’API au moment de son enregistrement, puis n’est plus renvoyé au client.
- Les en-têtes sont encodés et les adresses validées pour empêcher l’injection d’en-têtes. Le corps échappe les points en fin de protocole DATA.
- Les relances sont transactionnelles et ne constituent pas une campagne marketing. Faire valider la base légale, les mentions et la gestion des oppositions avant usage réel.
- La CI ne valide pas la connexion à un fournisseur réel, STARTTLS avec son certificat ou sa politique anti-spam. Le test propriétaire reste indispensable avant activation.
- Les rebonds, plaintes, désabonnements et listes de suppression ne sont pas encore automatisés. Surveiller le fournisseur et les états `failed`.
- Pour le paramédical, ne saisir aucune donnée de santé dans les documents ou les messages.
