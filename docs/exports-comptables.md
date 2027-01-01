# Exports comptables

## Paramétrage

Dans **Paramètres → Facturation**, renseigner les comptes et journaux avant le premier export :

| Paramètre | Valeur par défaut | Contrôle |
| --- | --- | --- |
| Compte clients | `411000` | 6 à 10 chiffres |
| Compte de ventes | `707000` | 6 à 10 chiffres |
| Compte de TVA collectée | `445710` | 6 à 10 chiffres |
| Compte bancaire | `512000` | 6 à 10 chiffres |
| Journal des ventes | `VT` | 2 à 10 lettres majuscules ou chiffres |
| Journal de banque | `BQ` | 2 à 10 lettres majuscules ou chiffres, différent du journal des ventes |

Ces valeurs sont des valeurs initiales à adapter au plan comptable réel de l’entreprise. Elles sont enregistrées dans la table PostgreSQL `companies` et incluses dans les sauvegardes. Sur une base existante, appliquer le script idempotent :

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/schema.sql
```

Les sauvegardes antérieures à ces colonnes restent acceptées. Leur restauration applique les valeurs par défaut ci-dessus, à vérifier avant tout export. Les anciennes lignes sans `vat_category` ni `vat_exemption_reason` sont restaurées avec `NULL` et une chaîne vide : les taux positifs restent compatibles avec `S`, tandis qu’une ligne à 0 % devra être complétée avant un export UBL/CII.

## Écritures produites

- Les factures et avoirs hors brouillon sont sélectionnés par leur `issueDate`.
- Les règlements sont sélectionnés indépendamment par leur `payment.date`, dans le journal de banque.
- Une facture débite le compte clients du TTC, crédite les ventes du HT et crédite la TVA collectée.
- Un avoir inverse les débits et crédits.
- Un règlement débite la banque et crédite le compte clients, avec une date de lettrage.
- Les lignes d’une même pièce ou d’un même règlement partagent un numéro d’écriture. La numérotation est séquentielle par journal dans chaque fichier.
- Les devis et brouillons ne produisent pas d’écriture.

Une ancienne facture marquée `Payée` sans historique de règlement produit un avertissement. Aucun paiement bancaire n’est inventé pour combler cet historique.

## Contrôles avant téléchargement

Les exports FEC, Sage, Cegid et EBP sont bloqués si :

- un compte ou un journal est invalide ;
- une pièce, une date, un montant ou un règlement est invalide ;
- un numéro de pièce est dupliqué ;
- une référence client est absente ou, dans l’interface, ne correspond à aucune fiche ;
- les règlements dépassent le total de la facture ou contredisent son statut `Payée` ;
- une écriture ou l’ensemble du fichier n’est pas équilibré ;
- la période ne contient aucune écriture.

L’interface affiche les totaux débit/crédit, le nombre d’écritures, les contrôles réussis et les avertissements. L’API applique également ces contrôles : `GET /api/exports/fec?period=YYYY-MM` répond `400` au lieu de fournir un fichier invalide. Sans `period`, l’export couvre toutes les périodes disponibles.

## Formats

### FEC

Le fichier FEC contient les 18 colonnes standard, séparées par des tabulations, avec BOM UTF-8 et fins de ligne CRLF. Les montants sont exprimés avec deux décimales et les dates au format `AAAAMMJJ`.

`CompAuxNum` utilise l’identifiant interne stable de la fiche client et `CompAuxLib` son nom. Ce n’est pas automatiquement un compte auxiliaire du plan comptable du cabinet.

### Sage, Cegid et EBP

Ces exports sont des **trames CSV paramétrables**, séparées par des points-virgule avec BOM UTF-8. Elles reprennent les mêmes écritures contrôlées et incluent `EcritureNum` pour distinguer les règlements partiels d’une même facture. Leurs colonnes ne sont pas identiques :

- Sage : journal, date, compte, auxiliaire, écriture, pièce, libellé, débit, crédit ;
- Cegid : codes de journal et de compte, auxiliaire, écriture, pièce, libellé, débit, crédit ;
- EBP : journal, date, compte, écriture, pièce, libellé, débit, crédit.

Il ne s’agit pas de connecteurs ni de formats certifiés par Sage, Cegid ou EBP. Faire correspondre les colonnes, les dates, les décimales, les comptes auxiliaires et les journaux dans le logiciel cible avant import.

### CSV générique et UBL

Le CSV générique présente les documents hors brouillon de la période avec leurs totaux. L’export UBL permet de choisir une facture **ou un avoir** de la période. Il reprend les catégories `S`, `E` ou `AE`, les motifs juridiques saisis, les `TaxSubtotal` par catégorie et taux, ainsi que `BillingReference/InvoiceDocumentReference` pour un avoir. Une ligne à 0 % sans catégorie `E`/`AE` ou sans motif, et un avoir sans facture d’origine valide, bloquent cet export. L’UBL reste un fichier de travail utilisant une structure `Invoice` de type `381` pour l’avoir, pas un document UBL `CreditNote` complet. Il ne constitue pas une Factur-X ou une transmission PDP. Le XML CII de travail et le suivi manuel PDP sont disponibles dans **Conformité → Facturation électronique** ; voir le [guide CII / PDP](facturation-electronique.md).

## Validation professionnelle et limites

Faire valider chaque modèle de fichier par un expert-comptable. Vérifier notamment le plan comptable, les taux et régimes de TVA, les comptes auxiliaires, le lettrage et l’unicité des numéros lorsque plusieurs fichiers sont importés dans un même journal.

Le moteur ne couvre pas les achats, les immobilisations, la paie, les imports bancaires, le lettrage automatique ou la clôture comptable. Il ne certifie ni la conformité fiscale du FEC ni la compatibilité des trames avec une version précise de Sage, Cegid ou EBP.
