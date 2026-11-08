import { useId } from 'react';
import Svg, { Circle, ClipPath, Defs, Ellipse, G, Line, LinearGradient, Path, Polygon, Rect, RadialGradient, Stop, Text as SvgText } from 'react-native-svg';

import { vivid, type Vivid } from '@/theme/tokens';

/**
 * Turfy's objects, drawn rather than photographed so they stay crisp, light
 * and themeable: a ball, a points coin, a cone, boots, kit, drinks and the
 * rest. Each is lit from the top left with a soft shadow below, so they read
 * as 3D when they float over the backdrop. Decorative: hidden from screen
 * readers, so put the meaning in text beside them.
 */
export type ArtKind =
  | 'ball'
  | 'coin'
  | 'cone'
  | 'can'
  | 'bottle'
  | 'shirt'
  | 'boot'
  | 'gloves'
  | 'bib'
  | 'pin'
  | 'shield'
  | 'whistle'
  | 'trophy'
  | 'chat'
  | 'qr'
  | 'store'
  | 'card';

const pentagon = (cx: number, cy: number, r: number, rot = -90) =>
  Array.from({ length: 5 }, (_, i) => {
    const a = ((rot + i * 72) * Math.PI) / 180;
    return `${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`;
  }).join(' ');

function Shadow({ id, y = 94, rx = 30 }: { id: string; y?: number; rx?: number }) {
  return (
    <>
      <Defs>
        <RadialGradient id={`${id}sh`} cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor="#050614" stopOpacity={0.35} />
          <Stop offset="1" stopColor="#050614" stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Ellipse cx={50} cy={y} rx={rx} ry={5} fill={`url(#${id}sh)`} />
    </>
  );
}

/** Light from the top left, dark at the far edge: makes any flat shape feel round. */
function Sheen({ id, shape }: { id: string; shape: 'circle' | 'rect'; }) {
  return (
    <Defs>
      <LinearGradient id={`${id}gl`} x1="0" y1="0" x2="1" y2="1">
        <Stop offset="0" stopColor="#FFFFFF" stopOpacity={shape === 'circle' ? 0.5 : 0.38} />
        <Stop offset="0.5" stopColor="#FFFFFF" stopOpacity={0} />
        <Stop offset="1" stopColor="#000000" stopOpacity={0.18} />
      </LinearGradient>
    </Defs>
  );
}

function Body({ kind, id, tone }: { kind: ArtKind; id: string; tone: (typeof vivid)[Vivid] }) {
  const fill = `url(#${id}f)`;
  const gloss = `url(#${id}gl)`;
  const toneGrad = (
    <Defs>
      <LinearGradient id={`${id}f`} x1="0" y1="0" x2="1" y2="1">
        <Stop offset="0" stopColor={tone.from} />
        <Stop offset="1" stopColor={tone.to} />
      </LinearGradient>
    </Defs>
  );

  switch (kind) {
    case 'ball': {
      const outer = [0, 1, 2, 3, 4].map((i) => {
        const a = ((-90 + 36 + i * 72) * Math.PI) / 180;
        return { x: 50 + 37 * Math.cos(a), y: 50 + 37 * Math.sin(a), rot: -90 + 36 + i * 72 };
      });
      return (
        <>
          <Defs>
            <RadialGradient id={`${id}b`} cx="36%" cy="30%" r="75%">
              <Stop offset="0" stopColor="#FFFFFF" />
              <Stop offset="0.55" stopColor="#E7E9F4" />
              <Stop offset="1" stopColor="#8A91B6" />
            </RadialGradient>
            <RadialGradient id={`${id}d`} cx="38%" cy="32%" r="70%">
              <Stop offset="0.6" stopColor="#0A0D1C" stopOpacity={0} />
              <Stop offset="1" stopColor="#0A0D1C" stopOpacity={0.45} />
            </RadialGradient>
            <ClipPath id={`${id}c`}>
              <Circle cx={50} cy={48} r={42} />
            </ClipPath>
          </Defs>
          <Shadow id={id} />
          <Circle cx={50} cy={48} r={42} fill={`url(#${id}b)`} />
          <G clipPath={`url(#${id}c)`}>
            {outer.map((o, i) => (
              <Line key={`l${i}`} x1={50} y1={48} x2={o.x} y2={o.y - 2} stroke="#1E2140" strokeOpacity={0.35} strokeWidth={1.6} />
            ))}
            <Polygon points={pentagon(50, 48, 12)} fill="#1E2140" />
            {outer.map((o, i) => (
              <Polygon key={i} points={pentagon(o.x, o.y - 2, 12, o.rot)} fill="#1E2140" />
            ))}
            <Circle cx={50} cy={48} r={42} fill={`url(#${id}d)`} />
          </G>
          <Ellipse cx={34} cy={27} rx={11} ry={6} fill="#FFFFFF" opacity={0.7} transform="rotate(-28 34 27)" />
        </>
      );
    }
    case 'coin':
      return (
        <>
          <Defs>
            <LinearGradient id={`${id}r`} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor="#FFE9A8" />
              <Stop offset="1" stopColor="#E08A00" />
            </LinearGradient>
            <LinearGradient id={`${id}i`} x1="1" y1="1" x2="0" y2="0">
              <Stop offset="0" stopColor="#FFE08A" />
              <Stop offset="1" stopColor="#F5A200" />
            </LinearGradient>
          </Defs>
          <Shadow id={id} rx={26} />
          <Ellipse cx={52} cy={52} rx={38} ry={40} fill="#B86E00" />
          <Ellipse cx={50} cy={48} rx={38} ry={40} fill={`url(#${id}r)`} />
          <Ellipse cx={50} cy={48} rx={29} ry={31} fill={`url(#${id}i)`} />
          <SvgText x={50} y={62} fontSize={40} fontWeight="800" fill="#8A5200" textAnchor="middle">
            P
          </SvgText>
          <Path d="M22 36 Q30 16 52 12" stroke="#FFFFFF" strokeOpacity={0.75} strokeWidth={4} strokeLinecap="round" fill="none" />
        </>
      );
    case 'cone':
      return (
        <>
          <Defs>
            <LinearGradient id={`${id}f`} x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0" stopColor="#FFB067" />
              <Stop offset="0.6" stopColor="#F2600C" />
              <Stop offset="1" stopColor="#B83F00" />
            </LinearGradient>
          </Defs>
          <Shadow id={id} y={93} rx={34} />
          <Rect x={14} y={80} width={72} height={10} rx={4} fill="#9A3412" />
          <Polygon points="50,8 78,82 22,82" fill={fill} />
          <Polygon points="40.9,32 59.1,32 62.5,41 37.5,41" fill="#FFFFFF" />
          <Polygon points="33.3,52 66.7,52 70.1,61 29.9,61" fill="#FFFFFF" />
          <Polygon points="50,8 36,82 22,82" fill="#FFFFFF" opacity={0.18} />
        </>
      );
    case 'can':
      return (
        <>
          <Defs>
            <LinearGradient id={`${id}f`} x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0" stopColor={tone.to} />
              <Stop offset="0.35" stopColor={tone.from} />
              <Stop offset="1" stopColor={tone.to} />
            </LinearGradient>
            <LinearGradient id={`${id}m`} x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0" stopColor="#9AA0BF" />
              <Stop offset="0.4" stopColor="#F4F5FA" />
              <Stop offset="1" stopColor="#8A90B0" />
            </LinearGradient>
          </Defs>
          <Shadow id={id} rx={24} />
          <Rect x={28} y={14} width={44} height={76} rx={9} fill={fill} />
          <Rect x={28} y={14} width={44} height={9} rx={4} fill={`url(#${id}m)`} />
          <Rect x={28} y={82} width={44} height={8} rx={4} fill={`url(#${id}m)`} />
          <Ellipse cx={50} cy={15} rx={20} ry={3.5} fill="#D7DAE8" />
          <Rect x={44} y={11} width={12} height={4} rx={2} fill="#A7ACC6" />
          <Path d="M54 34 L40 56 L50 56 L45 72 L61 48 L51 48 Z" fill="#FFFFFF" />
          <Rect x={33} y={24} width={5} height={56} rx={2.5} fill="#FFFFFF" opacity={0.3} />
        </>
      );
    case 'bottle':
      return (
        <>
          <Defs>
            <LinearGradient id={`${id}f`} x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0" stopColor={tone.to} stopOpacity={0.95} />
              <Stop offset="0.4" stopColor={tone.from} stopOpacity={0.9} />
              <Stop offset="1" stopColor={tone.to} stopOpacity={0.95} />
            </LinearGradient>
          </Defs>
          <Shadow id={id} rx={22} />
          <Rect x={42} y={6} width={16} height={9} rx={3} fill="#FFFFFF" />
          <Rect x={42} y={6} width={16} height={9} rx={3} fill={tone.to} opacity={0.5} />
          <Path d="M42 15 L58 15 L58 22 Q70 28 70 40 L70 84 Q70 90 64 90 L36 90 Q30 90 30 84 L30 40 Q30 28 42 22 Z" fill={fill} />
          <Rect x={30} y={48} width={40} height={20} fill="#FFFFFF" opacity={0.85} />
          <Path d="M44 54 L56 54 M44 60 L52 60" stroke={tone.to} strokeWidth={3} strokeLinecap="round" />
          <Rect x={35} y={30} width={4} height={52} rx={2} fill="#FFFFFF" opacity={0.35} />
        </>
      );
    case 'shirt':
      return (
        <>
          {toneGrad}
          <Shadow id={id} />
          <Path d="M30 16 L42 10 Q50 18 58 10 L70 16 L88 32 L77 46 L70 41 L70 88 Q70 90 68 90 L32 90 Q30 90 30 88 L30 41 L23 46 L12 32 Z" fill={fill} />
          <Path d="M42 10 Q50 18 58 10" stroke="#FFFFFF" strokeWidth={3} fill="none" />
          <SvgText x={50} y={66} fontSize={26} fontWeight="800" fill="#FFFFFF" textAnchor="middle" opacity={0.95}>
            10
          </SvgText>
          <Path d="M30 16 L12 32 L23 46 L30 41 Z" fill="#000000" opacity={0.12} />
          <Path d="M30 16 L42 10 Q50 18 58 10 L46 30 Z" fill={gloss} />
        </>
      );
    case 'boot':
      return (
        <>
          {toneGrad}
          <Shadow id={id} y={90} rx={38} />
          <Path d="M10 66 Q8 50 22 46 L40 42 Q44 22 58 20 L66 22 Q68 44 82 52 Q94 58 92 70 L90 74 L14 74 Q10 72 10 66 Z" fill={fill} />
          <Path d="M10 70 L92 70 L90 78 L14 78 Q10 76 10 70 Z" fill="#15132B" />
          {[20, 34, 52, 66, 80].map((x) => (
            <Rect key={x} x={x} y={77} width={6} height={6} rx={1.5} fill="#15132B" />
          ))}
          <Path d="M46 34 L58 40 M44 41 L57 47 M43 48 L55 53" stroke="#FFFFFF" strokeWidth={2.6} strokeLinecap="round" />
          <Path d="M22 52 Q50 46 86 58" stroke="#FFFFFF" strokeOpacity={0.55} strokeWidth={3} fill="none" strokeLinecap="round" />
        </>
      );
    case 'gloves':
      return (
        <>
          {toneGrad}
          <Shadow id={id} rx={26} />
          <Path d="M30 88 L30 50 Q30 42 37 42 L37 24 Q37 17 43 17 Q49 17 49 24 L49 20 Q49 13 55 13 Q61 13 61 20 L61 25 Q61 18 67 18 Q73 18 73 26 L73 62 Q73 80 62 88 Z" fill={fill} />
          <Ellipse cx={25} cy={58} rx={8} ry={14} fill={tone.to} transform="rotate(-20 25 58)" />
          <Rect x={30} y={78} width={34} height={12} rx={3} fill="#FFFFFF" opacity={0.9} />
          <Path d="M49 24 L49 46 M61 24 L61 46" stroke="#000000" strokeOpacity={0.15} strokeWidth={2} />
          <Path d="M37 24 Q37 17 43 17 L41 40 Z" fill="#FFFFFF" opacity={0.25} />
        </>
      );
    case 'bib':
      return (
        <>
          {toneGrad}
          <Shadow id={id} />
          <Path d="M33 12 L44 12 Q50 24 56 12 L67 12 L74 30 L72 88 L28 88 L26 30 Z" fill={fill} />
          {[38, 50, 62, 74].map((y) => (
            <Line key={y} x1={28} y1={y} x2={72} y2={y} stroke="#FFFFFF" strokeOpacity={0.22} strokeWidth={2} />
          ))}
          <Rect x={38} y={44} width={24} height={20} rx={3} fill="#FFFFFF" opacity={0.85} />
          <SvgText x={50} y={60} fontSize={16} fontWeight="800" fill={tone.to} textAnchor="middle">
            7
          </SvgText>
        </>
      );
    case 'pin':
      return (
        <>
          {toneGrad}
          <Shadow id={id} y={95} rx={16} />
          <Path d="M50 92 C50 92 18 60 18 38 A32 32 0 1 1 82 38 C82 60 50 92 50 92 Z" fill={fill} />
          <Circle cx={50} cy={38} r={17} fill="#FFFFFF" />
          <Polygon points={pentagon(50, 38, 6)} fill={tone.to} />
          <Path d="M26 26 Q34 10 52 8" stroke="#FFFFFF" strokeOpacity={0.5} strokeWidth={4} strokeLinecap="round" fill="none" />
        </>
      );
    case 'shield':
      return (
        <>
          {toneGrad}
          <Shadow id={id} rx={24} />
          <Path d="M50 6 L84 18 V44 Q84 72 50 90 Q16 72 16 44 V18 Z" fill={fill} />
          <Path d="M50 6 L84 18 V44 Q84 72 50 90 Z" fill="#000000" opacity={0.12} />
          <Path d="M34 46 L46 58 L68 34" stroke="#FFFFFF" strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </>
      );
    case 'whistle':
      return (
        <>
          <Defs>
            <LinearGradient id={`${id}f`} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor="#FFFFFF" />
              <Stop offset="1" stopColor="#8A90B0" />
            </LinearGradient>
          </Defs>
          <Shadow id={id} rx={30} />
          <Rect x={46} y={34} width={44} height={18} rx={6} fill={fill} />
          <Circle cx={40} cy={58} r={27} fill={fill} />
          <Circle cx={40} cy={58} r={10} fill="#4E4B6B" />
          <Circle cx={18} cy={34} r={7} fill="none" stroke={tone.from} strokeWidth={4} />
          <Path d="M24 40 L30 46" stroke={tone.from} strokeWidth={4} strokeLinecap="round" />
          <Path d="M22 50 Q26 36 40 32" stroke="#FFFFFF" strokeWidth={4} strokeLinecap="round" fill="none" opacity={0.8} />
        </>
      );
    case 'trophy':
      return (
        <>
          <Defs>
            <LinearGradient id={`${id}f`} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor="#FFE9A8" />
              <Stop offset="1" stopColor="#D08700" />
            </LinearGradient>
          </Defs>
          <Shadow id={id} rx={26} />
          <Path d="M26 14 H74 V36 Q74 58 50 62 Q26 58 26 36 Z" fill={fill} />
          <Path d="M26 20 H14 Q12 40 30 44 M74 20 H86 Q88 40 70 44" stroke="#E0A100" strokeWidth={5} fill="none" />
          <Rect x={44} y={60} width={12} height={14} fill="#D08700" />
          <Rect x={30} y={74} width={40} height={12} rx={3} fill={tone.to} />
          <Path d="M34 20 Q34 44 48 54" stroke="#FFFFFF" strokeOpacity={0.6} strokeWidth={4} fill="none" strokeLinecap="round" />
        </>
      );
    case 'chat':
      return (
        <>
          {toneGrad}
          <Shadow id={id} rx={28} />
          <Path d="M14 22 Q14 12 24 12 H76 Q86 12 86 22 V58 Q86 68 76 68 H40 L24 84 V68 Q14 68 14 58 Z" fill={fill} />
          {[32, 50, 68].map((x) => (
            <Circle key={x} cx={x} cy={40} r={6} fill="#FFFFFF" />
          ))}
          <Path d="M20 26 Q22 16 34 16" stroke="#FFFFFF" strokeOpacity={0.5} strokeWidth={4} strokeLinecap="round" fill="none" />
        </>
      );
    case 'qr':
      return (
        <>
          {toneGrad}
          <Shadow id={id} rx={30} />
          <Rect x={12} y={8} width={76} height={80} rx={14} fill={fill} />
          <Rect x={22} y={18} width={56} height={56} rx={6} fill="#FFFFFF" />
          {[
            [26, 22],
            [56, 22],
            [26, 52],
          ].map(([x, y]) => (
            <G key={`${x}${y}`}>
              <Rect x={x} y={y} width={18} height={18} rx={3} fill={tone.to} />
              <Rect x={x + 5} y={y + 5} width={8} height={8} rx={1.5} fill="#FFFFFF" />
            </G>
          ))}
          {[
            [50, 48],
            [58, 56],
            [66, 50],
            [52, 64],
            [68, 64],
            [60, 44],
          ].map(([x, y]) => (
            <Rect key={`${x}-${y}`} x={x} y={y} width={6} height={6} rx={1} fill={tone.to} />
          ))}
          <Rect x={38} y={78} width={24} height={4} rx={2} fill="#FFFFFF" opacity={0.7} />
        </>
      );
    case 'store':
      return (
        <>
          {toneGrad}
          <Shadow id={id} rx={36} />
          <Rect x={16} y={40} width={68} height={48} rx={6} fill={fill} />
          <Path d="M12 40 L20 16 H80 L88 40 Z" fill="#FFFFFF" />
          {[0, 1, 2, 3].map((i) => (
            <Path key={i} d={`M${20 + i * 15} 16 L${12 + i * 19} 40 H${31 + i * 19} L${35 + i * 15} 16 Z`} fill={tone.to} opacity={i % 2 ? 0 : 1} />
          ))}
          <Rect x={42} y={58} width={16} height={30} rx={2} fill="#FFFFFF" opacity={0.9} />
          <Rect x={24} y={52} width={12} height={12} rx={2} fill="#FFFFFF" opacity={0.7} />
          <Rect x={64} y={52} width={12} height={12} rx={2} fill="#FFFFFF" opacity={0.7} />
        </>
      );
    case 'card':
      return (
        <>
          {toneGrad}
          <Shadow id={id} rx={26} />
          <Path d="M24 8 H76 Q82 8 82 14 V76 L50 92 L18 76 V14 Q18 8 24 8 Z" fill={fill} />
          <Circle cx={50} cy={40} r={14} fill="#FFFFFF" opacity={0.9} />
          <Rect x={30} y={60} width={40} height={6} rx={3} fill="#FFFFFF" opacity={0.85} />
          <Rect x={36} y={70} width={28} height={4} rx={2} fill="#FFFFFF" opacity={0.6} />
          <SvgText x={30} y={26} fontSize={14} fontWeight="800" fill="#FFFFFF">
            88
          </SvgText>
        </>
      );
  }
}

export function Art({ kind, size = 64, tone = 'violet' }: { kind: ArtKind; size?: number; tone?: Vivid }) {
  const id = `a${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const glossy = kind !== 'ball' && kind !== 'coin' && kind !== 'whistle';
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" aria-hidden pointerEvents="none">
      {glossy ? <Sheen id={id} shape="rect" /> : null}
      <Body kind={kind} id={id} tone={vivid[tone]} />
    </Svg>
  );
}
