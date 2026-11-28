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
  LinearGradient,
  Polygon,
  Stop,
} from "react-native-svg";

import { themed } from "@/theme/scheme";
import { color, font, motion } from "@/theme/tokens";

import { Txt } from "./ui";

const native = Platform.OS !== "web";

/* ---------- The LineUp mark ---------- */

/**
 * The L: a slanted stem and foot, like a player leaning into a run, with the
 * ball rolling off the end. Geometry shared with scripts/make-icons.py so the
 * app icon and the in-app mark match. Units: the box is 108 by 90.
 */
export const MARK = {
  box: [4, 2, 108, 90] as const,
  stem: [[37.5, 6], [61.5, 6], [32, 88], [8, 88]] as const,
  foot: [[15.9, 66], [85.9, 66], [78, 88], [8, 88]] as const,
  ring: { cx: 99, cy: 79, r: 7.5, stroke: 3.6 },
  hex: 3.4,
};

const pts = (list: readonly (readonly [number, number])[]) => list.map(([x, y]) => `${x},${y}`).join(" ");
const hexagon = (cx: number, cy: number, r: number) =>
  Array.from({ length: 6 }, (_, i) => `${(cx + r * Math.cos(rad(30 + i * 60))).toFixed(2)},${(cy + r * Math.sin(rad(30 + i * 60))).toFixed(2)}`).join(" ");

/**
 * LineUp's mark. Volt on black by default; pass `tint` for one-colour use
 * (the white app icon, cards, receipts). `size` is the height.
 */
export function LineUpMark({ size = 40, tint }: { size?: number; tint?: string }) {
  const [x0, y0, w, h] = MARK.box;
  const fill = tint ?? "url(#volt)";
  const { cx, cy, r, stroke } = MARK.ring;
  return (
    <View aria-hidden style={{ width: (size * w) / h, height: size }}>
      <Svg width="100%" height="100%" viewBox={`${x0} ${y0} ${w} ${h}`}>
        {tint ? null : (
          <Defs>
            <LinearGradient id="volt" x1="0" y1="0" x2="0.4" y2="1">
              <Stop offset="0" stopColor="#E2FF6B" />
              <Stop offset="1" stopColor="#A8E01F" />
            </LinearGradient>
          </Defs>
        )}
        <Polygon points={pts(MARK.stem)} fill={fill} />
        <Polygon points={pts(MARK.foot)} fill={fill} />
        <Circle cx={cx} cy={cy} r={r} fill="none" stroke={tint ?? "#C6F432"} strokeWidth={stroke} />
        <Polygon points={hexagon(cx, cy, MARK.hex)} fill={tint ?? "#C6F432"} />
      </Svg>
    </View>
  );
}

/** The mark and the name side by side, for the top of sign-in and receipts. */
export function Wordmark({ size = 28, tint }: { size?: number; tint?: string }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: size * 0.35 }} accessible accessibilityRole="header" accessibilityLabel="LineUp">
      <LineUpMark size={size} tint={tint} />
      <Txt style={{ fontFamily: font.bodySemi, fontSize: Math.max(size * 0.9, 1), lineHeight: size * 1.05, color: tint ?? color.ink, letterSpacing: -0.4 }}>LineUp</Txt>
    </View>
  );
}

/* ---------- The ball ---------- */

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
 * A match ball drawn from a centre panel and five edge panels: the Play tab
 * and anywhere the app means "a game". Chalk on night by default.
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
 * The opening moment. The native splash shows the L on black; this picks up
 * from the same frame, winds the mark back a touch, then flies it at you while
 * the black pulls apart to both sides to reveal the app. About 0.9 seconds,
 * once per launch. With reduced motion it simply fades.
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
    outputRange: ["0deg", "-6deg", "0deg"],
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
          <LineUpMark size={72} />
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
