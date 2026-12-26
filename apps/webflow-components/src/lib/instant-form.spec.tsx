// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { hydrateRoot, type Root } from 'react-dom/client';
import type { PublicClass } from '@maple/ts/domain';
import { RegistrationWidget } from '../RegistrationWidget';
import {
  classFromSpotsDisplay,
  HOLD_FORM_SCRIPT,
  releaseHeldForm,
} from './instant-form';

const CLASS: PublicClass = {
  id: 'class-1',
  name: 'Paper Making',
  slug: 'paper-making',
  description: 'Make paper.',
  sessions: [{ dateTime: '2099-06-15T14:00:00.000Z' }],
  durationMinutes: 120,
  capacity: 8,
  spotsRemaining: 2,
  priceCents: 6000,
  skillLevel: 'all-levels',
  registrationOpen: true,
};
const AGREEMENT = {
  templateId: 'waiver',
  templateName: 'Studio waiver',
  sections: [],
  supportsMinor: false,
};

const server = vi.hoisted(() => ({
  order: [] as string[],
  answerClass: (_c: unknown): void => undefined,
  agreements: [] as unknown[],
}));

vi.mock('../firebase-init', () => ({
  getWidgetFunctions: () => ({}),
  checkWidgetVerification: () => {
    server.order.push('verify');
    return Promise.resolve(true);
  },
  startAppCheck: () => server.order.push('app-check'),
  routeCallable: (_f: unknown, _r: string, route: string) => () => {
    server.order.push(route);
    if (route === 'getPublicClass') {
      return new Promise((resolve) => {
        server.answerClass = (c) => resolve({ data: { class: c } });
      });
    }
    if (route === 'getRequiredAgreementsForClass') {
      return Promise.resolve({ data: { agreements: server.agreements } });
    }
    if (route === 'getRegistrationStatus') {
      return Promise.resolve({ data: { status: 'pending' } });
    }
    return Promise.resolve({
      data: {
        quantity: 1,
        pricePerItemCents: 6000,
        originalCostCents: 6000,
        discountAmountCents: 0,
        finalCostCents: 6000,
        taxRatePercent: 6,
        taxAmountCents: 360,
        totalCents: 6360,
      },
    });
  },
}));
vi.mock('./warmup', () => ({ warmup: vi.fn() }));
vi.mock('@maple/react/agreements', () => ({
  SigningForm: () => <div>Sign here</div>,
}));

const widget = (
  <RegistrationWidget
    classId="class-1"
    squareAppId="sandbox-app"
    squareLocationId="LOC1"
    env="prod"
    classTexts="show"
    spotsDisplay="3 spots remaining"
  />
);

let root: Root | undefined;
let recovered: unknown[];

/** The server's HTML on the page, with no script yet. */
function servePage(): HTMLElement {
  const page = document.createElement('div');
  page.innerHTML = renderToString(widget);
  document.body.appendChild(page);
  return page;
}
async function scriptArrives(page: HTMLElement): Promise<void> {
  await act(async () => {
    root = hydrateRoot(page, widget, {
      onRecoverableError: (e) => recovered.push(e),
    });
  });
}
const box = (name: string): HTMLInputElement =>
  document.querySelector(`[name="${name}"]`) as HTMLInputElement;
/** As the browser does while reading the server's HTML. */
const runInlineScript = (): void => {
  // oxlint-disable-next-line sonarjs/code-eval -- our own constant
  new Function(HOLD_FORM_SCRIPT)();
};
const payButton = (): HTMLElement =>
  screen.getByRole('button', { name: /Register & Pay/ });

beforeEach(() => {
  server.order = [];
  server.agreements = [];
  recovered = [];
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = '';
  releaseHeldForm();
  window.history.replaceState(null, '', '/');
});

describe('typing before the page has finished loading', () => {
  it('keeps what was typed and ticked before the script, in the same boxes', async () => {
    const page = servePage();
    const name = box('customerName');
    name.value = 'Robin Ashfield';
    box('customerPhone').value = '3045550123';
    box('textReminders').checked = true;
    name.focus();

    await scriptArrives(page);
    expect(recovered).toEqual([]);
    expect(box('customerName')).toBe(name);
    expect(name).toHaveFocus();

    // Typing somewhere else redraws the form; the early text must survive it.
    fireEvent.change(box('customerEmail'), { target: { value: 'robin@example.com' } });
    await act(async () => server.answerClass(CLASS));
    await screen.findByText(/2 spots available/);

    expect(box('customerName')).toBe(name);
    expect(name).toHaveFocus();
    expect(name.value).toBe('Robin Ashfield');
    expect(box('customerEmail').value).toBe('robin@example.com');
    expect(box('customerPhone').value).toBe('(304) 555-0123');
    expect(box('textReminders').checked).toBe(true);
    expect(box('textReview').checked).toBe(false);
    // Known to the form, not only shown: a tick makes the number required.
    expect(screen.getByLabelText(/Mobile Number/)).toBeRequired();
  });

  it('keeps an early choice to give the seat', async () => {
    const page = servePage();
    (document.querySelector('input[value="gift"]') as HTMLInputElement).checked = true;
    await scriptArrives(page);
    expect(screen.getByLabelText(/Their name/)).toBeInTheDocument();
  });
});

describe('until the class arrives', () => {
  it('cannot be paid, and asks for the class before the bot check', async () => {
    await scriptArrives(servePage());
    expect(payButton()).toBeDisabled();
    expect(server.order).not.toContain('app-check');
    expect(server.order).not.toContain('verify');

    await act(async () => server.answerClass(CLASS));
    await screen.findByText(/2 spots available/);
    const { order } = server;
    expect(order.indexOf('getPublicClass')).toBeLessThan(order.indexOf('app-check'));
    // The form asks if this browser passes as soon as it is told to.
    expect(order.indexOf('app-check')).toBeLessThan(order.indexOf('verify'));
  });

  it('shows a waiver that arrives with the class, and drops the gift choice', async () => {
    server.agreements = [AGREEMENT];
    await scriptArrives(servePage());
    expect(screen.queryByText('Sign Waiver')).toBeNull();
    await act(async () => server.answerClass(CLASS));
    expect(await screen.findByText('Sign Waiver')).toBeInTheDocument();
    expect(screen.queryByText('Who is this seat for?')).toBeNull();
    expect(payButton()).toBeDisabled();
  });

  it.each([
    ['full', { spotsRemaining: 0 }, () => screen.findByRole('button', { name: 'Join waitlist' })],
    ['closed', { registrationOpen: false }, () => screen.findByText('Registration is closed')],
  ])('gives way when the class turns out to be %s', async (_what, change, shown) => {
    await scriptArrives(servePage());
    await act(async () => server.answerClass({ ...CLASS, ...change }));
    expect(await shown()).toBeInTheDocument();
    expect(box('customerName')).toBeNull();
  });
});

describe('visitors who must not see the form', () => {
  it('hides it from a buyer back from Square, then waits instead of showing it', async () => {
    window.history.replaceState(null, '', '/?reg=reg-1');
    const page = servePage();
    runInlineScript();
    expect(document.head.innerHTML).toContain('code-island{visibility:hidden}');

    await scriptArrives(page);
    expect(document.head.innerHTML).not.toContain('code-island{visibility:hidden}');
    expect(box('customerName')).toBeNull();
    await act(async () => server.answerClass(CLASS));
    await waitFor(() =>
      expect(screen.getByText(/Confirming your payment/)).toBeInTheDocument()
    );
    expect(box('customerName')).toBeNull();
  });

  it.each([
    ['begun an hour ago', 'December 8, 2026', '6:30 PM', '2026-12-09T00:30:00Z', true],
    ['begun, in summer time', 'July 8, 2026', '6:30 PM', '2026-07-08T22:31:00Z', true],
    ['of last year', 'December 8, 2025', '6:30 PM', '2026-12-08T12:00:00Z', true],
    ['later today', 'December 8, 2026', '6:30 PM', '2026-12-08T20:00:00Z', false],
    ['next year', 'January 10, 2027', '1:30 PM', '2026-12-26T12:00:00Z', false],
    ['today, at no one time', 'December 8, 2026', 'Varies', '2026-12-08T12:00:00Z', true],
    ['tomorrow, at no one time', 'December 9, 2026', 'Varies', '2026-12-08T12:00:00Z', false],
    ['with no date', '', '', '2026-12-08T12:00:00Z', false],
  ])('for a class %s', (_when, start, time, now, held) => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(now) });
    try {
      document.body.innerHTML = `<div data-start="${start}" data-time="${time}"></div>`;
      runInlineScript();
      expect(releaseHeldForm()).toBe(held);
    } finally {
      vi.useRealTimers();
    }
  });

  it('never shows the form on a class that has begun', async () => {
    document.body.innerHTML = '<div data-start="December 8, 2020" data-time="6:30 PM"></div>';
    const page = servePage();
    runInlineScript();
    await scriptArrives(page);
    expect(box('customerName')).toBeNull();
    await act(async () => server.answerClass({ ...CLASS, registrationOpen: false }));
    expect(await screen.findByText('Registration is closed')).toBeInTheDocument();
  });

  it('leaves everyone else alone', () => {
    window.history.replaceState(null, '', '/?utm_source=x');
    runInlineScript();
    expect(document.head.innerHTML).not.toContain('code-island');
  });
});

describe('classFromSpotsDisplay', () => {
  it('reads what the Webflow sync writes', () => {
    expect(classFromSpotsDisplay('c', '1 spot remaining')?.spotsRemaining).toBe(1);
    expect(classFromSpotsDisplay('c', '12 spots remaining')?.spotsRemaining).toBe(12);
    expect(classFromSpotsDisplay('c', '3 slots open')).toBeUndefined();
    expect(classFromSpotsDisplay('c', 'Waitlist Available')).toBeUndefined();
    expect(classFromSpotsDisplay('', '3 spots remaining')).toBeUndefined();
  });
});
