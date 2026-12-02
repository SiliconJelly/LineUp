import { test, expect } from '@playwright/test';

test.describe('Auth pages', () => {
  test('sign-in page renders with phone and email tabs', async ({ page }) => {
    await page.goto('/auth/signin');
    await expect(page.locator('h1')).toContainText('Sign in');
    await expect(page.getByRole('button', { name: 'Phone' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Email' })).toBeVisible();
  });

  test('phone tab: shows phone input and send code button', async ({ page }) => {
    await page.goto('/auth/signin');
    await expect(page.getByLabel('Mobile number')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Send code' })).toBeVisible();
    // Send code is disabled without input
    await expect(page.getByRole('button', { name: 'Send code' })).toBeDisabled();
  });

  test('phone tab: send code enabled after typing number', async ({ page }) => {
    await page.goto('/auth/signin');
    // The input sits inside a styled wrapper; type into it
    const input = page.locator('#phone');
    await input.fill('01712345678');
    await expect(page.getByRole('button', { name: 'Send code' })).toBeEnabled();
  });

  test('email tab: switches to email form', async ({ page }) => {
    await page.goto('/auth/signin');
    await page.getByRole('button', { name: 'Email' }).click();
    await expect(page.getByLabel('Email')).toBeVisible();
    await expect(page.getByLabel('Password')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  });

  test('email tab: sign up toggle works', async ({ page }) => {
    await page.goto('/auth/signin');
    await page.getByRole('button', { name: 'Email' }).click();
    await page.getByRole('button', { name: 'Sign up' }).click();
    await expect(page.getByRole('button', { name: 'Create account' })).toBeVisible();
    await page.getByRole('button', { name: 'Sign in' }).last().click();
    await expect(page.getByRole('button', { name: /^Sign in$/ })).toBeVisible();
  });

  test('bookings page redirects to signin when not authenticated', async ({ page }) => {
    await page.goto('/bookings');
    // ProtectedRoute redirects unauthenticated users to /auth/signin
    await expect(page).toHaveURL(/\/auth\/signin/, { timeout: 5_000 });
  });
});
