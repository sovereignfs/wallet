'use client';

import { useState } from 'react';
import { MIN_PASSPHRASE_LENGTH } from '@sovereignfs/pwa/device-vault';
import { Alert, Button, DeviceVaultSetup } from '@sovereignfs/ui';
import { withCopy } from '../core/vault/bytes';
import { type Material, setUpDevice, wordsFor } from '../keyring/device-vault';
import { useDeviceStatus } from './device-status';
import styles from './Screens.module.css';
import { useWallet } from './WalletProvider';

/**
 * Making the way this device unlocks (DESIGN.md §9.3), at setup, on a new device once the suite's key has brought the root, and from Settings: **a passphrase, and this
 * device's passkey if it has one** (Face ID, a fingerprint, Windows Hello). They keep the keyring root encrypted on this device, in its device vault, so that the wallet
 * opens with no connection; the suite's key still opens everything online. The passphrase is not optional: a vault with only a passkey is lost with the device's passkeys.
 *
 * The root's bytes are in `material` only for as long as this screen is: the caller zeroes them when it is done. A way to unlock that is already here is replaced, since
 * the account has just been proved: that is how a forgotten passphrase is put right.
 */
export function UnlockMethods({
  material,
  onDone,
  doneLabel = 'Continue',
  required = false,
}: {
  material: Material;
  onDone: () => void;
  doneLabel?: string;
  /** A way to unlock is needed to go on: without one, a restart with no signal could not open the wallet. */
  required?: boolean;
}) {
  const { device } = useWallet();
  const [status, refresh] = useDeviceStatus(device);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<{ passkey: boolean; note: string | null } | null>(null);

  async function create({ passphrase, withPasskey }: { passphrase: string; withPasskey: boolean }) {
    setError(null);
    setWorking(true);
    try {
      if (await device.exists()) await device.destroy();
      // A copy, so that a lock that overwrites the caller's own bytes meanwhile cannot spoil what is kept; the copy is overwritten once it is used.
      const result = await withCopy(material.raw, (raw) =>
        setUpDevice(device, { raw, epoch: material.epoch }, { passphrase, passkey: withPasskey }),
      );
      const now = await refresh();
      setMade({
        passkey: now.passkeys.length > 0,
        note: result.passkeyError ? wordsFor(result.passkeyError) : null,
      });
    } catch (failure) {
      setError(wordsFor(failure));
    } finally {
      setWorking(false);
    }
  }

  if (made)
    return (
      <div className={styles.stack}>
        {made.note ? (
          <Alert variant="warning" heading="No passkey was added">
            {made.note} You can add one in Settings.
          </Alert>
        ) : null}
        <p className={styles.lead}>
          {made.passkey
            ? 'This device unlocks with your passkey, or your passphrase.'
            : 'This device unlocks with your passphrase.'}{' '}
          It works with no connection.
        </p>
        <div>
          <Button onClick={onDone}>{doneLabel}</Button>
        </div>
      </div>
    );

  return (
    <div className={styles.stack}>
      <DeviceVaultSetup
        appName="Wallet"
        passkeyAvailable={status?.passkeyAvailable ?? false}
        minPassphraseLength={MIN_PASSPHRASE_LENGTH}
        working={working}
        error={error}
        onCreate={(input) => void create(input)}
      />
      {required ? (
        <p className={styles.muted}>
          Without a way to unlock, this device could not open your wallet with no connection.
        </p>
      ) : (
        <div>
          <Button variant="ghost" onClick={onDone}>
            Not now
          </Button>
        </div>
      )}
    </div>
  );
}
