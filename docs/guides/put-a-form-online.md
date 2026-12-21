# Put a form online

[Français](put-a-form-online.fr.md)

**Who can do it:** an owner or editor of the workspace. Signing up makes you the owner of a new
workspace.

**Also searched as:** publish a form, new form, share a form, survey, questionnaire, link, embed.

## Steps

1. Sign up (or sign in), then name your workspace and choose **Create the workspace**.
2. Choose **New form**. Give it a **Title** in English and French and an **Address**: the end of
   its link. Choose **Add a question**, type the question, and add the others the same way. The
   preview shows the form at a phone's width; every change is saved as you go.
3. Choose **Publish**. Fieldkit shows the form's **Link** and the code to embed it on a site. It
   can take answers at once.
4. Open the link: respondents see the form, one question per screen or in pages, in their
   language. Their answers are under the form's responses, to read or export as CSV.

A form drawn from a Donka release takes its questions from the release's input contract instead:
see [Deployment](../deployment.md).

## Screens

The journey in `packages/web/e2e/guides.spec.ts` takes this guide's screens in English and French
on every CI run (artifact `guide-screens`), so a changed screen changes its picture. None is edited
by hand.

## Reference

[Deployment](../deployment.md) · [Limits](../limits.md)
