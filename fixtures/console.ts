// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Chain8:E2E
// SPDX-License-Identifier: Apache-2.0

// fixtures/console.ts - driving the Chain8:Admin console as an operator.
//
// The console is a Flutter web app: the DOM carries one canvas and every
// control lives in the Flutter semantics tree. Its pages are server-driven:
// the shell paints `#/{service}/{page}` and each page definition is fetched
// from the owning service (`GET /v1/admin/ui/{page}`) through the app's BFF.
//
// This module owns the console-specific mechanics the shared engine does not
// know about: the hash route grammar, the error states an SDUI page can render,
// waiting for a page title to paint, and the form driver's post-submit
// behaviour (a redirect lands on the service's list route).

import type { Page } from '@playwright/test';
import {
  click,
  texts,
  type as flutterType,
  waitForSemantics,
  waitForText,
} from '@sentin8/e2e-engine/flutter';
import { logStep } from './log.js';

/**
 * The renderer's failure strings. Each is a distinct defect:
 *  - "Unknown admin UI page"  -> the route is not in the service's dispatch
 *  - "No page definition"      -> the response had no `page` envelope
 *  - "Unknown service"         -> the console cannot resolve the BFF client
 *  - "Empty response (status"  -> the service answered non-2xx
 *  - "Unknown widget type"     -> the page carries a widget the console cannot paint
 */
const BROKEN_PAGE_RE =
  /Unknown admin UI page|No page definition|Unknown service|Empty response \(status|Unknown widget type|Failed to load|Page not found/i;

/** One console hash route (`/{service}/{page}`). */
export interface ConsoleRoute {
  /** The hash route, e.g. `/chain8-node/assets`. */
  route: string;
  /** The page title the owning service publishes for it. */
  title: string;
  /** A card heading the page renders - proves the widget payload painted. */
  card: string;
}

/**
 * Navigate the console shell to a hash route and let the page fetch.
 *
 * Uses `history.replaceState` plus a synthetic `hashchange`, NOT
 * `window.location.hash = ...`: assigning the hash fires a real
 * `popstate`/`hashchange` that Flutter's engine also handles
 * (`WidgetsBindingObserver.didPushRouteInformation` -> `Navigator.pushNamed`),
 * which pushed a SECOND console shell on top of the first - the two shells
 * raced their page fetches, and the Navigator's URL report then rewrote the
 * address bar back to the initial route. The shell's own navigation already
 * uses `replaceState` for exactly this reason; the synthetic event drives the
 * shell's `hashchange` listener without informing the engine.
 */
export async function gotoRoute(page: Page, route: string, settleMs = 1_200): Promise<void> {
  const target = route.startsWith('/') ? route : `/${route}`;
  await page.evaluate((r: string) => {
    window.history.replaceState(null, '', `#${r}`);
    window.dispatchEvent(new Event('hashchange'));
  }, target);
  await waitForSemantics(page, 15_000).catch(() => undefined);
  await page.waitForTimeout(settleMs);
}

/** Read the visible semantics text of the console, however it was laid out. */
export async function visibleText(page: Page): Promise<string> {
  const harvested = await texts(page).catch(() => [] as string[]);
  return harvested.join('\n');
}

/**
 * Wait until a page's title paints, failing on any renderer error state.
 *
 * The bar is about ERROR STATES, not data: a fresh environment legitimately
 * shows an empty-state message. What a page may never do is fail to load.
 */
export async function expectPagePaints(
  page: Page,
  spec: ConsoleRoute,
  timeoutMs = 25_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let text = '';
  let painted = false;
  while (Date.now() < deadline) {
    // The title alone is not proof: a service section's label is also rendered
    // in the sidebar (`Assets`, `Incidents`, `Reserves`). Require the shell's
    // hash to be at this route as well, so a stale page that merely shares a
    // word with the sidebar is never reported as painted.
    const hash = await page.evaluate(() => window.location.hash).catch(() => '');
    const atRoute = hash.replace(/^#/, '').split('?')[0] === spec.route;
    text = await visibleText(page);
    if (BROKEN_PAGE_RE.test(text)) {
      throw new Error(
        `${spec.route} rendered an error instead of the page:\n${text.slice(0, 600)}`,
      );
    }
    if (atRoute && text.toLowerCase().includes(spec.title.toLowerCase())) {
      painted = true;
      break;
    }
    await page.waitForTimeout(400);
  }
  if (!painted) {
    const hash = await page.evaluate(() => window.location.hash).catch(() => '');
    throw new Error(
      `${spec.route} never showed its title "${spec.title}" (shell hash: ${hash || 'none'}).\n` +
        `Page text was:\n${text.slice(0, 600)}`,
    );
  }
  // The card heading follows the title paint; allow it a little longer.
  const cardDeadline = Date.now() + 10_000;
  while (Date.now() < cardDeadline) {
    text = await visibleText(page);
    if (text.toLowerCase().includes(spec.card.toLowerCase())) return;
    await page.waitForTimeout(300);
  }
  throw new Error(
    `${spec.route} showed its title but never painted its card "${spec.card}".\n` +
      `Page text was:\n${text.slice(0, 600)}`,
  );
}

/** One field to fill in a console form. */
export interface ConsoleField {
  /** The field's semantics label, exactly as the service publishes it. */
  label: string;
  /** The value to enter. */
  value: string;
}

/**
 * Scroll a labelled control into the viewport.
 *
 * The engine's `click` reads the semantics node's `getBoundingClientRect()`
 * centre and issues a `page.mouse.click` at that viewport coordinate. A control
 * below the fold has a rect whose `y` is past the viewport height, so the
 * click lands on nothing: the control is never pressed and the action silently
 * does not happen - a form that grew past the fold (the asset register form)
 * pushed its submit button off-screen and the POST never fired.
 *
 * Only an off-screen node is scrolled: calling `scrollIntoView` on a node that
 * is already visible can re-render an open Flutter dropdown overlay and close
 * the menu it belongs to.
 */
export async function scrollIntoView(
  page: Page,
  label: string,
  exact = false,
): Promise<void> {
  await page.evaluate(
    ({ needle, isExact }) => {
      const n = needle.trim().toLowerCase();
      const els = Array.from(document.querySelectorAll('flt-semantics'));
      let button: Element | null = null;
      let leaf: Element | null = null;
      for (const el of els) {
        const raw = `${el.textContent ?? ''} ${el.getAttribute('aria-label') ?? ''}`
          .trim()
          .toLowerCase();
        if (isExact ? raw !== n : !raw.includes(n)) continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        const role = el.getAttribute('role');
        const hasChild = el.querySelector('flt-semantics') !== null;
        if (role === 'button') button = el;
        else if (!hasChild && role !== 'textbox') leaf = el;
      }
      const best = button ?? leaf;
      if (!best) return;
      const r = best.getBoundingClientRect();
      const inViewport =
        r.y >= 0 &&
        r.y + r.height <= window.innerHeight &&
        r.x >= 0 &&
        r.x + r.width <= window.innerWidth;
      if (!inViewport) best.scrollIntoView({ block: 'center', inline: 'center' });
    },
    { needle: label, isExact: exact },
  );
}

/** Fill one labelled field and tab out so Flutter's form validation runs. */
/**
 * Choose one option of a console select field.
 *
 * The SDUI renderer paints a `select` as a Flutter dropdown: clicking the
 * field's semantics node opens the menu and the option's label is a second
 * clickable node. Both clicks go through the semantics tree, exactly as a
 * person's taps would. The field is scrolled into view first, the same way the
 * submit and row-action clicks are.
 */
export async function selectField(page: Page, label: string, option: string): Promise<void> {
  await scrollIntoView(page, label, false);
  await page.waitForTimeout(100);
  await click(page, label, false, 15_000);
  await page.waitForTimeout(250);
  await click(page, option, false, 15_000);
  await page.waitForTimeout(250);
  logStep(`selected "${option}" for "${label}"`, 'console');
}

export async function fillField(page: Page, label: string, value: string): Promise<void> {
  // A field below the fold has a rect past the viewport height, so the
  // engine's force-click lands on nothing and the typing goes to whichever
  // field happened to be focused (the form's last visible one). Scroll the
  // field into view first, the same way scrollIntoView does for a button.
  await scrollIntoView(page, label, false);
  await page.waitForTimeout(100);
  await flutterType(page, label, value);
  await page.waitForTimeout(100);
  await page.keyboard.press('Tab');
  await page.waitForTimeout(50);
}

/**
 * Fill and submit a console form, then confirm the service redirected.
 *
 * A successful submit answers with an SDUI redirect, so the console navigates
 * to the service's list route. The caller names that route; the driver waits
 * for the list title to paint and returns the visible text for assertions.
 *
 * A refused submit renders the service's error message in the form (there is no
 * navigation). The caller that EXPECTS a refusal uses {@link submitExpectingRefusal}.
 */
export async function submitForm(
  page: Page,
  fields: ConsoleField[],
  submitLabel: string,
  redirectTitle: string,
  redirectTimeoutMs = 30_000,
): Promise<void> {
  for (const field of fields) {
    await fillField(page, field.label, field.value);
  }
  // Record the hash BEFORE the click: a successful submit answers with an SDUI
  // redirect and the console then navigates to the list route. The list title
  // is not proof by itself - a service section's label is also in the sidebar,
  // so matching the text alone returned before the redirect landed and the next
  // navigation raced the still-in-flight redirect. Require the hash to move.
  const beforeHash = await page.evaluate(() => window.location.hash);
  // A form route (`.../new`) redirects to its list route, so the hash MUST
  // move. A seed form embedded on the list route redirects back to that same
  // route - there the hash stays put and the painted title is the signal.
  const routeMustMove = beforeHash.replace(/^#/, '').split('?')[0].endsWith('/new');
  // Scroll the submit control into the viewport first: a click at an
  // off-screen rect lands on nothing (see scrollIntoView).
  await scrollIntoView(page, submitLabel, false);
  await click(page, submitLabel, false, 15_000);
  logStep(`submitted "${submitLabel}" (${fields.length} field(s))`, 'console');
  const deadline = Date.now() + redirectTimeoutMs;
  let text = '';
  while (Date.now() < deadline) {
    await page.waitForTimeout(400);
    text = await visibleText(page);
    if (BROKEN_PAGE_RE.test(text)) {
      throw new Error(`submit "${submitLabel}" landed on an error page:\n${text.slice(0, 600)}`);
    }
    const hash = await page.evaluate(() => window.location.hash);
    const redirected = !routeMustMove || (hash !== beforeHash && hash.length > 0);
    if (redirected && text.toLowerCase().includes(redirectTitle.toLowerCase())) {
      logStep(`submitted "${submitLabel}" -> ${hash || redirectTitle}`, 'console');
      return;
    }
  }
  throw new Error(
    `submit "${submitLabel}" did not reach "${redirectTitle}".\nPage text was:\n${text.slice(0, 600)}`,
  );
}

/**
 * Submit a console form and assert the service refuses it.
 *
 * A refused submit renders the service's error message as red text inside the
 * form and does not navigate. The caller asserts the refusal message; the hash
 * route must NOT have moved to a list route.
 */
export async function submitExpectingRefusal(
  page: Page,
  fields: ConsoleField[],
  submitLabel: string,
  refusalPattern: RegExp,
  timeoutMs = 20_000,
): Promise<string> {
  for (const field of fields) {
    await fillField(page, field.label, field.value);
  }
  await scrollIntoView(page, submitLabel, false);
  await click(page, submitLabel, false, 15_000);
  const deadline = Date.now() + timeoutMs;
  let text = '';
  while (Date.now() < deadline) {
    await page.waitForTimeout(400);
    text = await visibleText(page);
    if (refusalPattern.test(text)) {
      logStep(`refused "${submitLabel}" as expected`, 'console');
      return text;
    }
  }
  throw new Error(
    `submit "${submitLabel}" was not refused as expected (wanted ${refusalPattern}).\n` +
      `Page text was:\n${text.slice(0, 800)}`,
  );
}

/** Invoke a row action on the row carrying `rowText`. */
export async function rowAction(page: Page, actionLabel: string, rowText: string): Promise<void> {
  // The SDUI renderer puts each row in a card whose subtree carries the row's
  // text and its action buttons. Match the smallest container so the click
  // lands on THIS row's button rather than the first matching button.
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const point = await page.evaluate(
      ({ btn, near }: { btn: string; near: string }) => {
        const btnLower = btn.toLowerCase();
        const nearLower = near.toLowerCase();
        const els = Array.from(document.querySelectorAll('flt-semantics'));
        let container: Element | null = null;
        for (const el of els) {
          const t = `${el.getAttribute('aria-label') ?? ''} ${el.textContent ?? ''}`.toLowerCase();
          if (!t.includes(nearLower)) continue;
          if (!container || t.length < `${container.getAttribute('aria-label') ?? ''} ${container.textContent ?? ''}`.length) {
            container = el;
          }
        }
        const root: Element = container ?? document.body;
        for (const el of Array.from(root.querySelectorAll('flt-semantics'))) {
          const t = `${el.getAttribute('aria-label') ?? ''} ${el.textContent ?? ''}`.toLowerCase();
          if (!t.includes(btnLower)) continue;
          const r = (el as HTMLElement).getBoundingClientRect();
          if (r.width === 0 && r.height === 0) continue;
          const role = el.getAttribute('role');
          if (role === 'button' || role === 'link') {
            // A button below the fold has a rect past the viewport height, so
            // the mouse click at its centre lands on nothing. Scroll it into
            // view first, the same way scrollIntoView does for a form button.
            const inViewport =
              r.y >= 0 &&
              r.y + r.height <= window.innerHeight &&
              r.x >= 0 &&
              r.x + r.width <= window.innerWidth;
            if (!inViewport) {
              (el as HTMLElement).scrollIntoView({ block: 'center', inline: 'center' });
              const scrolled = (el as HTMLElement).getBoundingClientRect();
              return { x: scrolled.x + scrolled.width / 2, y: scrolled.y + scrolled.height / 2 };
            }
            return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
          }
        }
        return null;
      },
      { btn: actionLabel, near: rowText },
    );
    if (point) {
      // If the node was scrolled into view, let the canvas repaint before the
      // click so the coordinate matches the moved node.
      await page.waitForTimeout(120);
      await page.mouse.click(point.x, point.y);
      logStep(`row action "${actionLabel}" on "${rowText}"`, 'console');
      return;
    }
    await page.waitForTimeout(300);
  }
  throw new Error(`no "${actionLabel}" control found on the row carrying "${rowText}"`);
}

/** Wait for a value to appear on the current list page. */
export async function expectInView(page: Page, value: string, timeoutMs = 15_000): Promise<void> {
  await waitForText(page, value, timeoutMs);
}
