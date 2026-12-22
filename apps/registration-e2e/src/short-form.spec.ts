/**
 * The short registration form, end to end.
 *
 * Same harness, seeded class and targets as `registration.spec.ts`, with
 * `?formLayout=short` in place of the Webflow setting. Phone sized and mounted
 * in a shadow root, the way Webflow mounts it, so the pay button really is
 * portaled out of the widget. Cards are Square sandbox test cards.
 */
import { test, expect, Page } from '@playwright/test';
import {
  SANDBOX_CARD_DECLINE,
  SANDBOX_CARD_SUCCESS,
  SANDBOX_CVV,
  SANDBOX_EXP,
  SANDBOX_ZIP,
  fillSquareCard,
} from './square-helpers';

const CLASS_ID = process.env['TEST_CLASS_ID'];
if (!CLASS_ID) {
  throw new Error('TEST_CLASS_ID missing: globalSetup must run before specs.');
}

const PAY = /^Pay \$/;

test.use({ viewport: { width: 344, height: 882 } });

async function openShortForm(page: Page, flag = 'formLayout=short') {
  await page.goto(`/?classId=${CLASS_ID}&shadow=1&${flag}`);
  await expect(page.getByTestId('short-cost-lines')).toContainText('$47.70', {
    timeout: 30_000,
  });
}

async function payWith(page: Page, number: string) {
  await fillSquareCard(
    page,
    { number, exp: SANDBOX_EXP, cvv: SANDBOX_CVV, zip: SANDBOX_ZIP },
    PAY
  );
  await page.getByRole('button', { name: PAY }).click();
}

test.describe('Short registration form', () => {
  test.setTimeout(120_000);

  test('?design=new shows it, and asks for little up front', async ({
    page,
  }) => {
    await openShortForm(page, 'design=new');
    await expect(page.getByLabel('Name', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Discount code')).toHaveCount(0);
    await expect(page.getByLabel('Full Name')).toHaveCount(0);
  });

  test('the server prices more people and a discount code', async ({ page }) => {
    await openShortForm(page);
    const costs = page.getByTestId('short-cost-lines');

    await page.getByRole('button', { name: 'One more person' }).click();
    await expect(costs).toContainText('2 people, $45.00 each');
    await expect(costs).toContainText('$95.40');

    await page.getByRole('button', { name: /Add a discount code/ }).click();
    await page.getByLabel('Discount code').fill('SAVE10');
    await page.getByRole('button', { name: 'Apply' }).click();
    await expect(page.getByText('10% off applied.')).toBeVisible();
    await expect(costs).toContainText('−$9.00');
  });

  test('pressing Pay with nothing filled in goes to the name', async ({
    page,
  }) => {
    await openShortForm(page);
    const pay = page.getByRole('button', { name: PAY });
    await expect(pay).toBeEnabled({ timeout: 45_000 });
    await pay.click();
    await expect(page.getByLabel('Name', { exact: true })).toBeFocused();
    await expect(page.getByText('Name is required')).toBeInViewport();
  });

  test('registers two people with a sandbox card', async ({ page }) => {
    await openShortForm(page);
    await page.getByLabel('Name', { exact: true }).fill('E2E Short Tester');
    await page
      .getByLabel('Email', { exact: true })
      .fill(`e2e-short+${Date.now()}@maplespruce.test`);
    await page.getByRole('button', { name: 'One more person' }).click();
    await expect(page.getByTestId('short-cost-lines')).toContainText('$95.40');

    await payWith(page, SANDBOX_CARD_SUCCESS);

    await expect(page.getByText(/You're Registered/i)).toBeVisible({
      timeout: 60_000,
    });
    // What was charged is what the button said.
    await expect(page.getByText('$95.40 paid')).toBeVisible();
  });

  test('a declined card keeps the form and says so', async ({ page }) => {
    await openShortForm(page);
    await page.getByLabel('Name', { exact: true }).fill('E2E Short Decline');
    await page
      .getByLabel('Email', { exact: true })
      .fill(`e2e-short-decline+${Date.now()}@maplespruce.test`);

    await payWith(page, SANDBOX_CARD_DECLINE);

    await expect(page.getByRole('alert')).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText(/You're Registered/i)).toHaveCount(0);
    await expect(page.getByLabel('Name', { exact: true })).toHaveValue(
      'E2E Short Decline'
    );
  });
});
