'use client';

import { useEffect, useState } from 'react';
import { Alert } from '@sovereignfs/ui';
import { Link } from './nav';
import { useDeviceStatus } from './device-status';
import { useEntries, useWallet } from './WalletProvider';

/**
 * What needs the person's attention, in words, at the top of the screen Wallet opens on (DESIGN.md §26.4): no quick way to unlock on this device (or a passphrase and
 * no passkey, where the device could make one), and changes the server would not take. Nothing at all when there is none of them.
 */
export function Attention() {
  const entries = useEntries();
  const { device, wallet } = useWallet();
  const [status] = useDeviceStatus(device);
  const [couldnt, setCouldnt] = useState(0);
  useEffect(() => {
    void wallet.refusedChanges().then((found) => setCouldnt(found.length));
  }, [wallet, entries]);

  return (
    <>
      {status && !status.exists ? (
        <Alert variant="info" heading="Unlock faster on this device">
          Set a passphrase, or this device needs a connection and your account after every lock.{' '}
          <Link href="/settings">Open Settings</Link>
        </Alert>
      ) : null}
      {status?.exists && status.passkeys.length === 0 && status.passkeyAvailable ? (
        <Alert variant="info" heading="Unlock with your face or fingerprint">
          This device can unlock Wallet with a passkey, with no connection.{' '}
          <Link href="/settings">Add one in Settings</Link>
        </Alert>
      ) : null}
      {couldnt > 0 ? (
        <Alert variant="warning" heading="Some changes could not be sent">
          {couldnt === 1 ? 'One change' : `${couldnt} changes`} could not be sent to the server, and
          are kept here. <Link href="/settings?tab=storage">See what</Link>
        </Alert>
      ) : null}
    </>
  );
}
