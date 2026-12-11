import 'fake-indexeddb/auto';
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { databaseName } from '@sovereignfs/pwa/device-vault';
import { vaultAppId, walletDeviceVault } from '../keyring/device-vault';
import { openLocal } from './db';
import { leaveDevice, unsentChanges } from './leave';

const named = () => `leave-${randomBytes(4).toString('hex')}`;
const stored = async () => (await indexedDB.databases()).map((db) => db.name);
const change = (entryId: string) => ({ mutation: { entryId }, base: null, queuedAt: 1 }) as never;

describe('leaving a device', () => {
  it('counts the changes the server has not taken: those waiting, and those it refused', async () => {
    const db = await openLocal('acct', named());
    expect(await unsentChanges(db)).toBe(0);
    await db.add('outbox', change('e1'));
    await db.put('refused', {
      entryId: 'e2',
      items: [change('e2'), change('e2')],
      code: 'invalid',
      at: 1,
    });
    expect(await unsentChanges(db)).toBe(3);
    db.close();
  });

  it('erases the store, or keeps it when the person says to', async () => {
    const [gone, kept] = [named(), named()];
    (await openLocal('acct', gone)).close();
    (await openLocal('acct', kept)).close();
    await leaveDevice('acct', { name: gone });
    await leaveDevice('acct', { name: kept, keepData: true });
    expect(await stored()).not.toContain(gone);
    expect(await stored()).toContain(kept);
  });

  it('takes the device’s way to unlock with the store, and keeps it with a store that is kept', async () => {
    const [gone, kept] = [
      `gone-${randomBytes(4).toString('hex')}`,
      `kept-${randomBytes(4).toString('hex')}`,
    ];
    // The page's own vault is the one that is given: a database cannot be deleted while another connection to it is open, as with the store itself.
    const held = new Map<string, ReturnType<typeof walletDeviceVault>>();
    for (const account of [gone, kept]) {
      (await openLocal(account, named())).close();
      const vault = walletDeviceVault(account, { rpId: 'wallet.test' });
      await vault.create({ passphrase: 'a long passphrase for the test' });
      vault.lock();
      held.set(account, vault);
    }
    await leaveDevice(gone, { device: held.get(gone) as never });
    await leaveDevice(kept, { keepData: true, device: held.get(kept) as never });
    expect(await stored()).not.toContain(databaseName(vaultAppId(gone)));
    expect(await stored()).toContain(databaseName(vaultAppId(kept)));
    // A kept store keeps its way to unlock: the same account opens it again with no connection.
    expect(await held.get(kept)?.exists()).toBe(true);
    await held.get(kept)?.destroy();
  });
});
