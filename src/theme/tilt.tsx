import { createContext, use, type ReactNode } from 'react';
import { makeMutable, useSharedValue, type SharedValue } from 'react-native-reanimated';

import { useReducedMotion } from '@/hooks/useReducedMotion';
import { useLineUp } from '@/store/useLineUp';

import { TiltFeed } from './tiltFeed';

/**
 * How far the phone leans, as two numbers from -1 to 1 that ease back to 0
 * when you hold still. The backdrop's light and the floating objects follow
 * them at different depths, which is what makes the screen feel 3D.
 *
 * Off when the phone asks for reduced motion or Settings turns motion off.
 */
export type Tilt = { x: SharedValue<number>; y: SharedValue<number>; on: boolean };

const still: Tilt = { x: makeMutable(0), y: makeMutable(0), on: false };
const TiltContext = createContext<Tilt>(still);

export const useTilt = () => use(TiltContext);

/** True when moving light and floating objects should play. */
export function useMotionOn() {
  const reduced = useReducedMotion();
  const pref = useLineUp((s) => s.motionPref);
  return pref === 'on' && !reduced;
}

export function TiltProvider({ children }: { children: ReactNode }) {
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const on = useMotionOn();
  return (
    <TiltContext value={{ x, y, on }}>
      {on ? <TiltFeed x={x} y={y} /> : null}
      {children}
    </TiltContext>
  );
}
