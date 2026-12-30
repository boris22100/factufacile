# Sécurité CI/CD

## Chaîne de contrôle

Le workflow réutilisable `.github/workflows/security.yml` exécute **Trivy** avec `aquasecurity/trivy-action@v0.36.0`. Aucun token de service ni secret de dépôt n’est nécessaire.

```text
Push ou pull request → Security (fichiers) → Verify (tests, build, Trivy image)
Publication manuelle  → Security (fichiers) → build local → Trivy image → login et push GHCR
```

Un échec du scan empêche les jobs dépendants. Pendant la publication, le login GHCR et le push n’interviennent qu’après un scan d’image réussi.

## Politique de blocage

| Contrôle | Comportement |
| --- | --- |
| Dépendances du dépôt | Scan `fs` avant les tests, builds et publications |
| Image Docker CI | Scan `image` après le build, avant la fin du job Verify |
| Image Docker à publier | Build local puis scan `image` avant tout login ou push GHCR |
| Sévérités bloquantes | `HIGH,CRITICAL` |
| Code de sortie | `exit-code: '1'` |
| Vulnérabilités sans correctif | Bloquantes également (`ignore-unfixed: 'false'`) |

La sévérité du scan de fichiers est configurable avec l’input `severity` du workflow réutilisable. Toute réduction de sévérité ou exception doit faire l’objet d’une revue de sécurité, jamais d’un contournement pour obtenir une CI verte.

Les workflows fonctionnent aussi pour les pull requests depuis des forks, sans excepter le scan. Les permissions restent minimales et le `GITHUB_TOKEN` de publication n’est utilisé qu’après les scans.

## Résultats des scans

Les rapports JSON sont téléversés même en cas d’échec :

- `trivy-fs-<run_id>-<attempt>` pour les dépendances ;
- `trivy-image-<run_id>-<attempt>` pour l’image Docker.

Ils sont conservés **7 jours** et permettent d’identifier les CVE, les composants concernés et les versions correctives. Leur accès suit les permissions du dépôt.

## Dépannage

### Erreur de téléchargement de la base Trivy ou erreur réseau

Vérifier que le runner peut accéder aux services publics nécessaires à Trivy, puis relancer le job. Ne pas désactiver le scan pour contourner une indisponibilité.

### Une vulnérabilité HIGH ou CRITICAL est détectée

Ouvrir le rapport JSON et les logs du job, identifier le package ou le composant système, puis appliquer la version corrective recommandée ou mettre à jour l’image de base. Relancer ensuite la CI. Ne pas abaisser la sévérité ni ignorer les vulnérabilités sans correctif pour masquer le finding.

## Portée

Trivy complète `npm audit`, les tests et les builds ; il ne remplace ni une revue de code, ni la gestion des identités, ni les contrôles RGPD et métier documentés dans le README.

## Profil paramédical

Les fiches patients sont limitées aux données administratives et séparées des clients & payeurs. Ne stocker aucune donnée de santé dans ce prototype. Les habilitations, le secret professionnel, l’hébergement HDS si applicable et les règles propres à chaque profession doivent être validés avant usage réel : consulter le [guide du profil paramédical](paramedical.md).

## Référence

[Documentation officielle de Trivy pour GitHub Actions](https://github.com/aquasecurity/trivy-action)
