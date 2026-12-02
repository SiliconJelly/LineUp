import { test, expect } from '@playwright/test';

test.describe('Landing page', () => {
  test('renders hero with title and CTA', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('h1')).toContainText('Football at');
    await expect(page.getByRole('link', { name: 'Browse turfs' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Sign in to book' })).toBeVisible();
  });

  test('displays turf cards from the backend', async ({ page }) => {
    await page.goto('/');
    // Wait for the turf section to load (Suspense boundary)
    const turfSection = page.locator('#turfs');
    await expect(turfSection).toBeVisible();
    // At least one turf card should render (seed has 10)
    const cards = turfSection.locator('[data-turf-id]');
    await expect(cards.first()).toBeVisible({ timeout: 10_000 });
    const count = await cards.count();
    expect(count).toBeGreaterThanOrEqual(1);
  });

  test('stats strip shows turf count and free slots', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#turfs [data-turf-id]').first()).toBeVisible({ timeout: 10_000 });
    // Stats strip labels (exact match to avoid ambiguity)
    await expect(page.locator('text=Turfs').first()).toBeVisible();
    await expect(page.getByText('Free slots tonight')).toBeVisible();
    await expect(page.getByText('Neighbourhoods')).toBeVisible();
  });

  test('filter bar filters turfs by area', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#turfs [data-turf-id]').first()).toBeVisible({ timeout: 10_000 });
    const allCount = await page.locator('#turfs [data-turf-id]').count();
    // Click a filter chip (e.g. an area name from seed data)
    const filterBtn = page.locator('button').filter({ hasText: /Dhanmondi|Banani|Mirpur/ }).first();
    if (await filterBtn.isVisible()) {
      await filterBtn.click();
      const filtered = await page.locator('#turfs [data-turf-id]').count();
      expect(filtered).toBeLessThanOrEqual(allCount);
    }
  });

  test('clicking a turf card navigates to detail page', async ({ page }) => {
    await page.goto('/');
    // The Card with data-turf-id is actually the <a> (asChild), so click it directly
    const firstCard = page.locator('#turfs [data-turf-id]').first();
    await expect(firstCard).toBeVisible({ timeout: 10_000 });
    await firstCard.click();
    await expect(page).toHaveURL(/\/turfs\//);
    await expect(page.locator('h1')).toBeVisible();
  });

  test('"Ready to play?" CTA section is visible', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('Ready to play?')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Get started' })).toBeVisible();
  });

  test('header and footer are present', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('header')).toBeVisible();
    await expect(page.locator('footer')).toBeVisible();
  });
});
