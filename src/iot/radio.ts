import type { Command, MachineEvent, MachineInfo } from './protocol';

/**
 * The phone's side of the link to a vending machine. On iOS and Android with
 * a development build, that's Bluetooth Low Energy to the machine's ESP32-S3
 * (ble.native.ts). In the offline demo and on the web it's a simulated
 * machine (demoRadio.ts), so the whole flow can be tried anywhere.
 */
export interface Found {
  id: string;
  /** Signal strength in dBm, and a rough distance from it. */
  rssi: number;
  metres: number;
  /** The radio's own handle for the device. */
  handle: string;
}

export interface Link {
  /** The machine's latest state, nonce included. */
  info: MachineInfo;
  send(c: Command): Promise<void>;
  onInfo(cb: (i: MachineInfo) => void): () => void;
  onEvent(cb: (e: MachineEvent) => void): () => void;
  close(): void;
}

export type RadioState = 'on' | 'off' | 'denied' | 'unsupported';

export interface Radio {
  kind: 'bluetooth' | 'demo' | 'none';
  /** Asks for Bluetooth permission where needed and says whether it's usable. */
  ready(): Promise<RadioState>;
  /** Listens for one machine's adverts. Calls back on every sighting until stopped. */
  find(machineId: string, onFound: (f: Found) => void): () => void;
  connect(f: Found): Promise<Link>;
}

export const noRadio: Radio = {
  kind: 'none',
  ready: async () => 'unsupported',
  find: () => () => {},
  connect: () => Promise.reject(new Error('No Bluetooth here')),
};
