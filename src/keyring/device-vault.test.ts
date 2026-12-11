import 'fake-indexeddb/auto';
import { createHmac, randomBytes } from 'node:crypto';
import {
  type DeviceVault,
  DeviceVaultError,
  type DeviceVaultErrorCode,
  type PasskeyCredentials,
  type VaultStorage,
  databaseName,
  memoryStorage,
} from '@sovereignfs/pwa/device-vault';
import { afterEach, describe, expect, it } from 'vitest';
import { deriveEntryKey, importRoot, open, seal } from '../core/vault';
import { suiteCipher } from '../keys/cipher';
import { type Channel, Keyring } from './keyring';
import {
  type Material,
  ROOT_RECORD,
  deviceStatus,
  eraseDevice,
  readRoot,
  saveRoot,
  setUpDevice,
  unlockWithPassphrase,
  unlockWithPasskey,
  vaultAppId,
  walletDeviceVault,
  wordsFor,
} from './device-vault';

const PASSPHRASE = 'a long passphrase for the test';

const keyrings: Keyring[] = [];
const vaults: DeviceVault[] = [];
afterEach(() => {
  for (const keyring of keyrings.splice(0)) keyring.close();
  for (const vault of vaults.splice(0)) vault.lock();
});

/** A keyring with no other tab to talk to, a root of known bytes, and a vault resting in memory (or in the storage given). */
function fresh(options: { credentials?: PasskeyCredentials; storage?: VaultStorage } = {}) {
  const keyring = new Keyring({
    accountId: 'acct',
    channel: null as Channel | null,
    cipher: suiteCipher,
  });
  keyrings.push(keyring);
  const vault = walletDeviceVault(`acct-${randomBytes(4).toString('hex')}`, {
    storage: options.storage ?? memoryStorage(),
    rpId: 'wallet.test',
    ...(options.credentials ? { credentials: options.credentials } : {}),
  });
  vaults.push(vault);
  const raw = new Uint8Array(randomBytes(32));
  const material: Material = { raw: new Uint8Array(raw), epoch: 3 };
  return { keyring, vault, raw, material };
}

/** What a root opens is the proof that the right bytes came back: the keyring's entry key and one made from the same bytes agree. */
async function worksAs(keyring: Keyring, raw: Uint8Array, epoch: number) {
  const mine = await deriveEntryKey(suiteCipher, await importRoot(raw), 'acct', 'e1');
  const theirs = await keyring.entryKey('e1', epoch);
  const sealed = await seal(suiteCipher, theirs, 'shape', 'acct', 'e1', epoch, { ok: true });
  expect(await open(suiteCipher, mine, 'shape', 'acct', 'e1', epoch, sealed)).toEqual({ ok: true });
}

/** A passkey provider of this test's own: each credential has a secret, and its PRF output is an HMAC of the input, as WebAuthn computes it. */
function virtualAuthenticator(prf: 'create' | 'get' | 'none' = 'create') {
  const secrets = new Map<string, Buffer>();
  const idOf = (id: BufferSource) => Buffer.from(id as Uint8Array).toString('base64url');
  const output = (id: string, salt: Uint8Array) =>
    new Uint8Array(
      createHmac('sha256', secrets.get(id) as Buffer)
        .update(Buffer.concat([Buffer.from('WebAuthn PRF\0'), salt]))
        .digest(),
    ).buffer;
  const credentials: PasskeyCredentials = {
    async create(options) {
      const id = randomBytes(16);
      const key = id.toString('base64url');
      secrets.set(key, randomBytes(32));
      const salt = (
        options?.publicKey?.extensions as { prf?: { eval?: { first: Uint8Array } } } | undefined
      )?.prf?.eval?.first;
      return {
        rawId: new Uint8Array(id).buffer,
        getClientExtensionResults: () => ({
          prf: {
            enabled: prf !== 'none',
            ...(prf === 'create' && salt ? { results: { first: output(key, salt) } } : {}),
          },
        }),
      } as unknown as Credential;
    },
    async get(options) {
      const pick = (options?.publicKey?.allowCredentials ?? []).find((c) =>
        secrets.has(idOf(c.id)),
      );
      if (!pick) return null;
      const id = idOf(pick.id);
      const salt = (
        options?.publicKey?.extensions as
          { prf?: { evalByCredential?: Record<string, { first: Uint8Array }> } } | undefined
      )?.prf?.evalByCredential?.[id]?.first;
      return {
        rawId: pick.id,
        getClientExtensionResults: () => ({
          prf: prf === 'none' || !salt ? {} : { results: { first: output(id, salt) } },
        }),
      } as unknown as Credential;
    },
  };
  return { credentials, secrets };
}

/** Everything a vault's database holds, as text, to look for what must not be there. */
async function dump(appId: string): Promise<string> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(databaseName(appId));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const parts: string[] = [];
  for (const name of ['meta', 'data']) {
    const all = await new Promise<unknown[]>((resolve, reject) => {
      const request = db.transaction(name).objectStore(name).getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    parts.push(JSON.stringify(all));
  }
  db.close();
  return parts.join('\n');
}

describe('unlocking with the passphrase', () => {
  it('gives the keyring the root that was kept, and shuts the vault again', async () => {
    const { keyring, vault, raw, material } = fresh();
    await setUpDevice(vault, material, { passphrase: PASSPHRASE, passkey: false });
    expect(vault.isUnlocked()).toBe(false);
    expect(keyring.state).toBe('locked');

    await unlockWithPassphrase(vault, keyring, PASSPHRASE);
    expect(keyring.state).toBe('unlocked');
    expect(keyring.epoch).toBe(3);
    await worksAs(keyring, raw, 3);
    // Open for as long as it took to read the root, and no longer: the wallet's own lock decides how long the wallet stays open.
    expect(vault.isUnlocked()).toBe(false);
  });

  it('refuses a wrong passphrase, says so, and opens nothing', async () => {
    const { keyring, vault, material } = fresh();
    await setUpDevice(vault, material, { passphrase: PASSPHRASE, passkey: false });
    const failure = await unlockWithPassphrase(vault, keyring, 'not the passphrase at all').catch(
      (caught: unknown) => caught,
    );
    expect(failure).toBeInstanceOf(DeviceVaultError);
    expect((failure as DeviceVaultError).code).toBe('wrong-passphrase');
    expect(wordsFor(failure)).toBe('That passphrase is not right.');
    expect(keyring.state).toBe('locked');
    expect(vault.isUnlocked()).toBe(false);
  });

  it('does not make a vault with a short passphrase', async () => {
    const { vault, material } = fresh();
    await expect(
      setUpDevice(vault, material, { passphrase: 'too short', passkey: false }),
    ).rejects.toMatchObject({ code: 'weak-passphrase' });
    expect(await vault.exists()).toBe(false);
  });

  it('keeps no copy of the root, or of the passphrase, that a dump of the device’s storage can find', async () => {
    const accountId = `dump-${randomBytes(4).toString('hex')}`;
    const vault = walletDeviceVault(accountId, { rpId: 'wallet.test' });
    vaults.push(vault);
    const { keyring, raw, material } = fresh();
    await setUpDevice(vault, material, { passphrase: PASSPHRASE, passkey: false });
    await unlockWithPassphrase(vault, keyring, PASSPHRASE);
    await worksAs(keyring, raw, 3);

    const text = await dump(vaultAppId(accountId));
    expect(text.length).toBeGreaterThan(100);
    for (const secret of [
      Buffer.from(raw).toString('hex'),
      Buffer.from(raw).toString('base64'),
      Buffer.from(raw).toString('base64url'),
      PASSPHRASE,
    ])
      expect(text).not.toContain(secret);
    await eraseDevice(accountId, vault);
  });
});

describe('unlocking with a passkey', () => {
  it('opens with the passkey’s PRF output, to the same root, and shuts the vault again', async () => {
    const { credentials } = virtualAuthenticator('create');
    const { keyring, vault, raw, material } = fresh({ credentials });
    const made = await setUpDevice(vault, material, { passphrase: PASSPHRASE, passkey: true });
    expect(made.passkeyError).toBeUndefined();
    expect((await deviceStatus(vault)).passkeys).toHaveLength(1);

    await unlockWithPasskey(vault, keyring);
    expect(keyring.state).toBe('unlocked');
    await worksAs(keyring, raw, 3);
    expect(vault.isUnlocked()).toBe(false);
  });

  it('takes the output from one more touch when the passkey reports none as it is made (Safari does)', async () => {
    const { credentials } = virtualAuthenticator('get');
    const { keyring, vault, raw, material } = fresh({ credentials });
    const made = await setUpDevice(vault, material, { passphrase: PASSPHRASE, passkey: true });
    expect(made.passkeyError).toBeUndefined();
    await unlockWithPasskey(vault, keyring);
    await worksAs(keyring, raw, 3);
  });

  it('says why a passkey with no output was not made, and the passphrase still opens the wallet', async () => {
    const { credentials } = virtualAuthenticator('none');
    const { keyring, vault, raw, material } = fresh({ credentials });
    const made = await setUpDevice(vault, material, { passphrase: PASSPHRASE, passkey: true });
    expect(made.passkeyError?.code).toBe('no-prf');
    expect(wordsFor(made.passkeyError)).toMatch(/iCloud Keychain or Google Password Manager/);
    expect((await deviceStatus(vault)).passkeys).toEqual([]);

    await expect(unlockWithPasskey(vault, keyring)).rejects.toMatchObject({ code: 'no-passkey' });
    expect(keyring.state).toBe('locked');
    await unlockWithPassphrase(vault, keyring, PASSPHRASE);
    await worksAs(keyring, raw, 3);
  });

  it('does not open with a passkey that is another’s: each credential has its own output', async () => {
    const a = virtualAuthenticator('create');
    const { keyring, vault, material } = fresh({ credentials: a.credentials });
    await setUpDevice(vault, material, { passphrase: PASSPHRASE, passkey: true });
    // The same credential id on a device that holds a different secret for it.
    const [id] = [...a.secrets.keys()];
    a.secrets.set(id as string, randomBytes(32));
    await expect(unlockWithPasskey(vault, keyring)).rejects.toBeInstanceOf(DeviceVaultError);
    expect(keyring.state).toBe('locked');
    expect(vault.isUnlocked()).toBe(false);
  });

  it('tells a passkey sheet that was closed from a fault, and opens nothing', async () => {
    const { credentials } = virtualAuthenticator('create');
    const storage = memoryStorage();
    const { keyring, vault, material } = fresh({ credentials, storage });
    await setUpDevice(vault, material, { passphrase: PASSPHRASE, passkey: true });
    // The same device, a moment later: the person closes the browser's sheet.
    const closed: PasskeyCredentials = {
      create: credentials.create.bind(credentials),
      get: () => Promise.reject(Object.assign(new Error('closed'), { name: 'NotAllowedError' })),
    };
    const again = walletDeviceVault('again', { storage, credentials: closed, rpId: 'wallet.test' });
    vaults.push(again);
    const failure = await unlockWithPasskey(again, keyring).catch((caught: unknown) => caught);
    expect((failure as DeviceVaultError).code).toBe('cancelled');
    expect(wordsFor(failure)).toBe('The passkey was not used.');
    expect(keyring.state).toBe('locked');
  });
});

describe('what is kept', () => {
  it('is a root that cannot be read back out of the key it becomes', async () => {
    const { vault, material } = fresh();
    await setUpDevice(vault, material, { passphrase: PASSPHRASE, passkey: false });
    await vault.unlockWithPassphrase(PASSPHRASE);
    const root = await readRoot(vault);
    expect(root?.epoch).toBe(3);
    expect(root?.key.extractable).toBe(false);
    await expect(crypto.subtle.exportKey('raw', root?.key as CryptoKey)).rejects.toThrow();
  });

  it('is undone when the root cannot be kept: no vault is left, so that setup can be tried again', async () => {
    const storage = memoryStorage();
    const broken: VaultStorage = {
      ...storage,
      writeRecord: () => Promise.reject(new Error('the disk is full')),
    };
    const { vault, material } = fresh({ storage: broken });
    await expect(
      setUpDevice(vault, material, { passphrase: PASSPHRASE, passkey: false }),
    ).rejects.toThrow('the disk is full');
    expect(await vault.exists()).toBe(false);
    expect(vault.isUnlocked()).toBe(false);
  });

  it('says it is missing when the vault is there and the root is not, and damaged when the record is not a root', async () => {
    const { keyring, vault, material } = fresh();
    await setUpDevice(vault, material, { passphrase: PASSPHRASE, passkey: false });
    await vault.unlockWithPassphrase(PASSPHRASE);
    await vault.delete(ROOT_RECORD);
    vault.lock();
    await expect(unlockWithPassphrase(vault, keyring, PASSPHRASE)).rejects.toMatchObject({
      code: 'missing',
    });
    expect(vault.isUnlocked()).toBe(false);

    await vault.unlockWithPassphrase(PASSPHRASE);
    await vault.put(ROOT_RECORD, { v: 1, epoch: 3, root: 'AAAA' });
    vault.lock();
    await expect(unlockWithPassphrase(vault, keyring, PASSPHRASE)).rejects.toMatchObject({
      code: 'corrupt',
    });
    expect(keyring.state).toBe('locked');
  });

  it('replaces the root when a new one is saved, and knows its epoch', async () => {
    const { keyring, vault, material } = fresh();
    await setUpDevice(vault, material, { passphrase: PASSPHRASE, passkey: false });
    const next = new Uint8Array(randomBytes(32));
    await vault.unlockWithPassphrase(PASSPHRASE);
    await saveRoot(vault, { raw: new Uint8Array(next), epoch: 4 });
    vault.lock();
    await unlockWithPassphrase(vault, keyring, PASSPHRASE);
    expect(keyring.epoch).toBe(4);
    await worksAs(keyring, next, 4);
  });
});

describe('the status of a device', () => {
  it('says there is no way to unlock before one is made, and what there is after', async () => {
    const { credentials } = virtualAuthenticator('create');
    const { vault, material } = fresh({ credentials });
    expect(await deviceStatus(vault)).toMatchObject({ exists: false, passkeys: [] });
    await setUpDevice(vault, material, { passphrase: PASSPHRASE, passkey: false });
    const status = await deviceStatus(vault);
    expect(status.exists).toBe(true);
    expect(status.passkeys).toEqual([]);
  });

  it('is told apart per account: a second account on one device has a vault of its own', async () => {
    const one = walletDeviceVault('one', { storage: memoryStorage() });
    const two = walletDeviceVault('two', { storage: memoryStorage() });
    vaults.push(one, two);
    const { material } = fresh();
    await setUpDevice(one, material, { passphrase: PASSPHRASE, passkey: false });
    expect(await one.exists()).toBe(true);
    expect(await two.exists()).toBe(false);
    expect(vaultAppId('one')).not.toBe(vaultAppId('two'));
  });
});

describe('the words of a failure', () => {
  const codes: DeviceVaultErrorCode[] = [
    'locked',
    'exists',
    'missing',
    'unsupported',
    'no-prf',
    'no-passkey',
    'cancelled',
    'wrong-passphrase',
    'weak-passphrase',
    'corrupt',
    'unknown-passkey',
  ];

  it('never say "vault", a word a person does not meet, and never carry the package’s own message', () => {
    for (const code of codes) {
      const words = wordsFor(new DeviceVaultError(code, 'a vault message with a secret'));
      expect(words).not.toMatch(/\bvault\b|\bkeys?\b|\bPRF\b|\bKEK\b/i);
      expect(words).not.toContain('a vault message');
      expect(words.length).toBeGreaterThan(10);
    }
  });

  it('say nothing of an error that is not the package’s', () => {
    expect(wordsFor(new Error('the passphrase was hunter2'))).toBe('That did not work. Try again.');
    expect(wordsFor('hunter2')).toBe('That did not work. Try again.');
  });
});

describe('taking the way to unlock off a device', () => {
  it('deletes the vault’s database, and does not mind there being none', async () => {
    const accountId = `erase-${randomBytes(4).toString('hex')}`;
    const vault = walletDeviceVault(accountId, { rpId: 'wallet.test' });
    vaults.push(vault);
    const { material } = fresh();
    await setUpDevice(vault, material, { passphrase: PASSPHRASE, passkey: false });
    const names = async () => (await indexedDB.databases()).map((db) => db.name);
    expect(await names()).toContain(databaseName(vaultAppId(accountId)));

    await eraseDevice(accountId, vault);
    expect(await names()).not.toContain(databaseName(vaultAppId(accountId)));
    await eraseDevice(accountId);
    expect(await walletDeviceVault(accountId).exists()).toBe(false);
  });
});
