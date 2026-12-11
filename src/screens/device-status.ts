'use client';

import type { DeviceVault } from '@sovereignfs/pwa/device-vault';
import { useCallback, useEffect, useState } from 'react';
import { type DeviceStatus, deviceStatus } from '../keyring/device-vault';

/**
 * Whether, and how, this device unlocks the wallet (`DeviceStatus`), read when the screen opens and again when it is asked to: `null` until it is known. Nothing here
 * opens the vault, so it works while the wallet is locked, and it reads no browser global until the page is mounted.
 */
export function useDeviceStatus(
  device: DeviceVault,
): readonly [DeviceStatus | null, () => Promise<DeviceStatus>] {
  const [status, setStatus] = useState<DeviceStatus | null>(null);

  const refresh = useCallback(async () => {
    const next = await deviceStatus(device);
    setStatus(next);
    return next;
  }, [device]);

  useEffect(() => {
    let current = true;
    void deviceStatus(device).then((next) => {
      if (current) setStatus(next);
    });
    return () => {
      current = false;
    };
  }, [device]);

  return [status, refresh] as const;
}
