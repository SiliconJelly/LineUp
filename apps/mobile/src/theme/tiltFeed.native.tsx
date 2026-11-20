import { SensorType, useAnimatedReaction, useAnimatedSensor, useSharedValue, type SharedValue } from 'react-native-reanimated';

const clamp = (v: number) => {
  'worklet';
  return Math.max(-1, Math.min(1, v));
};

/**
 * Reads gravity on the UI thread. What counts is how the phone moved from
 * the way you were just holding it: the resting pose is tracked slowly, so
 * the light leans when you tilt and drifts home a few seconds later.
 */
export function TiltFeed({ x, y }: { x: SharedValue<number>; y: SharedValue<number> }) {
  const g = useAnimatedSensor(SensorType.GRAVITY, { interval: 'auto' });
  const rest = useSharedValue({ x: 0, y: 0, ready: false });
  useAnimatedReaction(
    () => g.sensor.get(),
    (v) => {
      const m = Math.hypot(v.x, v.y, v.z) || 1;
      const nx = v.x / m;
      const ny = v.y / m;
      const r = rest.get();
      if (!r.ready) {
        rest.set({ x: nx, y: ny, ready: true });
        return;
      }
      rest.set({ x: r.x + (nx - r.x) * 0.008, y: r.y + (ny - r.y) * 0.008, ready: true });
      // Lean left and right moves x; tipping the top towards or away from you moves y.
      x.set(x.get() + (clamp((nx - r.x) * 3.2) - x.get()) * 0.14);
      y.set(y.get() + (clamp((ny - r.y) * 3.2) - y.get()) * 0.14);
    },
  );
  return null;
}
