# Validation CII officielle

Ce répertoire exécute deux couches de contrôle sur les XML produits par le générateur FactuFacile :

1. la validation **XSD UN/CEFACT D16B**, avec les quatre schémas du sous-ensemble « uncoupled clm » et leurs imports locaux ;
2. la validation **Schematron EN 16931 lié au CII**, avec le fichier préprocessé officiel.

Le job GitHub Actions **CII XSD & Schematron** exécute ces contrôles sur `main`, les branches `vibe/**` et les pull requests vers `main`. Le conteneur VEFA tourne avec `--network none` : aucune configuration ou règle n’est téléchargée pendant la validation.

## Versions et provenance

- Artefacts [ConnectingEurope/eInvoicing-EN16931](https://github.com/ConnectingEurope/eInvoicing-EN16931), figés au commit **`b5c0b205b7894d4ee93c9570d0f45910e9620de2`** du 28 décembre 2026.
- Le Schematron porte l’en-tête **1.3.17.1 – 21 décembre 2026**. Le commit épinglé peut contenir des correctifs postérieurs à la release `validation-1.3.17` ; c’est le commit et les empreintes qui font foi.
- Outil [VEFA Validator](https://github.com/phax/vefa-validator), image `phelger/vefa-validator:2.4.5` épinglée par le digest **`sha256:a64225e54a3958eb084127dc76c9fd021cdb0ef26f05b29d3530bc4c2200074f`**. Le digest fige le contenu exact, indépendamment du tag mutable.
- L’image contient Logback `1.6.6` et `1.6.7`. Le script place explicitement `logback-classic` et `logback-core` `1.6.7` en tête du classpath pour éviter le mélange non déterministe qui provoque une `NoSuchMethodError` au démarrage.
- `SHA256SUMS` contrôle les quatre XSD, le Schematron et la licence avant chaque run. Ne pas modifier ces fichiers à la main : lors d’une mise à jour, remplacer les artefacts depuis un nouveau commit officiel, actualiser ce README et recalculer les empreintes.

Les mentions UN/CEFACT sont conservées dans les XSD. Le Schematron est fourni sous EUPL 1.2 ; voir `LICENSE-EUPL-1.2.txt`.

## Cas validés

`generate.ts` crée huit fixtures temporaires à partir du générateur réel :

- facture standard à TVA 20 % ;
- TVA mixte 20 %/10 % avec paiement partiel et `TotalPrepaidAmount` ;
- exonération `E` avec motif contenant des caractères à échapper ;
- autoliquidation `AE` ;
- deux motifs `E` regroupés dans une même ventilation ;
- catégories `S`, `E` et `AE` dans une même facture ;
- avoir de type 381 avec `InvoiceReferencedDocument` ;
- facture sans adresse e-mail, sans `URIUniversalCommunication` invalide.

Les tests de régression vérifient aussi que le bloc de livraison requis est présent, que les attributs `currencyID` interdits par le profil ne réapparaissent pas et qu’aucun paiement de virement incomplet n’est émis sans IBAN ou identifiant propriétaire.

## Exécuter localement

Prérequis : Node.js 22, dépendances installées avec `npm ci` et Docker.

```bash
bash validation/cii/validate.sh
```

Le script crée un répertoire temporaire, vérifie les empreintes, génère les fixtures, lance VEFA puis supprime le répertoire. En cas d’erreur, le code de sortie est non nul et le log indique le fichier ainsi que les règles `XSD`, `BR-*` ou `CII-*` concernées.

Un CLI VEFA déjà installé peut remplacer Docker :

```bash
VEFA_VALIDATOR_BIN=/chemin/vers/vefa-validator/bin/run.sh bash validation/cii/validate.sh
```

## Limites

Ces fixtures sont représentatives, pas exhaustives. Leur succès ne certifie **ni la conformité EN 16931 de tous les documents possibles, ni un profil CIUS ou une règle française spécifique, ni l’acceptation par une PDP**. Chaque document réel doit encore être validé avec la version et le profil exigés par la PDP. Ce contrôle ne concerne pas l’UBL et ne construit pas un PDF/A-3 Factur-X.
