/**
 * /upcoming-classes — the redesigned listing. It opens on a photo wall
 * (`msg`: one tile per class, its dates open in place, picking one shows a
 * booking bar). "By date" shows the dated list (`msx`: month headings, date
 * blocks, filter chips, CTAs).
 *
 * READ-ONLY: clicks tiles, dates and filter chips and follows links; never
 * registers.
 * Written against whatever is on the live calendar, so counts are relative.
 */
import { test, expect, type Page } from '@playwright/test';
import {
  expectNoHorizontalOverflow,
  isMobile,
  openByDate,
  openListing,
} from './site';

const CRAFT_IDS = ['glass', 'jewelry', 'pottery', 'fiber', 'other'];

const rows = (page: Page) => page.locator('.cls-card-grid.msx .cls-card');
const visibleRows = (page: Page) => rows(page).filter({ visible: true });

test.describe('/upcoming-classes photo wall', () => {
  test.beforeEach(async ({ page }) => {
    await openListing(page);
    test.skip(
      (await page
        .locator('.cls-card-grid.msx .cls-card:not(.msx-closed)')
        .count()) === 0,
      'No class is taking sign-ups, so there is no wall',
    );
  });

  test('opens on the wall, with every upcoming date on it', async ({
    page,
  }) => {
    await expect(
      page.locator('.msg-view button', { hasText: 'What to make' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.msg-tile').first()).toBeVisible();
    await expect(page.locator('.cls-card-grid.msx')).toBeHidden();

    // Dates of one class share a tile; none may go missing in the grouping.
    const upcoming = await page
      .locator('.cls-card-grid.msx .cls-card:not(.msx-closed)')
      .count();
    await expect(page.locator('.msg-date')).toHaveCount(upcoming);
    await expectNoHorizontalOverflow(page);
  });

  for (const { kind, date, cta } of [
    { kind: 'open', date: '.msg-date:not(.is-full)', cta: /^Save my seat$/ },
    { kind: 'full', date: '.msg-date.is-full', cta: /^Join waitlist$/ },
  ]) {
    test(`picking a date (${kind}) leads to its registration form`, async ({
      page,
    }) => {
      const panel = page
        .locator('.msg-panel')
        .filter({ has: page.locator(date) })
        .first();
      test.skip((await panel.count()) === 0, `No ${kind} date right now`);
      const id = await panel.getAttribute('id');
      const tile = page.locator(`.msg-tile[aria-controls="${id}"]`);
      await expect(page.locator('.msg-bar')).toHaveCount(0);

      await tile.click();
      await expect(tile).toHaveAttribute('aria-expanded', 'true');
      const opened = page.locator(`#${id}`);
      await expect(opened).toBeVisible();
      const button = opened.locator(date).first();
      await button.click();
      await expect(button).toHaveAttribute('aria-pressed', 'true');

      const link = page.locator('.msg-bar a');
      await expect(link).toBeVisible();
      await expect(link).toHaveText(cta);
      await expectNoHorizontalOverflow(page);
      await link.click();
      await expect(page).toHaveURL(/\/classes\/[^/#?]+#register$/);
    });
  }
});

test.describe('/upcoming-classes by date', () => {
  test.beforeEach(async ({ page }) => {
    await openByDate(page);
    test.skip(
      (await rows(page).count()) === 0,
      'No classes are listed right now',
    );
  });

  test('renders the redesigned list', async ({ page }) => {
    await expect(page.locator('.cls-card-grid.msx')).toBeVisible();
    await expect(page.locator('.msx-month').first()).toBeVisible();
    await expect(page.locator('.cls-card .msx-date').first()).toBeAttached();
    await expect(
      page.locator('.msx-filters .msx-chip', { hasText: /^All$/ }),
    ).toBeVisible();
  });

  test('craft chips partition the rows and "All" restores them', async ({
    page,
  }) => {
    const total = await rows(page).count();
    await expect(visibleRows(page)).toHaveCount(total);

    const craftChips = page.locator('.msx-filters .msx-chip[data-id]');
    const ids = (
      await craftChips.evaluateAll((els) =>
        els.map((e) => (e as HTMLElement).dataset['id'] ?? ''),
      )
    ).filter((id) => CRAFT_IDS.includes(id));
    test.skip(ids.length === 0, 'No craft chips (only one craft listed)');

    // Every row belongs to exactly one craft, and every craft on the calendar
    // gets a chip, so the per-craft counts must add up to the whole list.
    let sum = 0;
    for (const id of ids) {
      await page.locator(`.msx-filters .msx-chip[data-id="${id}"]`).click();
      await expect(
        page.locator(`.msx-filters .msx-chip[data-id="${id}"]`),
      ).toHaveAttribute('aria-pressed', 'true');
      const shown = await visibleRows(page).count();
      expect(shown, `chip "${id}" shows at least one row`).toBeGreaterThan(0);
      if (ids.length > 1) {
        expect(shown, `chip "${id}" hides other crafts`).toBeLessThan(total);
      }
      sum += shown;
    }
    expect(sum).toBe(total);

    await page.locator('.msx-filters .msx-chip[data-id="all"]').click();
    await expect(visibleRows(page)).toHaveCount(total);
  });

  test('"Open seats" hides full classes', async ({ page }) => {
    const toggle = page.locator('.msx-filters .msx-toggle');
    test.skip((await toggle.count()) === 0, 'No full classes, so no toggle');

    const before = await visibleRows(page).count();
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(
      page.locator('.cls-card-grid.msx .cls-card.msx-full').filter({
        visible: true,
      }),
    ).toHaveCount(0);
    expect(await visibleRows(page).count()).toBeLessThanOrEqual(before);

    await toggle.click();
    await expect(visibleRows(page)).toHaveCount(before);
  });

  test('row CTA goes to the class registration form', async ({
    page,
  }, testInfo) => {
    test.skip(
      isMobile(testInfo.project.name),
      'The row CTA is hidden on phones; tapping the row covers it',
    );
    // A class that has started stays listed for the day with a "View class"
    // link instead, covered below.
    const row = visibleRows(page)
      .and(page.locator(':not(.msx-closed)'))
      .first();
    test.skip((await row.count()) === 0, 'Every listed class has started');
    const cta = row.locator('.msx-cta');
    await expect(cta).toBeVisible();
    await cta.click();
    await expect(page).toHaveURL(/\/classes\/[^/#?]+#register$/);
  });

  test('started class: row links to the class page, not the form', async ({
    page,
  }, testInfo) => {
    test.skip(
      isMobile(testInfo.project.name),
      'The row CTA is hidden on phones; tapping the row covers it',
    );
    const row = visibleRows(page).and(page.locator('.msx-closed')).first();
    test.skip(
      (await row.count()) === 0,
      'No started class is listed right now',
    );
    await expect(row).toContainText('Registration closed');
    const cta = row.locator('.msx-cta');
    await expect(cta).toHaveText('View class');
    await cta.click();
    await expect(page).toHaveURL(/\/classes\/[^/#?]+$/);
  });

  test('phone: tapping a row opens the class page, no sideways scroll', async ({
    page,
  }, testInfo) => {
    test.skip(!isMobile(testInfo.project.name), 'Phone layout only');
    await expectNoHorizontalOverflow(page);
    // Phones have no row CTA here, so the row itself is the way in.
    await visibleRows(page).first().locator('.cls-card-name').click();
    await expect(page).toHaveURL(/\/classes\/[^/#?]+(#register)?$/);
  });
});
