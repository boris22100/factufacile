# Profil paramédical

## Assistant de paramétrage initial

Au premier lancement, l’assistant demande uniquement les informations nécessaires à la configuration du prototype. Il propose un **espace vierge** par défaut ou la conservation explicite des données fictives de démonstration.

| Étape | Informations demandées |
| --- | --- |
| Activité | Profil Commerce & services ou Paramédical, profession/spécialité et identifiant professionnel si applicable |
| Structure | Responsable de l’espace, nom commercial, raison sociale, régime fiscal, SIREN/SIRET selon le statut, adresse et coordonnées, mode d’exercice |
| Facturation | Préfixe, délai de règlement, pénalités de retard, TVA si applicable, durée de conservation des fiches et PDP facultative |

Ces informations restent modifiables dans **Paramètres**. La finalisation initiale ne peut être exécutée qu’une seule fois ; un second appel ne peut pas effacer les fiches.

## Clients, patients et payeurs

| Fiche | Utilisation | Données principales |
| --- | --- | --- |
| **Patient** | Suivi administratif d’une personne et rendez-vous individuels | Identité administrative, coordonnées, consentement aux communications, conservation et notes administratives |
| **Client / payeur** | Organisme, institution ou relation commerciale distincte du patient | Structure, contact, coordonnées et informations fiscales |
| **Fournisseur** | Achats et partenaires de la structure | Structure, contact, coordonnées et informations fiscales |

En profil paramédical, les annuaires **Patients** et **Clients & payeurs** sont séparés. Les agendas et documents permettent de choisir le destinataire dans les deux groupes. Le prototype ne gère pas automatiquement les liens de tiers payant entre un patient et un payeur.

## Données de santé exclues

Le prototype ne demande ni NIR, ni diagnostic, ni traitement, ni compte rendu médical. Les notes des patients et les descriptions d’événements sont réservées aux informations administratives. Ne pas utiliser ces champs pour des données de santé.

## Avant tout usage réel

- Faire valider les règles propres à la profession : conventionnement, nomenclature éventuelle, tiers payant, mentions obligatoires, TVA ou exonération et durées de conservation.
- Mettre en place des comptes nominatifs, une authentification renforcée, des habilitations et une journalisation des accès.
- Documenter le secret professionnel, le registre des traitements, l’information des personnes, les durées de conservation et les procédures d’exercice des droits.
- Chiffrer les échanges et les stockages, tester les sauvegardes et les restaurations, et encadrer les exports.
- Utiliser un hébergement **HDS** lorsque la réglementation l’exige pour les données de santé, et réaliser les analyses d’impact nécessaires.

Ce prototype ne certifie ni la conformité RGPD ou HDS, ni la conformité des factures aux règles particulières des professions paramédicales.
