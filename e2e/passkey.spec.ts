import { expect, test } from '@playwright/test';
import { PASSPHRASE, addCardByTyping, emailFor, goTo, setUp, signUp } from './helpers';

/**
 * Unlocking with a passkey (DESIGN.md §9.3), against Chromium's virtual authenticator with the PRF extension: set up with it, lock, and unlock by it, with
 * the network gone. The passkey for unlocking is not the one for signing in.
 */
test('a passkey unlocks the wallet, with no network', async ({ page, context }) => {
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      ctap2Version: 'ctap2_1',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      hasPrf: true,
      automaticPresenceSimulation: true,
    },
  });
  await signUp(page, emailFor('passkey'));
  await setUp(page, { passkey: true });
  await page.getByRole('button', { name: 'See my cards' }).click();
  await addCardByTyping(page, 'Passkey card', 'PK-1');

  await context.setOffline(true);
  await page.getByRole('button', { name: 'Lock the wallet' }).click();
  await expect(page.getByRole('heading', { name: 'Your wallet is locked' })).toBeVisible();
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your wallet is locked' })).toHaveCount(0, {
    timeout: 20_000,
  });
  await goTo(page, 'Cards');
  await expect(page.getByRole('link', { name: /Passkey card/ })).toBeVisible();
  await context.setOffline(false);

  // Back online, a reload keeps open what the passkey opened.
  await page.reload();
  await expect(page.getByRole('button', { name: 'Lock the wallet' })).toBeEnabled({
    timeout: 30_000,
  });
  await expect(page.getByRole('link', { name: /Passkey card/ })).toBeVisible();
});

/**
 * A passkey added later, in Settings, on a device that was set up with a passphrase alone: changing how the device unlocks asks the person to unlock it first, and each
 * change asks for the passphrase again. Then the passkey opens the wallet with no network, and the hint to add one is gone.
 */
test('a passkey added in Settings unlocks the wallet, with no network', async ({
  page,
  context,
}) => {
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      ctap2Version: 'ctap2_1',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      hasPrf: true,
      automaticPresenceSimulation: true,
    },
  });
  await signUp(page, emailFor('passkey-later'));
  await setUp(page, { passkey: false });
  await page.getByRole('button', { name: 'See my cards' }).click();
  await addCardByTyping(page, 'Later card', 'PK-2');

  // The device has a passphrase and no passkey, and the list of cards says it could have one.
  await goTo(page, 'Cards');
  await expect(page.getByText('Unlock with your face or fingerprint')).toBeVisible();
  await goTo(page, 'Settings');
  await page.getByRole('button', { name: 'Change how this device unlocks' }).click();
  await page.getByLabel('Passphrase').fill(PASSPHRASE);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();

  // Open to change: adding a passkey asks for the passphrase again.
  await page.getByRole('button', { name: 'Add a passkey' }).first().click();
  await page.getByLabel('Name').fill('This laptop');
  await page.getByLabel('Your current passphrase').fill(PASSPHRASE);
  await page.getByRole('button', { name: 'Add a passkey' }).last().click();
  await expect(page.getByRole('list', { name: 'Passkeys' })).toContainText('This laptop', {
    timeout: 30_000,
  });
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(
    page.getByText('This device unlocks with a passkey or your passphrase.'),
  ).toBeVisible();

  // Back to the cards while there is still a network (a page not yet fetched cannot be had without one), then it goes, and the passkey opens what was locked.
  await goTo(page, 'Cards');
  await expect(page.getByRole('link', { name: /Later card/ })).toBeVisible();
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Lock the wallet' }).click();
  await expect(page.getByRole('heading', { name: 'Your wallet is locked' })).toBeVisible();
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your wallet is locked' })).toHaveCount(0, {
    timeout: 20_000,
  });
  await expect(page.getByRole('link', { name: /Later card/ })).toBeVisible();
  await context.setOffline(false);
});
