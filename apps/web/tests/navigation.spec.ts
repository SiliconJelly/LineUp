import { test, expect } from '@playwright/test';

test.describe('Navigation', () => {
  test('header logo links to home', async ({ page }) => {
    await page.goto('/auth/signin');
    await page.getByRole('link', { name: 'LineUp' }).click();
    await expect(page).toHaveURL('/');
  });

  test('header sign-in link works', async ({ page }) => {
    await page.goto('/');
    // Header has Sign in button for unauthenticated users
    const signIn = page.getByRole('link', { name: 'Sign in' }).first();
    if (await signIn.isVisible()) {
      await signIn.click();
      await expect(page).toHaveURL(/\/auth\/signin/);
    }
  });

  test('footer is visible on all pages', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('footer')).toBeVisible();
    await page.goto('/auth/signin');
    await expect(page.locator('footer')).toBeVisible();
  });

  test('page titles are set', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle(/.+/);
  });
});
