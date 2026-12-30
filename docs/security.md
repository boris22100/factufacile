# Sécurité CI/CD

## Chaîne de contrôle

Le workflow réutilisable `.github/workflows/security.yml` exécute **VulnCheck Action `v1.4.0`** sur le dépôt et ses fichiers de verrouillage.

```text
Push ou pull request → Security → Verify
Publication manuelle  → Security → Build et push GHCR
```

Un échec du job **Security** empêche les jobs dépendants. La publication ne peut donc pas contourner le scan en passant directement par le workflow manuel.

## Politique de blocage

| Contrôle | Comportement |
| --- | --- |
| Score CVSS base | Échec à partir de **7.0** par défaut |
| VulnCheck KEV | Échec pour toute vulnérabilité connue comme exploitée |
| Package malveillant | Échec systématique, même sans CVE |
| Composant non évalué | Échec avec `fail-on-unprocessed: true` |
| Finding sous le seuil | Conservé dans les résultats sans bloquer, sauf KEV ou package malveillant |

Le seuil est configurable avec l’input `cvss-threshold` du workflow réutilisable. Toute réduction de seuil ou désactivation d’un contrôle doit faire l’objet d’une revue de sécurité.

Les commentaires de PR sont désactivés pour conserver des permissions minimales (`contents: read`). Les findings détaillés restent visibles dans les annotations et les logs du job.

## Configurer le token

1. Créer un token API dans le portail VulnCheck en suivant la [documentation officielle GitHub Actions](https://docs.vulncheck.com/integrations/ci-cd/github-actions).
2. Dans GitHub, ouvrir **Settings → Secrets and variables → Actions → New repository secret**.
3. Nommer le secret **`VC_TOKEN`** et y coller le token.
4. Relancer le workflow en échec.

Ne jamais mettre ce token dans le code, `.env`, le README ou les logs. Sans `VC_TOKEN`, le job **Security** échoue et les builds ou publications dépendants sont bloqués.

## Résultats du scan

Les résultats JSON sont téléversés dans un artefact `vulncheck-scan-<run_id>-<attempt>` et conservés **7 jours**. Ils permettent de revoir les CVE, les packages concernés et les composants non évalués. L’accès aux artefacts suit les permissions du dépôt.

## Pull requests depuis des forks

GitHub ne transmet pas les secrets du dépôt aux workflows déclenchés par une PR fork. Dans ce cas :

- le job **Security** est ignoré, car le token est indisponible ;
- le job **Verify** peut toujours exécuter les contrôles locaux ;
- un scan **Security** est exécuté sur `main` après le merge.

Pour imposer un scan avant le merge des forks, il faut une politique GitHub et un mécanisme de token adapté, sans exposer `VC_TOKEN` aux forks.

## Dépannage

### Le job Security échoue avant le scan

Vérifier la présence et la validité de `VC_TOKEN`, puis les politiques du dépôt ou de l’organisation. Ne pas désactiver le job pour contourner une erreur d’authentification.

### Des composants sont « unprocessed »

Identifier l’écosystème ou le fichier de verrouillage concerné dans l’artefact. Ajouter les métadonnées de dépendances appropriées ou faire évaluer manuellement le composant avant de reconsidérer la règle.

### Une CVE ou un package malveillant est détecté

Consulter l’artefact, appliquer la version corrective recommandée ou remplacer le package. Ne pas ajouter de liste d’exception sans justification documentée et revue.

## Portée

VulnCheck complète `npm audit`, les tests et le build Docker ; il ne remplace ni une revue de code, ni la gestion des identités, ni les contrôles RGPD et métier documentés dans le README.

## Référence

[Documentation officielle de VulnCheck pour GitHub Actions](https://docs.vulncheck.com/integrations/ci-cd/github-actions)
