import { expect, test } from '@playwright/test';

test.describe('Search', { tag: '@regression' }, () => {
  // Fails on the first attempt and passes on retry: flaky.
  test('suggests results while typing', async ({ page }, testInfo) => {
    await page.setContent(`<input aria-label="Search"><ul><li>${testInfo.retry > 0 ? 'Shoes' : ''}</li></ul>`);
    await expect(page.getByRole('listitem')).toHaveText('Shoes');
  });

  test('filters a large catalogue', { tag: '@slow' }, async ({ page }) => {
    await page.setContent('<p>Loading</p>');
    await page.waitForTimeout(3_000);
    await expect(page.getByText('Loading')).toBeVisible();
  });

  test('exports results to PDF', async () => {
    test.skip(true, 'PDF export is not available in the sample app');
  });

  test.fixme('sorts by price', async () => {});
});
