import { expect, test } from '@playwright/test';
import {
  PASSPHRASE,
  PASSWORD,
  addCardByTyping,
  emailFor,
  finishSetup,
  goTo,
  keepKit,
  makeWayToUnlock,
  setUp,
  signUp,
  unlockWithPassphrase,
} from './helpers';

/**
 * The ways round a lock that is not opened the usual way (DESIGN.md §9): the recovery kit that comes before the wallet, a password asked for with no network, a
 * mistyped password for an account that has no keys yet, a passphrase that is forgotten, which the account opens the wallet past and Settings puts right, and a
 * device that never had a way to unlock.
 */
test.setTimeout(120_000);

test('the recovery kit comes before the wallet: leaving it without keeping it brings it back', async ({
  page,
}) => {
  await signUp(page, emailFor('kit-first'));
  await page.goto('/');
  await expect(page).toHaveURL(/\/keys\/kit/, { timeout: 30_000 });
  await expect(page.getByRole('heading', { name: 'Save your recovery kit' })).toBeVisible();
});

test('with no network, the password cannot open the wallet and the screen says why', async ({
  page,
  context,
}) => {
  await signUp(page, emailFor('offline-password'));
  await setUp(page);
  await page.getByRole('button', { name: 'See my cards' }).click();
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.getByRole('button', { name: 'Lock the wallet' }).click();
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Use my password' }).click();
  await page.getByLabel('Your password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Unlock with my password' }).click();
  // Not "that password is wrong": it was never checked.
  await expect(page.getByText('Wallet could not reach the server.')).toBeVisible({
    timeout: 30_000,
  });
  // The passphrase still opens it, with no network.
  await unlockWithPassphrase(page);
  await context.setOffline(false);
});

test('a page that slept, running no timer meanwhile, comes back locked', async ({ page }) => {
  // The page's clock is the test's, so that time can pass for it with no timer run, as it does on a phone in a pocket or a laptop that is closed.
  await page.clock.install();
  await signUp(page, emailFor('slept'));
  await setUp(page);
  await page.getByRole('button', { name: 'See my cards' }).click();
  const becomes = (state: 'hidden' | 'visible') =>
    page.evaluate((value) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value });
      document.dispatchEvent(new Event('visibilitychange'));
    }, state);
  const sleep = async (ms: number) =>
    page.clock.setSystemTime((await page.evaluate(() => Date.now())) + ms);
  const locked = page.getByRole('heading', { name: 'Your wallet is locked' });

  await becomes('hidden');
  await sleep(60 * 60_000);
  await becomes('visible');
  await expect(locked).toBeVisible({ timeout: 10_000 });

  // And one that slept in view, which nothing tells that it was away.
  await unlockWithPassphrase(page);
  await sleep(60 * 60_000);
  await page.clock.runFor(1_500);
  await expect(locked).toBeVisible({ timeout: 10_000 });
});

test('a forgotten passphrase does not shut the person out: the password opens the wallet, and Settings sets the device up again', async ({
  page,
}) => {
  await signUp(page, emailFor('forgot'));
  await setUp(page);
  await page.getByRole('button', { name: 'See my cards' }).click();
  await addCardByTyping(page, 'Still here', 'STILL-1');
  await page.waitForTimeout(2500);
  await page.getByRole('button', { name: 'Lock the wallet' }).click();

  // A wrong passphrase is refused, and says so.
  await page.getByLabel('Passphrase').fill('not the passphrase at all');
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(page.getByText('That passphrase is not right.')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('heading', { name: 'Your wallet is locked' })).toBeVisible();

  // The password opens the wallet; the device's way to unlock is still there, so nothing is set up again of itself.
  await page.getByRole('button', { name: 'Use my password' }).click();
  await page.getByLabel('Your password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Unlock with my password' }).click();
  await expect(page.getByRole('button', { name: 'Lock the wallet' })).toBeEnabled({
    timeout: 30_000,
  });
  await expect(page.getByRole('heading', { name: /^Welcome/ })).toHaveCount(0);

  // Settings sets the device up again, once the account is proved again, and replaces the passphrase that was forgotten.
  await goTo(page, 'Settings');
  await page.getByRole('button', { name: 'I’ve forgotten my passphrase' }).click();
  await page.getByLabel('Your password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Continue' }).click();
  const next = 'a new passphrase for this device';
  await makeWayToUnlock(page, { passphrase: next, passkey: false });
  await page.getByRole('button', { name: 'Done' }).click();

  await page.getByRole('button', { name: 'Lock the wallet' }).click();
  await page.getByLabel('Passphrase').fill(PASSPHRASE);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(page.getByText('That passphrase is not right.')).toBeVisible({ timeout: 30_000 });
  await unlockWithPassphrase(page, next);
  await goTo(page, 'Cards');
  await expect(page.getByRole('link', { name: /Still here/ })).toBeVisible({ timeout: 20_000 });
});

test('a mistyped password does not become the keys’ password, for an account that has none yet', async ({
  page,
}) => {
  // An account with a live session and no keys, as one older than 0.7.0 is after the upgrade: signed up while the vault could not be reached.
  await page.route('**/api/keys/vault**', (route) => route.abort());
  await signUp(
    page,
    emailFor('typo'),
    'Ada Lovelace',
    page.getByRole('heading', { name: 'Connect to open your wallet' }),
  );
  await page.unroute('**/api/keys/vault**');
  await page.reload();

  const keys = async () =>
    ((await (await page.request.get('/api/keys/vault')).json()) as { value: { account?: unknown } })
      .value.account;
  await expect(page.getByRole('heading', { name: 'Your wallet is locked' })).toBeVisible({
    timeout: 20_000,
  });
  await page.getByLabel('Your password').fill('correct horse batery');
  await page.getByRole('button', { name: 'Unlock with my password' }).click();
  await expect(page.getByText(/does not open your wallet/)).toBeVisible({ timeout: 30_000 });
  expect(await keys(), 'no keys are made from a typo').toBeUndefined();

  // The right one makes them, and the recovery kit comes before the wallet.
  await page.getByLabel('Your password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Unlock with my password' }).click();
  await keepKit(page);
  expect(await keys()).toBeDefined();
  await finishSetup(page, { passphrase: PASSPHRASE, passkey: false });
});

test('a device with no passkey or passphrase says so, with the mark at its size, and the password goes on to setup', async ({
  page,
}) => {
  await signUp(page, emailFor('no-way'));
  await keepKit(page);
  // Locked during setup, before a way to unlock this device was added: the password is the only way back.
  await expect(page.getByRole('heading', { name: /^Welcome/ })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Lock the wallet' }).click();
  await expect(page.getByRole('heading', { name: 'Your wallet is locked' })).toBeVisible();
  const mark = await page.getByRole('img', { name: 'Wallet' }).boundingBox();
  expect(mark?.height).toBeLessThanOrEqual(48);
  expect(mark?.width).toBeLessThanOrEqual(64);
  await expect(page.getByText(/This device has no passkey or passphrase\./)).toBeVisible();
  // The password is checked by the server, by a value made from it: the hint says only what is true.
  await expect(page.getByText(/Your password is never sent\./)).toBeVisible();
  await page.getByLabel('Your password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Unlock with my password' }).click();
  await expect(page.getByRole('heading', { name: /^Welcome/ })).toBeVisible({ timeout: 30_000 });
});
