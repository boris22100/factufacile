# Socle local CII / PDP

## Statut honnête de cette version

FactuFacile fournit maintenant un **socle de préparation local** dans **Conformité → Facturation électronique** :

- des contrôles ciblés inspirés du socle EN 16931 ;
- un XML **CII D16B de travail** utilisant `urn:cen.eu:en16931:2017` ;
- un rapport JSON des contrôles, des totaux, des avertissements et des validations externes restant à faire ;
- un historique de statuts PDP **déclarés manuellement** par le propriétaire.

Cette version ne certifie **ni la conformité EN 16931, ni la conformité Factur-X, ni l’acceptation par une PDP**. Le bouton « CII générable » signifie seulement qu’aucun des contrôles bloquants locaux ne détecte d’erreur.

## Ce qui n’est pas encore produit

- Dans le navigateur, le XML n’est pas validé par un XSD D16B ou un Schematron EN 16931 au moment du téléchargement. La CI valide en revanche huit fixtures avec les deux contrôles officiels, comme décrit ci-dessous.
- Le PDF FactuFacile actuel reste un PDF 1.4 : il n’a pas de sortie PDF/A-3, de métadonnées XMP Factur-X, de fontes incorporées selon le profil requis ni de pièce jointe CII. **Il ne doit pas être renommé ou présenté comme un Factur-X.**
- L’export UBL existant est un autre fichier de travail. UBL seul n’est pas un PDF Factur-X.
- Aucune connexion à un annuaire ou à une PDP, aucune signature, aucune transmission et aucun accusé automatique ne sont implémentés.
- L’archivage à valeur probante et les règles juridiques propres à chaque cas restent à faire valider.

## Validation officielle en CI

Le job **CII XSD & Schematron** génère huit fixtures avec le vrai générateur, puis les valide avec les **XSD UN/CEFACT D16B** et le **Schematron EN 16931 CII**. Les cas couvrent la facture standard, les TVA mixtes, `E`, `AE`, plusieurs motifs, un avoir référencé, un paiement partiel et l’absence d’e-mail.

Les artefacts officiels sont figés au commit `b5c0b205b7894d4ee93c9570d0f45910e9620de2`, avec leurs empreintes SHA-256 vérifiées avant le run. VEFA Validator est épinglé par digest et son conteneur fonctionne sans réseau. Le script `bash validation/cii/validate.sh` rejoue les mêmes contrôles localement avec Docker. Les versions, licences, cas et limites sont détaillés dans le [guide de validation CII](../validation/cii/README.md).

Ces résultats prouvent que les fixtures passent les deux contrôles à un instant donné. Ils ne certifient ni tous les documents possibles, ni un profil CIUS/PDP, ni un Factur-X. Chaque document réel reste à valider avec les règles de la PDP choisie.

## Préparer une facture ou un avoir

1. Compléter la raison sociale, l’adresse et le SIREN ou SIRET du vendeur dans **Paramètres**. Le numéro de TVA du vendeur est requis pour les taux positifs et pour les catégories `E`/`AE` ; sa forme française est contrôlée, pas sa clé.
2. Relier le document à une fiche client avec nom, adresse, pays et SIREN ou SIRET. Le routage B2B préparé exige cet identifiant client.
3. Pour chaque ligne à taux positif, utiliser la catégorie `S`. Pour chaque ligne à **0 %**, choisir explicitement `E` (exonération) ou `AE` (autoliquidation), puis saisir son motif juridique en 255 caractères maximum. Le taux seul ne détermine jamais le régime.
4. Pour un avoir, sélectionner une facture de type `invoice` déjà émise, avec un numéro, pour le même client. Sa date doit être valide et ne pas être postérieure à celle de l’avoir ; l’auto-référence est refusée. L’API protège ensuite le numéro, le client, la date d’émission, le type et l’état émis de cette facture tout en permettant son passage à `Payée`.
5. Émettre la facture ou l’avoir : les devis et brouillons sont bloqués pour le CII.
6. Ouvrir **Conformité → Facturation électronique → Préparation CII locale** et sélectionner la pièce.
7. Corriger toutes les erreurs. Télécharger ensuite le XML CII et le rapport JSON, puis les faire valider par la PDP et le conseil compétent avant tout usage réel.

### Contrôles bloquants locaux

- type 380 pour une facture et 381 pour un avoir, hors brouillon ;
- numéro, dates ISO valides et échéance postérieure ou égale à l’émission ;
- identité, adresse et identifiant légal des deux parties ;
- numéro de TVA du vendeur requis selon le régime et forme française contrôlée lorsque renseigné ;
- lignes non vides, quantités positives, prix unitaires et taux pris en charge ;
- catégorie `S` aux taux positifs ; catégorie `E` ou `AE` et motif non vide aux taux à 0 % ;
- référence résolue et cohérente de la facture d’origine pour chaque avoir ;
- réconciliation des arrondis de lignes, des bases groupées par catégorie et taux, des totaux HT/TVA/TTC et des paiements ;
- solde à payer cohérent avec les paiements partiels.

Les anciennes lignes à TVA positive sans catégorie stockée sont traitées comme `S`. Une ancienne ligne à **0 % sans catégorie ou sans motif reste bloquée** pour l’API et les exports CII/UBL jusqu’à complétion. L’application n’invente aucune mention, notamment « TVA non applicable, article 293 B du CGI » : seuls les motifs saisis sont repris.

### Contenu produit

- **CII** : `CategoryCode` et `ExemptionReason` aux lignes et dans les groupes d’en-tête, bases et montants par catégorie/taux, motifs distincts joints par ` ; `, puis `InvoiceReferencedDocument` dans `ApplicableHeaderTradeSettlement` pour un avoir.
- **UBL** : `TaxExemptionReason`, `TaxSubtotal` et `BillingReference/InvoiceDocumentReference`. L’avoir utilise toujours une structure `Invoice` avec le type `381` ; ce n’est pas une conversion complète en UBL `CreditNote`.
- **PDF et détail** : motifs saisis et référence de la facture d’origine, sans ajout automatique de l’article 293 B. Le PDF reste un document de travail, pas un Factur-X.
- **Persistance** : `documents.origin_document_id`, `document_lines.vat_category` et `document_lines.vat_exemption_reason`, avec les mêmes champs dans les sauvegardes.

### Avertissements à traiter avec la PDP

Les contrôles signalent notamment les contacts incomplets, l’absence de mapping du moyen de paiement, les coordonnées IBAN/BIC non modélisées — aucun bloc de paiement incomplet n’est émis —, la référence acheteur, la période de prestation et l’unité `C62` utilisée par défaut. Les catégories autres que `S`, `E` et `AE` ne sont pas modélisées. Ces avertissements et limites ne constituent pas une validation métier.

## Déclarer le cycle de vie PDP

Une étape n’est enregistrée qu’après une action **réellement constatée hors de FactuFacile**. L’enregistrement dans FactuFacile ne déclenche aucun réseau et ne confirme pas que l’événement a eu lieu.

| Statut | Signification déclarée | Champ supplémentaire requis |
| --- | --- | --- |
| `prepared` | Préparation locale déclarée | aucun |
| `transmitted` | Transmission PDP déclarée | référence PDP |
| `acknowledged` | Accusé PDP déclaré | référence PDP |
| `rejected` | Rejet PDP déclaré | motif |
| `received` | Réception client déclarée | aucun |
| `refused` | Refus client déclaré | motif |
| `cancelled` | Annulation déclarée | motif |

La date `occurredAt` correspond à l’événement constaté ; `recordedAt` est ajoutée au moment de sa saisie. La date ne peut pas être dans le futur de plus de cinq minutes ni précéder la date d’émission. Les références sont limitées à 160 caractères et les notes à 1 000. Ne saisir aucun mot de passe, jeton ou secret dans ces champs.

L’historique est **append-only dans l’application** : aucune route ne modifie ou ne supprime un événement. Pour corriger une déclaration, ajouter un nouvel événement daté plutôt que réécrire l’ancien. Le dernier événement trié par `occurredAt`, puis `recordedAt`, est présenté comme dernière déclaration. Ce tri et ces saisies humaines ne remplacent pas la machine à états officielle de la PDP.

## Persistance et permissions

- **Mode démo** : les déclarations sont validées avec les mêmes règles puis conservées dans le `localStorage` du navigateur. Elles ne sont ni centrales ni probantes.
- **PostgreSQL** : les événements sont stockés dans `pdp_events` et inclus dans le bootstrap authentifié et les sauvegardes métier. Les catégories, motifs et références d’origine sont stockés dans `document_lines` et `documents`, puis restaurés avec les documents.
- **Mutation** : `POST /api/documents/:id/pdp-events` exige le rôle `owner`, une session valide et le jeton CSRF. Un membre ou un compte readonly reçoit HTTP 403. PostgreSQL est obligatoire pour cette route.
- **Audit** : chaque déclaration ajoute un événement `pdp_status_manual` avec l’acteur, le statut et la référence. La note libre n’est pas copiée dans le journal d’audit.
- **Restauration** : l’historique PDP est supprimé puis réinséré avec les autres données métier depuis le fichier. Les anciennes sauvegardes sans `pdp_events` sont acceptées avec un historique vide. Le journal d’audit local conserve son comportement append-only existant.

Exemple de corps avec des données fictives :

```json
{
  "status": "transmitted",
  "providerReference": "PDP-TEST-1",
  "note": "Dépôt constaté sur le portail de test",
  "occurredAt": "2026-12-28T10:00:00Z"
}
```

Le nom saisi dans **Paramètres PDP** est seulement un repère métier. Aucun identifiant technique ou secret PDP n’est configuré dans cette version.

## Validations externes avant production

1. Choisir la version CII et le profil exact exigés par la PDP.
2. Valider chaque XML métier avec les XSD et Schematrons correspondants à la PDP, en complément des fixtures contrôlées en CI, puis tester les cas de TVA, avoirs, paiements et rejets.
3. Tester le routage et le cycle de vie sur l’environnement de test de la PDP, sans données clients réelles.
4. Faire revoir les mentions et les cas particuliers par un expert-comptable ou un conseil.
5. Traiter le PDF/A-3 comme un chantier séparé : fontes, intention de sortie colorimétrique, XMP, pièce jointe CII, relation AFRelationship et validation par des outils spécialisés.
6. Seulement après ces validations, envisager une connexion PDP réelle avec des secrets côté serveur et une autorisation explicite.

## Vérifications intégrées

Les tests unitaires couvrent les catégories `S`/`E`/`AE`, les motifs, les totaux groupés, les références d’avoir, la génération CII/UBL, le PDF, l’échappement XML, les paiements partiels, les arrondis et le rapport. Les tests HTTP démarrent uniquement sur `127.0.0.1` et vérifient les acceptations/rejets de l’API ainsi que la protection de la facture d’origine. Les tests PostgreSQL couvrent la migration idempotente, les contraintes, les valeurs par défaut et la restauration des nouveaux champs. La CI HTTP vérifie aussi le CSRF PDP, le refus d’un membre et l’historique dans le bootstrap. Le job **CII XSD & Schematron** valide huit fixtures avec les schémas officiels, sans réseau dans le conteneur. Aucun test n’envoie de facture à une PDP.
