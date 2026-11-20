import { useEffect } from 'react';
import type { SharedValue } from 'react-native-reanimated';

const clamp = (v: number) => Math.max(-1, Math.min(1, v));

/**
 * On the web there's rarely a gravity sensor to read, so the light follows
 * the pointer, or the phone's orientation in a mobile browser that shares it.
 * Eases towards the target a frame at a time, and stops when it gets there.
 */
export function TiltFeed({ x, y }: { x: SharedValue<number>; y: SharedValue<number> }) {
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let tx = 0;
    let ty = 0;
    let frame = 0;
    const step = () => {
      const nx = x.get() + (tx - x.get()) * 0.08;
      const ny = y.get() + (ty - y.get()) * 0.08;
      x.set(nx);
      y.set(ny);
      frame = Math.abs(tx - nx) + Math.abs(ty - ny) > 0.002 ? requestAnimationFrame(step) : 0;
    };
    const aim = (ax: number, ay: number) => {
      tx = clamp(ax);
      ty = clamp(ay);
      if (!frame) frame = requestAnimationFrame(step);
    };
    const onPointer = (e: PointerEvent) => aim((e.clientX / window.innerWidth - 0.5) * 2, (e.clientY / window.innerHeight - 0.5) * 2);
    const onLeave = () => aim(0, 0);
    let rest: { b: number; g: number } | null = null;
    const onOrient = (e: DeviceOrientationEvent) => {
      if (e.beta == null || e.gamma == null) return;
      rest ??= { b: e.beta, g: e.gamma };
      rest = { b: rest.b + (e.beta - rest.b) * 0.01, g: rest.g + (e.gamma - rest.g) * 0.01 };
      aim((e.gamma - rest.g) / 18, (e.beta - rest.b) / 18);
    };
    window.addEventListener('pointermove', onPointer);
    document.addEventListener('pointerleave', onLeave);
    window.addEventListener('deviceorientation', onOrient);
    return () => {
      window.removeEventListener('pointermove', onPointer);
      document.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('deviceorientation', onOrient);
      if (frame) cancelAnimationFrame(frame);
      x.set(0);
      y.set(0);
    };
  }, [x, y]);
  return null;
}
