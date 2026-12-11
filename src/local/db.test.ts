import 'fake-indexeddb/auto';
import { randomBytes } from 'node:crypto';
import { openDB } from 'idb';
import { describe, expect, it } from 'vitest';
import { LOCAL_VERSION, eraseLocal, openLocal } from './db';

/** A device store as 0.1.x made it (version 1): sealed entries under a vault key, a wrapper for it, and a cursor. */
async function version1(name: string) {
  const db = await openDB(name, 1, {
    upgrade(upgrading) {
      upgrading.createObjectStore('meta');
      upgrading.createObjectStore('unlock', { keyPath: 'id' });
      upgrading.createObjectStore('entries', { keyPath: 'id' });
      const outbox = upgrading.createObjectStore('outbox', { autoIncrement: true, keyPath: 'n' });
      outbox.createIndex('byEntry', 'mutation.entryId');
      upgrading.createObjectStore('refused', { keyPath: 'entryId' });
      upgrading.createObjectStore('local');
    },
  });
  await db.put('meta', 'device-id', 'deviceId');
  await db.put('meta', 41, 'cursor');
  await db.put('meta', { version: 1, header: 'age…' }, 'vault');
  await db.put('unlock', { id: 'w1', kind: 'passcode', vaultKeyId: 'AAAA' });
  await db.put('entries', { id: 'e1', wrappedKey: 'AAAA', shape: 'AAAA' });
  await db.add('outbox', { mutation: { entryId: 'e1' } });
  await db.put('refused', { entryId: 'e2' });
  await db.put('local', { idleMinutes: 15 }, 'lockTimers');
  db.close();
}

/** A device store as 0.7.x made it (version 2): sealed entries under the keyring root, its passkey and passcode wrappers, and the passcode's second layer. */
async function version2(name: string) {
  const db = await openDB(name, 2, {
    upgrade(upgrading) {
      upgrading.createObjectStore('meta');
      upgrading.createObjectStore('unlock', { keyPath: 'id' });
      upgrading.createObjectStore('entries', { keyPath: 'id' });
      const outbox = upgrading.createObjectStore('outbox', { autoIncrement: true, keyPath: 'n' });
      outbox.createIndex('byEntry', 'mutation.entryId');
      upgrading.createObjectStore('refused', { keyPath: 'entryId' });
      upgrading.createObjectStore('local');
    },
  });
  await db.put('meta', 'device-id', 'deviceId');
  await db.put('meta', 41, 'cursor');
  await db.put('unlock', { id: 'w1', kind: 'passcode', epoch: 1 });
  await db.put('unlock', { id: 'w2', kind: 'passkey', epoch: 1 });
  await db.put('entries', { id: 'e1', keyEpoch: 1, shape: 'AAAA', version: 2 });
  await db.add('outbox', { mutation: { entryId: 'e1' } });
  await db.put('local', { idleMinutes: 15 }, 'lockTimers');
  await db.put('local', 2, 'passcodeFailures');
  await db.put('local', 'a CryptoKey in a browser', 'deviceKey');
  db.close();
}

describe('the device store', () => {
  it('is at version 3', () => {
    expect(LOCAL_VERSION).toBe(3);
  });

  it('starts clean from 0.1.x’s: what it held cannot be opened and is let go, and the device keeps its id and settings', async () => {
    const name = `upgrade-${randomBytes(4).toString('hex')}`;
    await version1(name);
    const db = await openLocal('acct', name);
    expect(await db.getAll('entries')).toEqual([]);
    expect(await db.getAll('outbox')).toEqual([]);
    expect(await db.getAll('refused')).toEqual([]);
    // A wrapper of a vault key means nothing to a keyring root, so it goes: the device asks for the suite's key again. (And the store itself goes with version 3.)
    expect(db.objectStoreNames.contains('unlock')).toBe(false);
    expect(await db.get('meta', 'cursor')).toBeUndefined();
    expect(await db.get('meta', 'vault')).toBeUndefined();
    expect(await db.get('meta', 'deviceId')).toBe('device-id');
    expect(await db.get('local', 'lockTimers')).toEqual({ idleMinutes: 15 });
    db.close();
  });

  it('lets go when it is to be erased, so that a tab that has it open does not hold that up', async () => {
    const name = `erase-${randomBytes(4).toString('hex')}`;
    let told = 0;
    const held = await openLocal('acct', name, { onErased: () => (told += 1) });
    await held.put('meta', 'device-id', 'deviceId');
    // With the connection held, the deletion would wait for it, and never be made.
    await eraseLocal('acct', name);
    expect(told).toBe(1);
    expect((await indexedDB.databases()).map((db) => db.name)).not.toContain(name);
  }, 5_000);

  it('drops 0.7.x’s passkey and passcode wrappers, and what the passcode kept, and keeps the entries and the device’s settings', async () => {
    const name = `upgrade-2-${randomBytes(4).toString('hex')}`;
    await version2(name);
    const db = await openLocal('acct', name);
    // The root is kept in the device's vault now: a passcode of six characters must not stay on a device that no longer asks for it.
    expect(db.objectStoreNames.contains('unlock')).toBe(false);
    expect(await db.get('local', 'deviceKey')).toBeUndefined();
    expect(await db.get('local', 'passcodeFailures')).toBeUndefined();
    expect(await db.get('local', 'lockTimers')).toEqual({ idleMinutes: 15 });
    expect(await db.getAll('entries')).toHaveLength(1);
    expect(await db.getAll('outbox')).toHaveLength(1);
    expect(await db.get('meta', 'cursor')).toBe(41);
    expect(await db.get('meta', 'deviceId')).toBe('device-id');
    db.close();
  });

  it('has no store for wrappers when it is made new', async () => {
    const db = await openLocal('acct', `new-${randomBytes(4).toString('hex')}`);
    expect(db.objectStoreNames.contains('unlock')).toBe(false);
    expect([...db.objectStoreNames].sort()).toEqual([
      'entries',
      'local',
      'meta',
      'outbox',
      'refused',
    ]);
    db.close();
  });

  it('keeps what a store of this version holds when it is opened again', async () => {
    const name = `again-${randomBytes(4).toString('hex')}`;
    const first = await openLocal('acct', name);
    await first.put('meta', 'device-id', 'deviceId');
    await first.put('local', { idleMinutes: 5 }, 'lockTimers');
    first.close();
    const second = await openLocal('acct', name);
    expect(await second.get('meta', 'deviceId')).toBe('device-id');
    expect(await second.get('local', 'lockTimers')).toEqual({ idleMinutes: 5 });
    second.close();
  });
});
