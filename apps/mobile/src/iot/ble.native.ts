import { NativeModules, PermissionsAndroid, Platform } from 'react-native';
import type { BleManager, Device, State, Subscription } from 'react-native-ble-plx';

import { backendEnabled } from '@/backend/client';

import { demoRadio } from './demoRadio';
import { BLE, fromBase64, fromUtf8, metresFromRssi, Reassembler, toBase64, toFrames, type Command, type MachineEvent, type MachineInfo } from './protocol';
import { noRadio, type Found, type Link, type Radio, type RadioState } from './radio';

/**
 * Bluetooth Low Energy to a LineUp machine's ESP32-S3, with react-native-ble-plx.
 *
 * Needs a development build (Expo Go doesn't carry the native module). Without
 * it, the offline demo uses the pretend machine and a live build simply skips
 * Bluetooth: the machine then gets everything over its own internet.
 */
const hasNative = !!NativeModules.BlePlx;

let manager: BleManager | null = null;
function ble(): BleManager {
  if (!manager) {
    // Loaded only when the native side exists, so Expo Go never touches it.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { BleManager: Manager } = require('react-native-ble-plx') as typeof import('react-native-ble-plx');
    manager = new Manager();
  }
  return manager;
}

async function permitted(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  if (Number(Platform.Version) >= 31) {
    const r = await PermissionsAndroid.requestMultiple([PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN, PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT]);
    return Object.values(r).every((v) => v === PermissionsAndroid.RESULTS.GRANTED);
  }
  // Android 11 and older scan under the location permission.
  const r = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION);
  return r === PermissionsAndroid.RESULTS.GRANTED;
}

const bluetooth: Radio = {
  kind: 'bluetooth',

  async ready(): Promise<RadioState> {
    if (!(await permitted())) return 'denied';
    let state = await ble().state();
    if (state === 'Unknown' || state === 'Resetting') {
      // The adapter reports a moment after start-up.
      state = await new Promise((resolve) => {
        const sub = ble().onStateChange((s) => {
          if (s !== 'Unknown' && s !== 'Resetting') {
            sub.remove();
            resolve(s);
          }
        }, true);
        setTimeout(() => {
          sub.remove();
          resolve('Unknown' as State);
        }, 2500);
      });
    }
    if (state === 'PoweredOn') return 'on';
    if (state === 'Unauthorized') return 'denied';
    if (state === 'Unsupported') return 'unsupported';
    return 'off';
  },

  find(machineId, onFound) {
    let stopped = false;
    ble().startDeviceScan([BLE.service], { allowDuplicates: true }, (error, d) => {
      if (stopped || error || !d) return;
      const name = d.localName ?? d.name;
      if (name !== machineId || d.rssi == null) return;
      onFound({ id: machineId, rssi: d.rssi, metres: metresFromRssi(d.rssi, d.txPowerLevel ?? -59), handle: d.id });
    });
    return () => {
      stopped = true;
      ble().stopDeviceScan();
    };
  },

  async connect(f: Found): Promise<Link> {
    ble().stopDeviceScan();
    let d: Device = await ble().connectToDevice(f.handle, { timeout: 8000 });
    d = await d.discoverAllServicesAndCharacteristics();
    if (Platform.OS === 'android') d = await d.requestMTU(185);
    const frameSize = Math.max(20, (d.mtu ?? 23) - 3);

    const read = await d.readCharacteristicForService(BLE.service, BLE.info);
    let info = JSON.parse(fromUtf8(fromBase64(read.value ?? ''))) as MachineInfo;
    const infoCbs = new Set<(i: MachineInfo) => void>();
    const eventCbs = new Set<(e: MachineEvent) => void>();
    const subs: Subscription[] = [];

    const infoIn = new Reassembler();
    subs.push(
      d.monitorCharacteristicForService(BLE.service, BLE.info, (error, ch) => {
        if (error || !ch?.value) return;
        // Info notifications are framed like events: the slot list can outgrow one packet.
        const text = infoIn.push(fromBase64(ch.value));
        if (!text) return;
        try {
          info = JSON.parse(text) as MachineInfo;
          for (const cb of infoCbs) cb(info);
        } catch {
          // A garbled notification: the next one will do.
        }
      }),
    );
    const eventIn = new Reassembler();
    subs.push(
      d.monitorCharacteristicForService(BLE.service, BLE.event, (error, ch) => {
        if (error || !ch?.value) return;
        const text = eventIn.push(fromBase64(ch.value));
        if (!text) return;
        try {
          const e = JSON.parse(text) as MachineEvent;
          for (const cb of eventCbs) cb(e);
        } catch {
          // Ignore: the machine also reports over its own internet.
        }
      }),
    );

    return {
      get info() {
        return info;
      },
      async send(c: Command) {
        for (const frame of toFrames(JSON.stringify(c), frameSize)) {
          await d.writeCharacteristicWithResponseForService(BLE.service, BLE.command, toBase64(frame));
        }
      },
      onInfo(cb) {
        infoCbs.add(cb);
        return () => infoCbs.delete(cb);
      },
      onEvent(cb) {
        eventCbs.add(cb);
        return () => eventCbs.delete(cb);
      },
      close() {
        subs.forEach((s) => s.remove());
        infoCbs.clear();
        eventCbs.clear();
        d.cancelConnection().catch(() => {});
      },
    };
  },
};

/** Real Bluetooth in a live build that has it; the pretend machine in the demo. */
export const radio: Radio = !backendEnabled ? demoRadio : hasNative ? bluetooth : noRadio;
