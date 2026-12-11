import { type DBSchema, type IDBPDatabase, deleteDB, openDB } from 'idb';
import type { MutationWire, Refusal, RowWire } from '../core/sync/protocol';

/**
 * The device's store (DESIGN.md §11.1, §29.4): IndexedDB through `idb`, **one database per account**, named for it, so that a second account on the same
 * device sees nothing of the first and signing out can delete exactly one. **Everything in it is ciphertext** (AGENTS.md): sealed shapes and bodies. The
 * keyring root is not here at all: the device vault keeps it (`src/keyring/device-vault.ts`, DESIGN.md §9.3), in a database of its own. The raw-dump test finds no
 * plaintext in it.
 *
 * - `meta`     the device's id, the sync cursor, the account's mode.
 * - `entries`  every entry's row as the server last had it: shape, key epoch, body (Synced), version. For an entry with unsent changes it is also the
 *              base the changes started from.
 * - `outbox`   the changes not yet answered, in the order they were made, with the row each started from, so that a stale one can be merged (§11.5).
 * - `refused`  changes the server refused for a reason that is not a stale version: "Couldn't sync", kept until the person retries or discards them.
 * - `local`    this device's own settings: lock timers.
 */
export interface OutboxItem {
  /** The order, assigned by the store. */
  n?: number;
  readonly mutation: MutationWire;
  /** The row this change started from (the server's, at `baseVersion`), or null for a new entry. */
  readonly base: RowWire | null;
  readonly queuedAt: number;
  /** Set when the server said this was stale and the merge waits for the wallet to be unlocked. */
  stale?: RowWire;
}

export interface RefusedItem {
  /** The entry's id. */
  readonly entryId: string;
  readonly items: readonly OutboxItem[];
  readonly code: Refusal;
  readonly at: number;
}

export interface LocalSchema extends DBSchema {
  meta: { key: string; value: unknown };
  /** Gone since version 3 (the device vault keeps the root): only the upgrade steps name it. */
  unlock: { key: string; value: unknown };
  entries: { key: string; value: RowWire };
  outbox: { key: number; value: OutboxItem; indexes: { byEntry: string } };
  refused: { key: string; value: RefusedItem };
  local: { key: string; value: unknown };
}

export type LocalDatabase = IDBPDatabase<LocalSchema>;

/**
 * The version of the stores. A change to them adds a step to `upgrade` and raises this; it never edits an earlier step (`db.test.ts` upgrades a
 * database made by each earlier version).
 */
export const LOCAL_VERSION = 3;

/** The database for an account (DESIGN.md §29.4). */
export const localName = (accountId: string): string => `wallet-${accountId}`;

export async function openLocal(
  accountId: string,
  name = localName(accountId),
  options: {
    /** Another tab is erasing this store (signing out, or deleting the account): it has been let go, and this tab has nothing more to do with it. */
    onErased?: () => void;
  } = {},
): Promise<LocalDatabase> {
  return openDB<LocalSchema>(name, LOCAL_VERSION, {
    async upgrade(db, oldVersion, _newVersion, transaction) {
      if (oldVersion < 1) {
        db.createObjectStore('meta');
        db.createObjectStore('unlock', { keyPath: 'id' });
        db.createObjectStore('entries', { keyPath: 'id' });
        const outbox = db.createObjectStore('outbox', { autoIncrement: true, keyPath: 'n' });
        outbox.createIndex('byEntry', 'mutation.entryId');
        db.createObjectStore('refused', { keyPath: 'entryId' });
        db.createObjectStore('local');
      }
      // 0.7.0 starts clean (RFC 0001): what 0.1.x held is sealed under keys that no longer exist and cannot be opened, and a wrapper holds a vault key that no
      // longer means anything. The device keeps its id and its own settings, and starts again from the server (whose old entries are gone too).
      if (oldVersion >= 1 && oldVersion < 2) {
        await Promise.all(
          (['entries', 'outbox', 'refused', 'unlock'] as const).map((store) =>
            transaction.objectStore(store).clear(),
          ),
        );
        const meta = transaction.objectStore('meta');
        for (const key of ['cursor', 'mode', 'vault', 'vaultVersion']) await meta.delete(key);
      }
      // 0.8.0: a device unlocks through a device vault (`src/keyring/device-vault.ts`), and the passkey and passcode wrappers of 0.7.x go. They hold the root under a
      // passcode of as little as six characters, which must not stay on a device that no longer asks for it; the person's entries are untouched, and the account
      // opens the wallet once more, to make the new way to unlock.
      if (oldVersion < 3) {
        if (db.objectStoreNames.contains('unlock')) db.deleteObjectStore('unlock');
        if (oldVersion >= 1) {
          const local = transaction.objectStore('local');
          for (const key of ['deviceKey', 'passcodeFailures']) await local.delete(key);
        }
      }
    },
    // **A store held open cannot be deleted:** the deletion waits for as long as the tab is open. So it is let go as soon as a deletion asks (a transaction under
    // way finishes first). A newer version asking is another matter, and is left as it was.
    blocking(_current, wanted, event) {
      if (wanted !== null) return;
      (event.target as IDBDatabase).close();
      options.onErased?.();
    },
  });
}

/** Deletes an account's database: signing out and erasing, and deleting the account. */
export async function eraseLocal(accountId: string, name = localName(accountId)): Promise<void> {
  await deleteDB(name);
}
