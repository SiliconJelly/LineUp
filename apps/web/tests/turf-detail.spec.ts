import { test, expect } from '@playwright/test';

test.describe('Turf detail page', () => {
  test('shows turf info and slot grid', async ({ page }) => {
    await page.goto('/turfs/f-dhan');
    await expect(page.locator('h1')).toContainText('Lakeview Rooftop Arena');
    await expect(page.getByText(/Dhanmondi 27/).first()).toBeVisible();
    await expect(page.getByText('/hour')).toBeVisible();
  });

  test('shows format badges and amenities', async ({ page }) => {
    await page.goto('/turfs/f-banani');
    await expect(page.locator('h1')).toContainText('Banani Kickoff');
    await expect(page.getByText('5-a-side')).toBeVisible();
    await expect(page.getByText('Rooftop')).toBeVisible();
  });

  test('back link goes to landing', async ({ page }) => {
    await page.goto('/turfs/f-dhan');
    await page.getByRole('link', { name: 'All turfs' }).click();
    await expect(page).toHaveURL('/');
  });

  test('slot grid renders time slots', async ({ page }) => {
    await page.goto('/turfs/f-dhan');
    // NightSlots renders listitem roles with time labels
    const slots = page.getByRole('listitem').filter({ hasText: /PM|AM/ });
    await expect(slots.first()).toBeVisible({ timeout: 10_000 });
    expect(await slots.count()).toBeGreaterThanOrEqual(1);
  });

  test('location section with map', async ({ page }) => {
    await page.goto('/turfs/f-dhan');
    await expect(page.getByText('Location')).toBeVisible();
  });

  test('returns 404 for unknown turf', async ({ page }) => {
    const res = await page.goto('/turfs/nonexistent-turf-xyz');
    // Next.js notFound() renders a 404 page; check page content
    await expect(page.getByText(/not found|404/i)).toBeVisible({ timeout: 5_000 });
  });
});
