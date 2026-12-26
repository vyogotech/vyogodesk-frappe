import { test, expect } from '@playwright/test';
import { BENCH_ORIGIN } from '../playwright.config';

test.describe('Dynamic Link and form validation (live SNE)', () => {
  test('ToDo Dynamic Link resolves reference_name from live reference_type', async ({ page }) => {
    await page.goto('/');
    await page.getByPlaceholder('https://your-instance.erpnext.com').fill(BENCH_ORIGIN);
    await page.getByPlaceholder('Enter your username').fill('Administrator');
    await page.getByPlaceholder('••••••••').fill('admin');
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page).toHaveURL(/\/my-day/, { timeout: 15_000 });

    await page.goto('/doctype/ToDo/new');
    await expect(page.getByRole('textbox', { name: /enter description/i })).toBeVisible({
      timeout: 15_000,
    });

    // Select Reference Type = "User" via LinkField combobox
    const refTypeLabel = page.locator('label', { hasText: /^Reference Type/ }).first();
    const refTypeBtn = refTypeLabel.locator('..').getByRole('combobox');
    await refTypeBtn.click();
    await page.getByRole('dialog').getByRole('combobox').fill('User');
    await page.getByRole('option', { name: /^User\b/ }).first().click();

    // Open Reference Name (Dynamic Link) and confirm live SNE returns Administrator
    const refNameLabel = page.locator('label', { hasText: /^Reference Name/ }).first();
    const refNameBtn = refNameLabel.locator('..').getByRole('combobox');
    await refNameBtn.click();
    await page.getByRole('dialog').getByRole('combobox').fill('Administrator');
    await expect(page.getByRole('option', { name: /Administrator/ }).first()).toBeVisible({
      timeout: 15_000,
    });
  });

  test('Material Request validates empty required items child table client-side', async ({ page }) => {
    await page.goto('/');
    await page.getByPlaceholder('https://your-instance.erpnext.com').fill(BENCH_ORIGIN);
    await page.getByPlaceholder('Enter your username').fill('Administrator');
    await page.getByPlaceholder('••••••••').fill('admin');
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page).toHaveURL(/\/my-day/, { timeout: 15_000 });

    await page.goto('/doctype/Material%20Request/new');
    await expect(page.locator('heading, h1', { hasText: /New Material Request/i }).first()).toBeVisible({
      timeout: 15_000,
    });

    await page.locator('form').getByRole('button', { name: 'Create' }).first().click();
    await expect(page.getByText(/Items is required/i).first()).toBeVisible({ timeout: 10_000 });
  });
});
