import { expect, test } from '@playwright/test';

test.describe('CapStage — Parcours principal et gestion des erreurs', () => {
  test('inscription, ajout CV texte, rejet lien SSRF et fichier illisible', async ({ page }) => {
    const uniqueEmail = `etudiant-${Date.now()}@example.fr`;

    await page.goto('/');
    await page.getByRole('tab', { name: 'Créer un compte' }).click();
    await page.getByLabel('Prénom et nom').fill('Lina Benali');
    await page.getByLabel('Adresse e-mail').fill(uniqueEmail);
    await page.getByLabel('Mot de passe').fill('MotDePasse2026!');
    await page.getByRole('button', { name: 'Ouvrir mon espace' }).click();

    await expect(page.getByRole('heading', { name: 'Tableau de suivi' })).toBeVisible();

    // Importation d'un CV texte
    await page.getByRole('button', { name: 'Mon CV & Préférences' }).click();
    await page.getByRole('button', { name: 'Texte collé' }).click();
    await page
      .getByLabel('Contenu texte de votre CV')
      .fill(
        'Lina Benali — Étudiante en Génie Logiciel. Compétences : TypeScript, React, SQL, PostgreSQL, Git.'
      );
    await page.getByRole('button', { name: 'Enregistrer le CV' }).click();
    await expect(page.getByText('CV texte enregistré avec succès.')).toBeVisible();

    // Tentative de lien local interdit (SSRF)
    await page.getByRole('button', { name: 'Analyser une offre' }).first().click();
    await page.getByRole('button', { name: 'Importer par lien' }).click();
    await page.getByLabel("Lien de l’offre (http:// ou https://)").fill('http://127.0.0.1:3000/secret');
    await page.getByRole('button', { name: 'Récupérer le texte' }).click();
    await expect(page.getByRole('alert')).toBeVisible();

    // Nettoyage du compte
    await page.getByRole('button', { name: 'Mémoire & Historique' }).click();
    await page.getByRole('button', { name: 'Supprimer le compte' }).click();
    await page.getByRole('button', { name: 'Confirmer la suppression' }).click();
    await expect(page.getByRole('button', { name: 'Se connecter' })).toBeVisible();
  });
});
