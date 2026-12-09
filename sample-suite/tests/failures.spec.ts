import { expect, test } from '@playwright/test';

// Each test fails in a different, typical way, so failure grouping has
// realistic input.
test.describe('Dashboard', { tag: '@regression' }, () => {
  test('shows the welcome banner', async ({ page }) => {
    await page.setContent('<div id="banner" style="display:none">Welcome back</div>');
    await expect(page.locator('#banner')).toBeVisible(); // element not visible
  });

  test('opens the settings menu', async ({ page }) => {
    await page.setContent('<nav><a href="#">Home</a></nav>');
    await page.getByRole('button', { name: 'Settings' }).click(); // locator never appears
  });

  test('saves the profile', async ({ page }) => {
    await page.setContent('<button>Save</button><button>Save</button>');
    await page.locator('button').click(); // strict mode violation
  });

  test('shows the right cart total', async ({ page }) => {
    await page.setContent('<span id="total">$40.00</span>');
    await expect(page.locator('#total')).toHaveText('$42.00'); // assertion failure
  });

  test('loads the orders API', async ({ page }) => {
    await page.route('**/api/orders', (route) => route.fulfill({ status: 503, body: 'Service Unavailable' }));
    await page.route('https://sample.invalid/', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<p>app</p>' }));
    await page.goto('https://sample.invalid/');
    const status = await page.evaluate(async () => (await fetch('/api/orders')).status);
    expect(status, 'GET /api/orders status').toBe(200); // API response mismatch
  });
});
