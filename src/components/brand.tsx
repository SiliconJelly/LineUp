import { useEffect, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Platform,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import Svg, {
  Circle,
  ClipPath,
  Defs,
  G,
  Line,
  Polygon,
} from "react-native-svg";

import { color, motion } from "@/theme/tokens";
import { themed } from '@/theme/scheme';

const native = Platform.OS !== "web";

/* ---------- The mark ---------- */

const rad = (d: number) => (d * Math.PI) / 180;
const pentagon = (cx: number, cy: number, r: number, startDeg: number) =>
  Array.from({ length: 5 }, (_, i) => {
    const a = rad(startDeg + i * 72);
    return `${(cx + r * Math.cos(a)).toFixed(4)},${(cy + r * Math.sin(a)).toFixed(4)}`;
  }).join(" ");

/** Geometry shared with scripts/make-icons.py so the app icon and the in-app mark match. */
const CENTRE_R = 0.3;
const OUTER_D = 0.86;
const OUTER_R = 0.3;

/**
 * Turfy's mark: a match ball drawn from a centre panel and five edge panels.
 * Chalk on night by default, or any two colours.
 */
export function BallMark({
  size = 96,
  ball = color.ink,
  panel = color.bg,
}: {
  size?: number;
  ball?: string;
  panel?: string;
}) {
  const angles = [0, 1, 2, 3, 4].map((k) => -90 + k * 72);
  return (
    <View
      aria-hidden
      style={{ width: size, height: size }}
    >
      <Svg width={size} height={size} viewBox="-1 -1 2 2">
        <Defs>
          <ClipPath id="ball">
            <Circle cx={0} cy={0} r={0.98} />
          </ClipPath>
        </Defs>
        <Circle cx={0} cy={0} r={0.98} fill={ball} />
        <G clipPath="url(#ball)">
          {angles.map((a) => {
            const cx = OUTER_D * Math.cos(rad(a));
            const cy = OUTER_D * Math.sin(rad(a));
            // Seams run a little into both panels so they read as one stitched line.
            const from = CENTRE_R - 0.06;
            const to = OUTER_D - OUTER_R + 0.06;
            return (
              <G key={a}>
                <Line
                  x1={from * Math.cos(rad(a))}
                  y1={from * Math.sin(rad(a))}
                  x2={to * Math.cos(rad(a))}
                  y2={to * Math.sin(rad(a))}
                  stroke={panel}
                  strokeWidth={0.06}
                />
                <Polygon
                  points={pentagon(cx, cy, OUTER_R, a + 180)}
                  fill={panel}
                />
              </G>
            );
          })}
          <Polygon points={pentagon(0, 0, CENTRE_R, -90)} fill={panel} />
        </G>
      </Svg>
    </View>
  );
}

/* ---------- Launch ---------- */

let played = false;

/**
 * The opening moment. The native splash shows the ball on night green; this
 * picks up from the same frame, gives the ball a kick (a small wind-up, then
 * a spin as it flies at you) and pulls the night apart to both sides to reveal
 * the app. About 0.9 seconds, once per launch. With reduced motion it simply
 * fades.
 */
export function LaunchCurtain() {
  const { width } = useWindowDimensions();
  const [done, setDone] = useState(played);
  const [t] = useState(() => new Animated.Value(0));
  const [fade] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (done) return;
    played = true;
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().then((reduced) => {
      if (!alive) return;
      const anim = reduced
        ? Animated.timing(fade, {
            toValue: 0,
            duration: 220,
            useNativeDriver: native,
          })
        : Animated.timing(t, {
            toValue: 1,
            duration: motion.launch + 180,
            easing: Easing.bezier(0.6, 0, 0.2, 1),
            useNativeDriver: native,
          });
      anim.start(({ finished }) => finished && alive && setDone(true));
    });
    return () => {
      alive = false;
    };
  }, [t, fade, done]);

  if (done) return null;

  // Wind-up to 0.86, then the ball flies through the screen.
  const scale = t.interpolate({
    inputRange: [0, 0.22, 0.75, 1],
    outputRange: [1, 0.86, 5, 9],
  });
  const spin = t.interpolate({
    inputRange: [0, 0.22, 1],
    outputRange: ["0deg", "-24deg", "300deg"],
  });
  const ballOpacity = t.interpolate({
    inputRange: [0, 0.5, 0.78],
    outputRange: [1, 1, 0],
  });
  const left = t.interpolate({
    inputRange: [0, 0.35, 1],
    outputRange: [0, 0, -width / 2 - 2],
  });
  const right = t.interpolate({
    inputRange: [0, 0.35, 1],
    outputRange: [0, 0, width / 2 + 2],
  });

  return (
    <Animated.View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, styles.root, { opacity: fade }]}
      aria-hidden
    >
      <Animated.View
        style={[styles.half, { left: 0, transform: [{ translateX: left }] }]}
      />
      <Animated.View
        style={[styles.half, { right: 0, transform: [{ translateX: right }] }]}
      />
      <View style={styles.centre}>
        <Animated.View
          style={{
            opacity: ballOpacity,
            transform: [{ scale }, { rotate: spin }],
          }}
        >
          <BallMark size={96} />
        </Animated.View>
      </View>
    </Animated.View>
  );
}

const styles = themed(() => StyleSheet.create({
  root: { zIndex: 1000 },
  half: {
    position: "absolute",
    top: 0,
    bottom: 0,
    width: "50.5%",
    backgroundColor: color.bg,
  },
  centre: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
  },
}));
