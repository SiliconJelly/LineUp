import { useLineUp } from '@/store/useLineUp';

import { metresFromRssi, type Command, type EventType, type MachineEvent, type MachineInfo } from './protocol';
import type { Found, Link, Radio } from './radio';

/**
 * A pretend machine for the demo and the web: found a few metres away, shows
 * your QR when told, and drops a can a couple of seconds after a vend ticket.
 * It doesn't check signatures (the phone holds no keys); the real firmware does.
 */
const nonce = () => Math.random().toString(36).slice(2, 10);

export const demoRadio: Radio = {
  kind: 'demo',
  ready: async () => 'on',
  find(machineId, onFound) {
    let alive = true;
    let t = 0;
    const tick = () => {
      if (!alive) return;
      // Someone walking about near the machine: the signal wanders between 2 and 6 metres.
      const rssi = Math.round(-72 + Math.sin(t++ / 2) * 5);
      onFound({ id: machineId, rssi, metres: metresFromRssi(rssi), handle: machineId });
    };
    const first = setTimeout(tick, 650);
    const every = setInterval(tick, 1600);
    return () => {
      alive = false;
      clearTimeout(first);
      clearInterval(every);
    };
  },
  async connect(f: Found): Promise<Link> {
    const slots = () =>
      Object.values(useLineUp.getState().shopItems)
        .filter((i) => i.machineId === f.id && i.slot)
        .map((i) => ({ s: i.slot!, n: i.stock }));
    let info: MachineInfo = { v: 1, id: f.id, fw: '1.0.0', nonce: nonce(), state: 'idle', online: true, slots: slots() };
    const infoCbs = new Set<(i: MachineInfo) => void>();
    const eventCbs = new Set<(e: MachineEvent) => void>();
    const timers: ReturnType<typeof setTimeout>[] = [];
    let seq = 0;
    const setInfo = (next: Partial<MachineInfo>) => {
      info = { ...info, ...next, slots: slots() };
      for (const cb of infoCbs) cb(info);
    };
    const emit = (t: EventType, order?: string, note?: string) => {
      const e: MachineEvent = { t, m: f.id, order, note, seq: ++seq, sig: 'demo' };
      for (const cb of eventCbs) cb(e);
    };
    await new Promise((r) => setTimeout(r, 450));
    return {
      get info() {
        return info;
      },
      async send(c: Command) {
        await new Promise((r) => setTimeout(r, 120));
        if (c.t === 'show') setInfo({ state: 'showing', order: c.order });
        else if (c.t === 'cancel') setInfo({ state: 'idle', order: undefined });
        else if (c.t === 'vend') {
          setInfo({ state: 'vending', order: c.order });
          timers.push(setTimeout(() => emit('vending', c.order), 500));
          timers.push(
            setTimeout(() => {
              emit('dispensed', c.order);
              setInfo({ state: 'idle', order: undefined, nonce: nonce() });
            }, 2600),
          );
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
        timers.forEach(clearTimeout);
        infoCbs.clear();
        eventCbs.clear();
      },
    };
  },
};
