import { type Locator, type Page, expect, test } from '@playwright/test';
import { PASSPHRASE, PASSWORD, emailFor, goTo, makeWayToUnlock, setUp, signUp } from './helpers';

/**
 * A password manager can fill a box without telling the page (AutoFill on iOS, until a box is focused). **Wallet's own boxes send what is in them,** not a copy
 * of it kept by the page, and no button waits for a box the page never heard of. The forms of sign-in, sign-up and reset are `@sovereignfs/ui`'s; what Wallet
 * relies on of them is held here and in `password-forms.test.ts`.
 *
 * **The passphrase's boxes are the design system's too** (`DeviceVaultUnlock`, `DeviceVaultSetup`), and they keep what is typed in the page's own state and keep
 * their button off until the page has heard of it, so a filled passphrase the page was not told of unlocks nothing. That is a gap in `@sovereignfs/ui`, raised in
 * `sovereign`; its test is here, marked, and the rest of these hold what Wallet's own boxes do.
 */
test.setTimeout(120_000);

/** Fills a box as a password manager can: the value is there to see, and no event says so. The prototype's setter is used because React watches the element's own. */
async function fillUnannounced(box: Locator, value: string): Promise<void> {
  await box.evaluate((element, text) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(element, text);
  }, value);
}

/** Counts the requests the page makes to an address with a method, from now on. */
function requestsTo(page: Page, method: string, path: string): () => number {
  let count = 0;
  page.on('request', (request) => {
    if (request.method() === method && new URL(request.url()).pathname === path) count += 1;
  });
  return () => count;
}

const locked = (page: Page) => page.getByRole('heading', { name: 'Your wallet is locked' });
const missing = (box: Locator) =>
  box.evaluate((element: HTMLInputElement) => element.validity.valueMissing);

/** An account with a passphrase on this device, on the cards screen. */
async function aWallet(page: Page, label: string): Promise<void> {
  await signUp(page, emailFor(label));
  await setUp(page);
  await page.getByRole('button', { name: 'See my cards' }).click();
}

test('a filled password opens the lock screen, and an empty box asks for it and sends nothing', async ({
  page,
}) => {
  await aWallet(page, 'fill-lock');
  await page.getByRole('button', { name: 'Lock the wallet' }).click();
  await page.getByRole('button', { name: 'Use my password' }).click();
  const box = page.getByLabel('Your password');
  const unlock = page.getByRole('button', { name: 'Unlock with my password' });
  const sent = requestsTo(page, 'POST', '/api/keys/confirm');

  await unlock.click({ timeout: 5_000 });
  expect(await missing(box)).toBe(true);
  expect(sent()).toBe(0);

  await fillUnannounced(box, PASSWORD);
  await unlock.click({ timeout: 5_000 });
  await expect(locked(page)).toHaveCount(0, { timeout: 30_000 });
  expect(sent()).toBe(1);
});

// Fails today: `DeviceVaultUnlock` keeps its box in React state and its Unlock button off until the state has a value (`@sovereignfs/ui` 0.111.0).
test.fixme('a filled passphrase unlocks', async ({ page }) => {
  await aWallet(page, 'fill-passphrase');
  await page.getByRole('button', { name: 'Lock the wallet' }).click();
  const box = page.getByLabel('Passphrase');
  const unlock = page.getByRole('button', { name: 'Unlock', exact: true });

  await fillUnannounced(box, PASSPHRASE);
  await unlock.click({ timeout: 5_000 });
  await expect(locked(page)).toHaveCount(0, { timeout: 30_000 });
});

test('a filled password sets the device up again, and an empty password sends nothing', async ({
  page,
}) => {
  await aWallet(page, 'fill-settings');
  await goTo(page, 'Settings');
  await page.getByRole('button', { name: 'I’ve forgotten my passphrase' }).click();
  const password = page.getByLabel('Your password');
  const go = page.getByRole('button', { name: 'Continue' });
  const sent = requestsTo(page, 'POST', '/api/keys/confirm');

  await go.click({ timeout: 5_000 });
  await expect(page.getByText('Type your password.')).toBeVisible();
  expect(sent()).toBe(0);

  await fillUnannounced(password, PASSWORD);
  await go.click({ timeout: 5_000 });
  await expect(page.getByLabel('Passphrase', { exact: true })).toBeVisible({ timeout: 30_000 });

  const next = 'another way to unlock it';
  await makeWayToUnlock(page, { passphrase: next, passkey: false });
  await page.getByRole('button', { name: 'Done' }).click();

  await page.getByRole('button', { name: 'Lock the wallet' }).click();
  await page.getByLabel('Passphrase').fill(next);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(locked(page)).toHaveCount(0, { timeout: 30_000 });
});

test('a filled password deletes the account, and an empty box sends nothing', async ({ page }) => {
  await aWallet(page, 'fill-delete');
  await goTo(page, 'Settings');
  await page.getByRole('tab', { name: 'Account' }).click();
  await page.getByRole('button', { name: 'Delete my account…' }).click();
  const dialog = page.getByRole('alertdialog').or(page.getByRole('dialog'));
  const confirm = dialog.getByRole('button', { name: 'Delete everything' });
  const sent = requestsTo(page, 'POST', '/api/account/delete');
  await dialog.getByLabel('Type delete to confirm').fill('delete');

  await confirm.click({ timeout: 5_000 });
  await expect(dialog.getByText('Type your password.')).toBeVisible();
  expect(sent()).toBe(0);

  await fillUnannounced(dialog.getByLabel('Your password'), PASSWORD);
  await confirm.click({ timeout: 5_000 });
  await expect(
    page.getByRole('heading', { name: 'Your wallet, locked in your browser' }),
  ).toBeVisible({ timeout: 20_000 });
  expect(sent()).toBe(1);
});

test('a filled password signs in', async ({ page, browser, baseURL }) => {
  const email = emailFor('fill-sign-in');
  await signUp(page, email);
  const context = await browser.newContext({ baseURL });
  const fresh = await context.newPage();
  await fresh.goto('/sign-in');
  const button = fresh.getByRole('button', { name: 'Sign in', exact: true });
  // Off until the page runs, so that waiting for it is waiting for the page.
  await expect(button).toBeEnabled();
  await fillUnannounced(fresh.getByLabel('Email'), email);
  await fillUnannounced(fresh.getByLabel('Password'), PASSWORD);
  await button.click();
  // Signing in is limited per address, and every test comes from one: told to wait, it waits, as a person would.
  // Signed in, with a recovery kit still to keep, which is shown first.
  const arrived = fresh.getByRole('heading', { name: 'Save your recovery kit' });
  const limited = fresh.getByText(/Too many (tries|attempts)/);
  await expect(limited.or(arrived)).toBeVisible({ timeout: 30_000 });
  if (await limited.isVisible()) {
    await fresh.waitForTimeout(10_500);
    await button.click();
  }
  await expect(arrived).toBeVisible({ timeout: 30_000 });
  await context.close();
});

for (const path of ['/sign-in', '/sign-up']) {
  test(`before the page runs, ${path} cannot be sent, and no password reaches the address`, async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
    const page = await context.newPage();
    await page.goto(path);
    const password = page.getByLabel('Password', { exact: true });
    await expect(page.locator('form button[type="submit"]')).toBeDisabled();
    await password.fill('typed before the page ran');
    await password.press('Enter');
    await page.waitForTimeout(1_000);
    expect(new URL(page.url()).search).toBe('');
    await context.close();
  });
}
