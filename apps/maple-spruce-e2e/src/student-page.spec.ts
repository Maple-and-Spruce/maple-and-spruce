import { test, expect, type Page } from '@playwright/test';
import { ADMIN } from './fixtures';
import { signIn } from './sign-in';
import {
  AMOUNTS,
  HOPE_STUDENT_ID,
  HOPE_STUDENT_NAME,
  STUDENT_ID,
  STUDENT_NAME,
  seedStudentPage,
} from './student-page-seed';

/**
 * The student page, assembled: real Next.js app, real callables, seeded
 * emulator data (#84, #88).
 *
 * The table is covered in Storybook. What only this can prove is the page's
 * wiring — that lessons, invoices and charges reach the one table,
 * and that Waive, Cancel and Mark paid call the server with the right
 * arguments and the table refetches into the right state afterwards.
 */

/** Billing lives on the Activity tab (#158). */
async function openStudent(page: Page, id: string, name: string) {
  await signIn(page, ADMIN, 'Lessons');
  await page.goto(`/students/${id}?tab=activity`);
  await expect(
    page.getByRole('heading', { name, level: 1 })
  ).toBeVisible({ timeout: 20_000 });
}

/** The billing row carrying an amount. Amounts are unique in the seed. */
const billingRow = (page: Page, amount: string) =>
  page.getByRole('row').filter({ hasText: amount });

/** Opens a row's ⋮ menu and picks one of the things in it. */
async function pickFromMenu(page: Page, amount: string, item: RegExp) {
  await billingRow(page, amount)
    .getByRole('button', { name: /^More for/ })
    .click();
  await page.getByRole('menuitem', { name: item }).click();
}

test.describe('Student page — lessons and billing table', () => {
  test.beforeEach(async () => {
    // Every test starts from the seeded state, including a retry of one that
    // already waived or paid something.
    await seedStudentPage();
  });

  test('activity lists every lesson, and nothing waits to be marked', async ({
    page,
  }) => {
    await openStudent(page, STUDENT_ID, STUDENT_NAME);

    await expect(
      page
        .getByRole('region', { name: 'Lesson activity' })
        .getByRole('row')
        .filter({ has: page.getByRole('button', { name: /^More for/ }) })
        .first()
    ).toBeVisible({ timeout: 20_000 });
    // A lesson is scheduled or deleted, paid or not (#157): no marking.
    await expect(
      page.getByRole('button', { name: /mark taught|no-show/i })
    ).toHaveCount(0);
  });

  test('each lesson says what paid for it, and the open bills can be singled out', async ({
    page,
  }) => {
    await openStudent(page, STUDENT_ID, STUDENT_NAME);

    await expect(page.getByText(/1 charge failed/i)).toBeVisible();
    await expect(billingRow(page, AMOUNTS.failedCharge)).toContainText(
      'Card declined'
    );
    await expect(billingRow(page, AMOUNTS.chargeToWaive)).toContainText(
      'Automatic charge'
    );
    await expect(billingRow(page, AMOUNTS.sentInvoice)).toBeVisible();

    await expect(billingRow(page, AMOUNTS.manualPaidCharge)).toContainText(
      'Manual charge'
    );
    // An invoice with no lesson on it is in the same table.
    await expect(billingRow(page, AMOUNTS.paidInvoice)).toContainText(
      'marked paid'
    );

    // Only what still wants something.
    await page.getByLabel(/only open billing/i).click();
    await expect(billingRow(page, AMOUNTS.manualPaidCharge)).toHaveCount(0);
    await expect(billingRow(page, AMOUNTS.paidInvoice)).toHaveCount(0);
    await expect(billingRow(page, AMOUNTS.sentInvoice)).toBeVisible();
  });

  test('waive, cancel and mark paid reach the server and settle the rows', async ({
    page,
  }) => {
    await openStudent(page, STUDENT_ID, STUDENT_NAME);
    const onlyOpen = page.getByLabel(/only open billing/i);
    await onlyOpen.click();

    // Waive: asks why, then the charge settles and leaves the open bills.
    await pickFromMenu(page, AMOUNTS.chargeToWaive, /^Waive the/);
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel(/reason/i).fill('Makeup for a cancelled lesson');
    await dialog.getByRole('button', { name: /waive \$41\.25/i }).click();
    await expect(billingRow(page, AMOUNTS.chargeToWaive)).toHaveCount(0);

    // Cancel.
    await pickFromMenu(page, AMOUNTS.chargeToCancel, /^Cancel the/);
    await page.getByRole('button', { name: 'Cancel the charge' }).click();
    await expect(billingRow(page, AMOUNTS.chargeToCancel)).toHaveCount(0);

    // Mark a sent invoice paid via Venmo.
    await billingRow(page, AMOUNTS.sentInvoice)
      .getByRole('button', { name: 'Mark paid' })
      .click();
    await page.getByRole('menuitem', { name: /paid via venmo/i }).click();
    await expect(billingRow(page, AMOUNTS.sentInvoice)).toHaveCount(0);

    // All three are on record as what was done, not merely gone.
    await onlyOpen.click();
    await expect(billingRow(page, AMOUNTS.chargeToWaive)).toContainText(
      'Makeup for a cancelled lesson'
    );
    await expect(billingRow(page, AMOUNTS.chargeToWaive)).toContainText(
      'Waived'
    );
    await expect(billingRow(page, AMOUNTS.chargeToCancel)).toContainText(
      'Charge cancelled'
    );
    await expect(billingRow(page, AMOUNTS.sentInvoice)).toContainText(
      'via Venmo'
    );

    // And it survives a reload, so it was the server, not local state.
    await page.reload();
    await expect(
      page.getByRole('heading', { name: STUDENT_NAME, level: 1 })
    ).toBeVisible({ timeout: 20_000 });
    await expect(billingRow(page, AMOUNTS.chargeToCancel)).toContainText(
      'Charge cancelled'
    );
  });

  test('a Hope Scholarship student has no billing', async ({ page }) => {
    await openStudent(page, HOPE_STUDENT_ID, HOPE_STUDENT_NAME);

    // The seeded Hope student has no lessons; the record says so, and there
    // is nothing to charge from.
    await expect(page.getByText('No lessons yet.')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('button', { name: /^More for/ })).toHaveCount(0);
    await expect(page.getByLabel(/only open billing/i)).toHaveCount(0);
  });
});
