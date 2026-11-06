import { useId } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Defs, Ellipse, RadialGradient, Stop } from 'react-native-svg';

/**
 * A floodlight: soft light falling from above in the player's kit colour.
 * Sits behind hero content. Purely decorative, hidden from screen readers.
 */
export function Floodlight({
  tint,
  strength = 0.5,
  cx = 0.5,
  cy = 0,
  rx = 0.75,
  ry = 0.6,
  style,
}: {
  tint: string;
  strength?: number;
  /** Centre of the light, as a fraction of the box. */
  cx?: number;
  cy?: number;
  rx?: number;
  ry?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const id = useId().replace(/:/g, '');
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, style]} aria-hidden>
      <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
        <Defs>
          <RadialGradient id={id} cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={tint} stopOpacity={strength} />
            <Stop offset="0.45" stopColor={tint} stopOpacity={strength * 0.35} />
            <Stop offset="1" stopColor={tint} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Ellipse cx={cx * 100} cy={cy * 100} rx={rx * 100} ry={ry * 100} fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}
