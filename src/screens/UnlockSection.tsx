'use client';

import { useEffect, useRef, useState } from 'react';
import { MIN_PASSPHRASE_LENGTH } from '@sovereignfs/pwa/device-vault';
import {
  Alert,
  Button,
  DeviceVaultControl,
  DeviceVaultUnlock,
  FormField,
  Input,
} from '@sovereignfs/ui';
import { type Material, openToChange, wordsFor } from '../keyring/device-vault';
import { useKeys } from '../keys/keys';
import screens from './Screens.module.css';
import { UnlockMethods } from './UnlockMethods';
import { accountProblem } from './accountProblem';
import { useDeviceStatus } from './device-status';
import { useWallet } from './WalletProvider';

/**
 * "Unlocking this device" in Settings (DESIGN.md §9.3, §27): how this device opens the wallet with no connection, and changing it.
 *
 * - **Changing a passkey or the passphrase** needs the device's vault open, so the person unlocks it first (a passkey, or the passphrase) and each change asks them to
 *   prove it again (`DeviceVaultControl`), as the package does for every app. It is shut again when they leave this section or it locks itself.
 * - **Setting up** (there is no way to unlock yet, or the passphrase is forgotten and no passkey is left) needs the keyring root's bytes, which only the suite's key can
 *   give back: the password, or Sovereign's release (online). They are held here only while the setup is on screen, and overwritten when it ends or the wallet locks.
 */
type Mode = 'idle' | 'proving' | 'changing' | 'account' | 'setup';

export function UnlockSection() {
  const { device, openWithAccount } = useWallet();
  const keys = useKeys();
  const [status, refresh] = useDeviceStatus(device);
  const [mode, setMode] = useState<Mode>('idle');
  const [material, setMaterial] = useState<Material | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Read when Continue is pressed, since a password manager can fill the box without telling the page.
  const passwordBox = useRef<HTMLInputElement>(null);

  // The root's bytes are overwritten when this screen lets go of them, or goes with them, as it does at a lock or when the person moves on (§9.1).
  useEffect(() => () => void material?.raw.fill(0), [material]);

  // The vault shuts itself (its idle or hidden time) or is shut here: the control goes with it. Leaving the section shuts it too.
  useEffect(() => {
    const stop = device.on('locked', () => setMode((now) => (now === 'changing' ? 'idle' : now)));
    return () => {
      stop();
      device.lock();
    };
  }, [device]);

  /** Runs one thing the person asked for, with the words of a failure in `error`, and the status read again after. */
  async function run(job: () => Promise<void>) {
    setError(null);
    setWorking(true);
    try {
      await job();
      await refresh();
    } catch (failure) {
      setError(wordsFor(failure));
    } finally {
      setWorking(false);
    }
  }

  async function reveal(typed?: string) {
    setError(null);
    setWorking(true);
    try {
      const result = await openWithAccount(typed);
      if (!result.ok) {
        // `away`: the page is leaving, for Sovereign's release or the recovery kit.
        if (result.reason !== 'away') setError(accountProblem(result.reason));
        return;
      }
      setMaterial(result.material);
      setMode('setup');
    } finally {
      setWorking(false);
    }
  }

  function proceed() {
    const typed = passwordBox.current?.value ?? '';
    // No form is round the box to ask for it, so an empty one is said here, and nothing is sent.
    if (keys.kind !== 'core' && typed === '') return setError('Type your password.');
    void reveal(typed);
  }

  function stop() {
    device.lock();
    setError(null);
    setMode('idle');
  }

  if (mode === 'setup' && material)
    return (
      <UnlockMethods
        material={material}
        onDone={() => {
          material.raw.fill(0);
          setMaterial(null);
          setMode('idle');
          void refresh();
        }}
        doneLabel="Done"
      />
    );

  if (mode === 'account')
    return (
      <div className={screens.stack}>
        {error ? <Alert variant="error">{error}</Alert> : null}
        {keys.kind === 'core' ? (
          <p className={screens.muted}>
            To set up this device again, Sovereign asks you to unlock first.
          </p>
        ) : (
          <FormField
            label="Your password"
            hint="To set up this device again, prove it is you. Your password is never sent."
          >
            {(field) => (
              <Input {...field} ref={passwordBox} type="password" autoComplete="current-password" />
            )}
          </FormField>
        )}
        <div className={screens.row}>
          <Button loading={working} onClick={proceed}>
            Continue
          </Button>
          <Button variant="ghost" onClick={stop}>
            Cancel
          </Button>
        </div>
      </div>
    );

  if (status === null) return <p className={screens.muted}> </p>;

  if (!status.exists)
    return (
      <div className={screens.stack}>
        <p className={screens.muted}>
          This device has no quick way to unlock, so it needs a connection and your account each
          time.
        </p>
        <div>
          <Button variant="secondary" onClick={() => setMode('account')}>
            Set up unlocking
          </Button>
        </div>
      </div>
    );

  if (mode === 'proving')
    return (
      <div className={screens.stack}>
        <p className={screens.muted}>
          To change how this device unlocks, unlock it first. Your wallet stays as it is.
        </p>
        <DeviceVaultUnlock
          appName="Wallet"
          passkeyAvailable={status.passkeys.length > 0 && status.passkeyAvailable}
          working={working}
          error={error}
          onUnlockWithPasskey={() =>
            void run(async () => {
              await openToChange(device, { passkey: true });
              setMode('changing');
            })
          }
          onUnlockWithPassphrase={(passphrase) =>
            void run(async () => {
              await openToChange(device, { passphrase });
              setMode('changing');
            })
          }
        />
        <div>
          <Button variant="ghost" onClick={stop}>
            Cancel
          </Button>
        </div>
      </div>
    );

  if (mode === 'changing')
    return (
      <div className={screens.stack}>
        <DeviceVaultControl
          appName="Wallet"
          passkeys={status.passkeys.map((one) => ({
            id: one.credentialId,
            name: one.label,
            addedAt: one.createdAt,
            ...(one.lastUsedAt === undefined ? {} : { lastUsedAt: one.lastUsedAt }),
          }))}
          passkeyAvailable={status.passkeyAvailable}
          minPassphraseLength={MIN_PASSPHRASE_LENGTH}
          working={working}
          error={error}
          onAddPasskey={(name, proof) => void run(() => device.addPasskey(name, proof))}
          onRemovePasskey={(id, proof) => void run(() => device.removePasskey(id, proof))}
          onChangePassphrase={(next, proof) => void run(() => device.changePassphrase(next, proof))}
          onLockNow={stop}
          onErase={() =>
            void run(async () => {
              await device.destroy();
              setMode('idle');
            })
          }
        />
        <div>
          <Button variant="ghost" onClick={stop}>
            Done
          </Button>
        </div>
      </div>
    );

  return (
    <div className={screens.stack}>
      <p className={screens.muted}>
        {status.passkeys.length > 0
          ? 'This device unlocks with a passkey or your passphrase.'
          : 'This device unlocks with your passphrase.'}
      </p>
      <div className={screens.row}>
        <Button
          variant="secondary"
          onClick={() => {
            setError(null);
            setMode('proving');
          }}
        >
          Change how this device unlocks
        </Button>
        <Button variant="ghost" onClick={() => setMode('account')}>
          I’ve forgotten my passphrase
        </Button>
      </div>
    </div>
  );
}
