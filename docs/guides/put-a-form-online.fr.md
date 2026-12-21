# Mettre un formulaire en ligne

[English](put-a-form-online.md)

**Qui peut le faire :** un propriétaire ou un éditeur de l’espace de travail. S’inscrire fait de
vous le propriétaire d’un nouvel espace de travail.

**Aussi cherché comme :** publier un formulaire, nouveau formulaire, partager un formulaire,
enquête, questionnaire, lien, intégrer.

## Étapes

1. Inscrivez-vous (ou connectez-vous), puis nommez votre espace de travail et choisissez
   **Créer l’espace de travail**.
2. Choisissez **Nouveau formulaire**. Donnez-lui un **Titre** en anglais et en français et une
   **Adresse** : la fin de son lien. Choisissez **Ajouter une question**, saisissez la question, et
   ajoutez les autres de la même façon. L’aperçu montre le formulaire à la largeur d’un téléphone ;
   chaque modification est enregistrée au fur et à mesure.
3. Choisissez **Publier**. Fieldkit affiche le **Lien** du formulaire et le code pour l’intégrer à
   un site. Il peut recevoir des réponses tout de suite.
4. Ouvrez le lien : les répondants voient le formulaire, une question par écran ou par pages, dans
   leur langue. Leurs réponses sont dans les réponses du formulaire, à lire ou à exporter en CSV.

Un formulaire tiré d’une release Donka prend ses questions dans le contrat d’entrée de la release :
voir [Deployment](../deployment.md).

## Écrans

Le parcours `packages/web/e2e/guides.spec.ts` prend les écrans de ce guide en anglais et en
français à chaque exécution de la CI (artefact `guide-screens`) : un écran qui change change
d’image. Aucune n’est retouchée.

## Référence

[Deployment](../deployment.md) · [Limites](../limits.md)
