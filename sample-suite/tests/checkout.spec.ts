import { expect, test } from '@playwright/test';

const FORM = `
  <form id="checkout">
    <label>Email <input name="email" type="email"></label>
    <label>Quantity <input name="qty" type="number" value="1"></label>
    <button type="submit">Place order</button>
  </form>
  <p id="result" hidden>Order placed</p>
  <script>
    document.querySelector('#checkout').addEventListener('submit', (e) => {
      e.preventDefault();
      document.querySelector('#result').hidden = false;
    });
  </script>`;

test.describe('Checkout', { tag: '@smoke' }, () => {
  test('places an order', async ({ page }) => {
    await test.step('open the checkout form', async () => {
      await page.setContent(FORM);
    });
    await test.step('fill in and submit', async () => {
      await page.getByLabel('Email').fill('buyer@example.com');
      await page.getByLabel('Quantity').fill('2');
      await page.getByRole('button', { name: 'Place order' }).click();
    });
    await expect(page.getByText('Order placed')).toBeVisible();
  });

  test('keeps the quantity at 1 by default', async ({ page }) => {
    await page.setContent(FORM);
    console.log('default quantity check');
    await expect(page.getByLabel('Quantity')).toHaveValue('1');
  });
});
