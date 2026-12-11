import {
  type DeviceVault,
  DeviceVaultError,
  type DeviceVaultOptions,
  type PasskeyInfo,
  deviceVault,
} from '@sovereignfs/pwa/device-vault';
import { fromBase64Url, toBase64Url } from '../core/encoding';
import { importRoot } from '../core/vault';
import { ROOT_BYTES } from '../core/vault/root';
import type { Keyring, Root } from './keyring';

/**
 * How a device unlocks the wallet (DESIGN.md §9.3): **the keyring root is kept in a device vault** (`@sovereignfs/pwa/device-vault`, the suite's RFC 0012), one for
 * each account on each device. The vault holds the root's bytes encrypted, once for each passkey (opened by the WebAuthn PRF extension's output, so Face ID, a
 * fingerprint or Windows Hello) and once for a passphrase, and needs no network and no server.
 *
 * **The vault is open only for as long as it takes to use it.** Unlocking opens it, reads the root, and shuts it again at once (`handOver`): the wallet's own lock
 * (`Keyring`, its timers, its tabs, a reload that is not a lock) decides how long the wallet stays open, and the vault's own idle and hidden locks have nothing
 * to say about that. Changing what opens it (Settings) opens it again, with the passkey or the passphrase, for the time that takes.
 *
 * The root's bytes pass through the vault's JSON as base64url text while it is open, which JavaScript cannot overwrite: that is the one place the root is more than
 * a `CryptoKey` and its brief copies, and it only happens with the vault open (DESIGN.md §9.1). The keyring gets a key that cannot be read back.
 */
export const APP_NAME = 'Wallet';

/** The record the root is kept in. */
export const ROOT_RECORD = 'keyring-root';

/** The vault of an account on this device: its own database, so that a second account on the same device has its own passphrase and passkeys. */
export const vaultAppId = (accountId: string): string => `wallet-${accountId}`;

/** The parts of a vault a test gives its own of: where it rests, its passkeys and its relying party. The page's own are used otherwise. */
export type DeviceVaultParts = Pick<DeviceVaultOptions, 'storage' | 'credentials' | 'rpId'>;

/** The device's vault for an account. It reads nothing from the page until it is used. */
export const walletDeviceVault = (accountId: string, parts: DeviceVaultParts = {}): DeviceVault =>
  deviceVault({ appId: vaultAppId(accountId), appName: APP_NAME, ...parts });

/** The root's bytes and epoch, as the suite's key opened them (or as they were just made). The caller zeroes the bytes when it has made its way to unlock. */
export interface Material {
  readonly raw: Uint8Array<ArrayBuffer>;
  readonly epoch: number;
}

interface RootRecord {
  readonly v: 1;
  readonly epoch: number;
  /** The root's 32 bytes, base64url. */
  readonly root: string;
}

const isRootRecord = (value: unknown): value is RootRecord => {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    record.v === 1 &&
    typeof record.epoch === 'number' &&
    Number.isSafeInteger(record.epoch) &&
    record.epoch >= 0 &&
    typeof record.root === 'string'
  );
};

/** Keeps the root in an open vault. */
export async function saveRoot(vault: DeviceVault, material: Material): Promise<void> {
  const record: RootRecord = { v: 1, epoch: material.epoch, root: toBase64Url(material.raw) };
  await vault.put(ROOT_RECORD, record);
}

/** The root an open vault keeps, as a key that cannot be read back; `undefined` if it keeps none. */
export async function readRoot(vault: DeviceVault): Promise<Root | undefined> {
  const record = await vault.get<unknown>(ROOT_RECORD);
  if (record === undefined) return undefined;
  if (!isRootRecord(record)) throw new DeviceVaultError('corrupt');
  const raw = fromBase64Url(record.root);
  if (!raw || raw.length !== ROOT_BYTES) throw new DeviceVaultError('corrupt');
  try {
    return { key: await importRoot(raw), epoch: record.epoch };
  } finally {
    raw.fill(0);
  }
}

/** Takes the root out of the vault the person just opened, and shuts the vault whatever happens. */
async function handOver(vault: DeviceVault, keyring: Keyring): Promise<void> {
  try {
    const root = await readRoot(vault);
    if (!root) throw new DeviceVaultError('missing');
    keyring.unlock(root);
  } finally {
    vault.lock();
  }
}

/** Unlocks the wallet with a passkey. It needs a tap: call it from a click. Throws a `DeviceVaultError` the screen puts in words (`wordsFor`). */
export async function unlockWithPasskey(vault: DeviceVault, keyring: Keyring): Promise<void> {
  await vault.unlock();
  await handOver(vault, keyring);
}

/** Unlocks the wallet with the passphrase. Throws a `DeviceVaultError` the screen puts in words (`wordsFor`). */
export async function unlockWithPassphrase(
  vault: DeviceVault,
  keyring: Keyring,
  passphrase: string,
): Promise<void> {
  await vault.unlockWithPassphrase(passphrase);
  await handOver(vault, keyring);
}

/** Opens the vault, with a passkey or the passphrase, to change what opens it (Settings). The caller shuts it when it is done. */
export async function openToChange(
  vault: DeviceVault,
  how: { passkey: true } | { passphrase: string },
): Promise<void> {
  if ('passkey' in how) await vault.unlock();
  else await vault.unlockWithPassphrase(how.passphrase);
}

export interface SetUpInput {
  readonly passphrase: string;
  /** Also make this device's passkey now, with the passphrase's, while the root is in hand. */
  readonly passkey: boolean;
}

/**
 * Makes this device's way to unlock: the vault, with the passphrase (and the first passkey if asked), and the root in it. It is shut again when this is done.
 * **If the root cannot be kept, no vault is left behind**, so that setup can be tried again. A passkey that could not be made is told back as `passkeyError`
 * and the passphrase still works: the person is offered another go in Settings.
 */
export async function setUpDevice(
  vault: DeviceVault,
  material: Material,
  input: SetUpInput,
): Promise<{ passkeyError?: DeviceVaultError }> {
  const result = await vault.create({
    passphrase: input.passphrase,
    ...(input.passkey ? { passkey: { label: 'This device' } } : {}),
  });
  try {
    await saveRoot(vault, material);
  } catch (failure) {
    await vault.destroy().catch(() => undefined);
    throw failure;
  } finally {
    vault.lock();
  }
  return result.passkeyError ? { passkeyError: result.passkeyError } : {};
}

/** Whether, and how, this device unlocks. Nothing here needs the vault open. */
export interface DeviceStatus {
  /** This device has a way to unlock the wallet. */
  readonly exists: boolean;
  readonly passkeys: readonly PasskeyInfo[];
  /** This browser and device can make and use a passkey. */
  readonly passkeyAvailable: boolean;
}

export async function deviceStatus(vault: DeviceVault): Promise<DeviceStatus> {
  const [exists, capabilities] = await Promise.all([
    vault.exists().catch(() => false),
    vault.capabilities().catch(() => ({ webauthn: false, platformAuthenticator: false })),
  ]);
  const passkeys = exists ? await vault.listPasskeys().catch(() => []) : [];
  return {
    exists,
    passkeys,
    passkeyAvailable: capabilities.webauthn && capabilities.platformAuthenticator,
  };
}

/**
 * What a failure says, in Wallet's own words (DESIGN.md §4): the package's messages talk about a "vault", which a person never meets. Anything that is not the
 * package's own error says nothing of itself.
 */
export function wordsFor(failure: unknown): string {
  if (!(failure instanceof DeviceVaultError)) return 'That did not work. Try again.';
  switch (failure.code) {
    case 'wrong-passphrase':
      return 'That passphrase is not right.';
    case 'weak-passphrase':
      return 'The passphrase is too short.';
    case 'cancelled':
      return 'The passkey was not used.';
    case 'no-passkey':
      return 'This device has no passkey for Wallet. Use your passphrase.';
    case 'no-prf':
      return 'This passkey cannot unlock Wallet. Use one kept in iCloud Keychain or Google Password Manager, or your passphrase.';
    case 'unsupported':
      return 'This browser or device cannot use a passkey here. Use your passphrase.';
    case 'unknown-passkey':
      return 'This device does not have that passkey.';
    case 'exists':
      return 'This device already has a way to unlock Wallet.';
    case 'missing':
    case 'corrupt':
      return 'What this device keeps to unlock Wallet is missing or damaged. Open Wallet with your password, then set this device up again in Settings.';
    case 'locked':
      return 'Unlock this device first.';
  }
}

/**
 * Takes this account's way to unlock off the device: signing out and erasing, and deleting the account (`leaveDevice`). With the wallet's own vault given, its
 * connection is closed first, since a database cannot be deleted while it is open; a vault made here has none.
 */
export async function eraseDevice(accountId: string, vault?: DeviceVault): Promise<void> {
  await (vault ?? walletDeviceVault(accountId)).destroy();
}
