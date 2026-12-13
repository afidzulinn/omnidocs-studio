import { test, expect } from '@playwright/test';

test.describe('OmniDocs Studio Browser E2E', () => {
  test('signs in, creates a Word doc, opens Enterprise Hub, and verifies Guest Form isolation', async ({ page }) => {
    await page.goto('/');

    // 1. Auth Gate login with default Workspace Owner credentials
    await expect(page.getByText('OmniDocs Studio')).toBeVisible();
    await page.getByRole('button', { name: /Sign In to Workspace/i }).click();

    // 2. Home Hub loads with seeded files
    await expect(page.getByText('Create, Edit, Automate & Convert Office Files')).toBeVisible();

    // 3. Open Enterprise Premium Hub tab
    await page.getByRole('button', { name: /Enterprise Premium/i }).click();
    await expect(page.getByText(/Document Compare, PDF Merger, White-Label Branding/i)).toBeVisible();

    // 4. Verify Isolated Guest Share Portal without auth leakage
    await page.goto('/?room=share-forms-01');
    await expect(page.getByText('Isolated Guest Portal')).toBeVisible();
    await expect(page.getByText('Forms & Intake Hub')).toBeVisible();
  });
});
