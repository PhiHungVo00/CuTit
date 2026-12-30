/**
 * Bộ icon SVG nhiều màu của Bé Cu Tít vẽ lại bằng `react-native-svg`
 * với đúng path từ:
 * - `apps/host-shell/index.html` (cu-book, cu-repeat, cu-chat, cu-people, cu-user)
 * - `packages/ui/src/cu/sprite.ts` (cu-flag, cu-sun, cu-checkmark, cu-stamp, cu-play,
 *   cu-train-flag, cu-lotus-prop, cu-home-scene, cu-village-prop, cu-market-prop, cu-river-prop)
 * - `packages/ui/src/cu/CuSprite.tsx` (cu-back)
 */
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';

export type CuIconId =
  | 'book'
  | 'repeat'
  | 'chat'
  | 'people'
  | 'user'
  | 'flag'
  | 'sun'
  | 'checkmark'
  | 'train-flag'
  | 'stamp'
  | 'mic'
  | 'camera'
  | 'gear'
  | 'clock'
  | 'lock'
  | 'play'
  | 'back'
  | 'chevron-down'
  | 'dots'
  | 'lotus-prop'
  | 'village-prop'
  | 'market-prop'
  | 'river-prop'
  | 'home-scene';

export interface CuIconProps {
  id: CuIconId;
  size?: number;
  width?: number;
  height?: number;
  color?: string;
}

const DEFAULT_STROKE = '#67565e';
const DEFAULT_STROKE_WIDTH = 1.7;

function VillagePropPaths() {
  return (
    <>
      <Path
        d="M6 70c19-4 55-4 85 0"
        fill="none"
        stroke="#c9d8c9"
        strokeWidth={2.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M21 34h56v30a5 5 0 0 1-5 5H26a5 5 0 0 1-5-5z"
        fill="#fff2d9"
        stroke="#67565e"
        strokeWidth={2.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M12 36Q22 31 34 17q4-5 9-5h15q5 0 9 5 10 13 20 17 4 4-1 7H16q-5-1-4-5z"
        fill="#eda9a0"
        stroke="#67565e"
        strokeWidth={2.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M34 39l10-19m10 0 10 19m-42-6h56"
        fill="none"
        stroke="#9b6867"
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M43 67V49q0-4 4-4h7q4 0 4 4v18"
        fill="#badbca"
        stroke="#67565e"
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M28 48h7v7h-7m47 7q-4-6 1-10 7 0 9 7 4-4 8-1 2 4-2 8"
        fill="#cbe1bd"
        stroke="#67565e"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  );
}

export function CuIcon({
  id,
  size = 24,
  width,
  height,
  color = DEFAULT_STROKE,
}: CuIconProps) {
  const w = width ?? size;
  const h = height ?? size;

  switch (id) {
    case 'book':
      return (
        <Svg width={w} height={h} viewBox="0 0 24 24">
          <Path
            d="M12 7c-2-2-5-2-8-2l-.8 13c3-.7 6-.4 8.8 1.5 2.8-1.9 5.8-2.2 8.8-1.5L20 5c-3 0-6 0-8 2Z"
            fill="#bfdecd"
            stroke="#67565e"
            strokeWidth={DEFAULT_STROKE_WIDTH}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Path
            d="M12 7v11m-5-7 2 .2m6 0 2-.2m-10 3.5 2 .2"
            fill="none"
            stroke="#67565e"
            strokeWidth={DEFAULT_STROKE_WIDTH}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Circle cx={19} cy={5} r={2} fill="#ffdb72" />
        </Svg>
      );

    case 'repeat':
      return (
        <Svg width={w} height={h} viewBox="0 0 24 24">
          <Rect
            x={3}
            y={3}
            width={18}
            height={18}
            rx={7}
            fill="#e0d5ed"
            stroke="#67565e"
            strokeWidth={DEFAULT_STROKE_WIDTH}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Path
            d="M8 9.2c2.2-3.5 7.4-2.7 8.7.5l.8-2.2m-.8 2.2-2.4-.1m1.7 5.2c-2.2 3.5-7.4 2.7-8.7-.5L6.5 17m.8-2.2 2.4.1"
            fill="none"
            stroke="#67565e"
            strokeWidth={DEFAULT_STROKE_WIDTH}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      );

    case 'chat':
      return (
        <Svg width={w} height={h} viewBox="0 0 24 24">
          <Path
            d="M5 16c-1.7-1.2-2-3.1-2-5.1C3 6.7 6.7 4 12 4s9 2.7 9 6.9c0 4.2-3.5 7.1-9 7.1H8l-4 2z"
            fill="#f6dfaa"
            stroke="#67565e"
            strokeWidth={DEFAULT_STROKE_WIDTH}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Circle cx={8.3} cy={11.2} r={1} fill="#705050" />
          <Circle cx={15.7} cy={11.2} r={1} fill="#705050" />
          <Path
            d="M10.4 13q1.6 2 3.2 0"
            fill="none"
            stroke="#67565e"
            strokeWidth={DEFAULT_STROKE_WIDTH}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      );

    case 'people':
      return (
        <Svg width={w} height={h} viewBox="0 0 24 24">
          <Path
            d="M9 13q-6 0-6 5c0 4 12 4 12 0q0-5-6-5Zm7 0c4 0 5 2.5 5 5.5 0 1.8-3 2.2-5 1.4"
            fill="#c4dce3"
            stroke="#67565e"
            strokeWidth={DEFAULT_STROKE_WIDTH}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Circle
            cx={8.5}
            cy={8}
            r={3.4}
            fill="#ead2c5"
            stroke="#67565e"
            strokeWidth={DEFAULT_STROKE_WIDTH}
          />
          <Circle
            cx={16.5}
            cy={8.8}
            r={2.9}
            fill="#ead9b9"
            stroke="#67565e"
            strokeWidth={DEFAULT_STROKE_WIDTH}
          />
        </Svg>
      );

    case 'user':
      return (
        <Svg width={w} height={h} viewBox="0 0 24 24">
          <Circle
            cx={12}
            cy={12}
            r={9.5}
            fill="#efdde6"
            stroke="#67565e"
            strokeWidth={DEFAULT_STROKE_WIDTH}
          />
          <Path
            d="M6 19q0-5 6-5t6 5m-9-8q-2-1 .1-4.5 2-3 5.8-1 3 2 1.7 5.2"
            fill="#b18ae9"
            stroke="#67565e"
            strokeWidth={DEFAULT_STROKE_WIDTH}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Circle
            cx={12}
            cy={10}
            r={3.6}
            fill="#ffdfb9"
            stroke="#67565e"
            strokeWidth={DEFAULT_STROKE_WIDTH}
          />
          <Path
            d="M11 11q1 1 2 0"
            fill="none"
            stroke="#67565e"
            strokeWidth={DEFAULT_STROKE_WIDTH}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      );

    case 'flag':
      return (
        <Svg width={w} height={h} viewBox="0 0 24 24">
          <Path
            d="M12 3c2 4 6 4 6 9 0 3-2 6-6 6s-6-2-6-5c0-3 2-5 4-7l.5 4c1.2-2 2-3.5 1.5-7Z"
            fill="#efb19c"
            stroke="#67565e"
            strokeWidth={DEFAULT_STROKE_WIDTH}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Path d="M11 19c-3-2-1-5 1-6 2 2 3 5 0 6" fill="#ffe189" />
          <Path
            d="M5 21h14"
            fill="none"
            stroke="#67565e"
            strokeWidth={DEFAULT_STROKE_WIDTH}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      );

    case 'sun':
      return (
        <Svg width={w} height={h} viewBox="0 0 24 24">
          <Circle
            cx={12}
            cy={12}
            r={5.5}
            fill="#ffe087"
            stroke="#67565e"
            strokeWidth={DEFAULT_STROKE_WIDTH}
          />
          <Path
            d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"
            fill="none"
            stroke="#67565e"
            strokeWidth={DEFAULT_STROKE_WIDTH}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      );

    case 'checkmark':
      return (
        <Svg width={w} height={h} viewBox="0 0 24 24">
          <Path
            d="m12 3 2.4 2.3 3.6-.1.8 3.4 2.3 2.8-1.9 3 .1 3.6-3.6.7-2.5 2.4-2.9-1.9-3.4.2-1.1-3.3L3 13l1.8-3.1.1-3.6 3.5-.8z"
            fill="#c7e0c6"
            stroke="#67565e"
            strokeWidth={DEFAULT_STROKE_WIDTH}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Path
            d="m8.7 12.2 2.1 2.2 4.6-5"
            fill="none"
            stroke="#67565e"
            strokeWidth={DEFAULT_STROKE_WIDTH}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      );

    case 'train-flag':
      return (
        <Svg width={w} height={h} viewBox="0 0 24 24">
          <Path
            d="M5 21V5q6-4 14 0v9q-7-4-14 0"
            fill="#dbe9d6"
            stroke="#67565e"
            strokeWidth={DEFAULT_STROKE_WIDTH}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Path
            d="m9 9 2 2 4-4"
            fill="none"
            stroke="#67565e"
            strokeWidth={DEFAULT_STROKE_WIDTH}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      );

    case 'stamp':
      return (
        <Svg width={w} height={h} viewBox="0 0 24 24">
          <Rect
            x={3.5}
            y={7.5}
            width={17}
            height={13}
            rx={3}
            fill="#f5dea8"
            stroke="#67565e"
            strokeWidth={DEFAULT_STROKE_WIDTH}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Path
            d="M12 8v12m-8 0M12 8c-7 0-7-6-3.6-5.3C10.2 3 12 7.9 12 8Zm0 0c7 0 7-6 3.6-5.3C13.8 3 12 7.9 12 8Z"
            fill="#e3b9c7"
            stroke="#67565e"
            strokeWidth={DEFAULT_STROKE_WIDTH}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Path
            d="M5 12h14"
            fill="none"
            stroke="#67565e"
            strokeWidth={DEFAULT_STROKE_WIDTH}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      );

    case 'mic':
      return (
        <Svg width={w} height={h} viewBox="0 0 24 24">
          <Rect
            x={8}
            y={2.8}
            width={8}
            height={12}
            rx={4}
            fill="#e6c4d4"
            stroke="#67565e"
            strokeWidth={DEFAULT_STROKE_WIDTH}
          />
          <Path
            d="M5 11a7 7 0 0 0 14 0m-7 7v3m-4 0h8m-7-13h2m-2 3h2"
            fill="none"
            stroke="#67565e"
            strokeWidth={DEFAULT_STROKE_WIDTH}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      );

    case 'camera':
      return (
        <Svg width={w} height={h} viewBox="0 0 24 24">
          <Path
            d="M4 8h3.5L9 5.5h6L16.5 8H20q1 0 1 1v9q0 1-1 1H4q-1 0-1-1V9q0-1 1-1z"
            fill="#badbcc"
            stroke="#67565e"
            strokeWidth={DEFAULT_STROKE_WIDTH}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Circle
            cx={12}
            cy={13}
            r={3.5}
            fill="#ffe189"
            stroke="#67565e"
            strokeWidth={DEFAULT_STROKE_WIDTH}
          />
          <Path
            d="M17.5 10.5h1"
            fill="none"
            stroke="#67565e"
            strokeWidth={DEFAULT_STROKE_WIDTH}
            strokeLinecap="round"
          />
        </Svg>
      );

    case 'gear':
      return (
        <Svg width={w} height={h} viewBox="0 0 24 24">
          <Path
            d="m10 3-.6 2.5-1.5.9L5.5 5.7l-2 3.5 1.8 1.8v2l-1.8 1.8 2 3.5 2.4-.7 1.5.9.6 2.5h4l.6-2.5 1.5-.9 2.4.7 2-3.5-1.8-1.8v-2l1.8-1.8-2-3.5-2.4.7-1.5-.9L14 3z"
            fill="none"
            stroke={color}
            strokeWidth={DEFAULT_STROKE_WIDTH}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Circle
            cx={12}
            cy={12}
            r={3}
            fill="none"
            stroke={color}
            strokeWidth={DEFAULT_STROKE_WIDTH}
          />
        </Svg>
      );

    case 'clock':
      return (
        <Svg width={w} height={h} viewBox="0 0 24 24">
          <Circle
            cx={12}
            cy={12}
            r={8.8}
            fill="#badbcc"
            stroke="#67565e"
            strokeWidth={DEFAULT_STROKE_WIDTH}
          />
          <Path
            d="M12 7v5l3 2"
            fill="none"
            stroke="#67565e"
            strokeWidth={DEFAULT_STROKE_WIDTH}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      );

    case 'lock':
      return (
        <Svg width={w} height={h} viewBox="0 0 24 24">
          <Path
            d="M7.5 11V8a4.5 4.5 0 1 1 9 0v3"
            fill="none"
            stroke="#67565e"
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Rect
            x={5}
            y={10}
            width={14}
            height={11}
            rx={4}
            fill="#ded8ef"
            stroke="#67565e"
            strokeWidth={DEFAULT_STROKE_WIDTH}
          />
          <Path
            d="M12 14.5v2"
            fill="none"
            stroke="#67565e"
            strokeWidth={2.1}
            strokeLinecap="round"
          />
        </Svg>
      );

    case 'play':
      return (
        <Svg width={w} height={h} viewBox="0 0 24 24">
          <Path
            d="M8 5.6Q6 4.5 6 7v10q0 2.5 2 1.4l10-5.2q2.2-1.2 0-2.4Z"
            fill="#fffbe2"
          />
          <Circle cx={8} cy={7} r={1} fill="#f4d166" />
        </Svg>
      );

    case 'back':
      return (
        <Svg width={w} height={h} viewBox="0 0 24 24">
          <Path
            d="M11 5 4 12l7 7M4 12h16"
            fill="none"
            stroke={color}
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      );

    case 'chevron-down':
      return (
        <Svg width={w} height={h} viewBox="0 0 24 24">
          <Path
            d="m6 9 6 6 6-6"
            fill="none"
            stroke={color}
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      );

    case 'dots':
      return (
        <Svg width={w} height={h} viewBox="0 0 24 24">
          <Path
            d="M5 12h.01m7 0h.01m7 0h.01"
            fill="none"
            stroke={color}
            strokeWidth={4}
            strokeLinecap="round"
          />
        </Svg>
      );

    case 'lotus-prop':
      return (
        <Svg width={w} height={h} viewBox="0 0 100 82">
          <Path
            d="M10 65c18 5 32 4 43 0m11 4 24-6"
            stroke="#9dbca6"
            strokeWidth={2}
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Path
            d="M19 52C6 48 4 35 17 32q20-3 30 18l-10-3 2 8q-11 3-20-3Z"
            fill="#b5d5ad"
            stroke="#79977e"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Path
            d="M71 52q-27-6-19-26 8 1 14 11Q67 26 75 18q10 10 8 23 4-7 11-9 5 15-15 22z"
            fill="#efc1c6"
            stroke="#ab8290"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Path
            d="M75 57q2-20 14-11 7 8-9 15l-5-3m-5 2q-12-8-16-3-3 7 14 9"
            fill="#c3d9b4"
            stroke="#79977e"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      );

    case 'village-prop':
      return (
        <Svg width={w} height={h} viewBox="0 0 100 82">
          <VillagePropPaths />
        </Svg>
      );

    case 'market-prop':
      return (
        <Svg width={w} height={h} viewBox="0 0 100 82">
          <Path
            d="M6 70c20-4 54-4 86 0"
            stroke="#cbdace"
            strokeWidth={2.5}
            fill="none"
            strokeLinecap="round"
          />
          <Path
            d="M24 34v29m51-29v29"
            stroke="#67565e"
            strokeWidth={3.5}
            fill="none"
            strokeLinecap="round"
          />
          <Path
            d="M15 27 23 15q2-4 7-4h42q5 0 8 4l7 12H15z"
            fill="#d9cdef"
            stroke="#67565e"
            strokeWidth={2.5}
            strokeLinejoin="round"
          />
          <Path
            d="M15 27h72v8q-2 7-9 5-4 0-6-4-4 7-11 3-3-1-3-4-4 8-11 4-3-1-5-4-4 8-10 4l-4-3q-4 6-9 3-6 0-4-12z"
            fill="#eee7f6"
            stroke="#67565e"
            strokeWidth={2.5}
            strokeLinejoin="round"
          />
          <Path
            d="M29 56q1-16 10-16 8 2 10 16m5 0q3-14 10-13 8 0 12 13"
            fill="#f6d79a"
            stroke="#67565e"
            strokeWidth={2}
            strokeLinecap="round"
          />
          <Rect
            x={18}
            y={55}
            width={64}
            height={14}
            rx={5}
            fill="#eeb6a2"
            stroke="#67565e"
            strokeWidth={2.5}
          />
          <Path
            d="M36 54q3-10 9-11m20 9q3-6 7-7"
            stroke="#8c7b64"
            strokeWidth={1.5}
            fill="none"
            strokeLinecap="round"
          />
        </Svg>
      );

    case 'river-prop':
      return (
        <Svg width={w} height={h} viewBox="0 0 100 82">
          <Path
            d="M11 64q8 4 17 0t16 0m12 0q9 4 18 0t16 0M23 72q8 4 18 0t17 0"
            fill="none"
            stroke="#9ac4cc"
            strokeWidth={2.5}
            strokeLinecap="round"
          />
          <Path
            d="M12 48q7 10 21 12h34q13-2 21-12l-7 1H18z"
            fill="#e7b4a0"
            stroke="#67565e"
            strokeWidth={2.5}
            strokeLinejoin="round"
          />
          <Path
            d="M32 43q3-17 11-17h15q8 0 12 17v6H31z"
            fill="#f9dc9e"
            stroke="#67565e"
            strokeWidth={2.5}
            strokeLinejoin="round"
          />
          <Path
            d="M42 28q-4 7-4 15m10-15q-2 8-2 15m9-15 3 15m3-15 5 15M31 43h39"
            fill="none"
            stroke="#a18c69"
            strokeWidth={1.8}
            strokeLinecap="round"
          />
          <Path
            d="M17 30q4-5 9-2m50 5q8-4 12 0"
            stroke="#b4d1d7"
            fill="none"
            strokeWidth={2.5}
            strokeLinecap="round"
          />
        </Svg>
      );

    case 'home-scene':
      return (
        <Svg width={w} height={h} viewBox="0 0 260 168">
          <Path
            d="M7 129Q14 93 61 90q33-22 70-10 45-24 91 8 37 13 32 39-13 29-110 31Q29 160 7 129Z"
            stroke="#abc099"
            strokeWidth={2}
            fill="#e2ecd0"
          />
          <Path
            d="M17 133q31 14 88 8m72-3q41-4 62-22"
            stroke="#b5c49c"
            strokeWidth={1.7}
            fill="none"
            strokeDasharray="2 6"
            strokeLinecap="round"
          />
          <Path
            d="M165 120q18-24 53-19 21 6 12 20-13 12-52 11-15-2-13-12z"
            fill="#c3dfe0"
            stroke="#92b9b5"
            strokeWidth={1.5}
          />
          <Path
            d="M177 124q11-5 28-4m5-6 12-2"
            fill="none"
            stroke="#f3fcf1"
            strokeWidth={1.8}
            strokeLinecap="round"
          />
          <Path
            d="M14 126q42-31 98-15 24 7 48 5"
            fill="none"
            stroke="#f8edce"
            strokeWidth={17}
            strokeLinecap="round"
          />
          <Path
            d="M14 126q42-31 98-15 24 7 48 5"
            fill="none"
            stroke="#d5c9a1"
            strokeWidth={1.5}
            strokeDasharray="3 7"
            strokeLinecap="round"
          />
          <G transform="translate(14, 22) scale(1.38)">
            <VillagePropPaths />
          </G>
          <Path
            d="M178 81q-1-24 8-45m-7 47q6-23 23-33m-27 27q-3-19-13-23"
            stroke="#81a77c"
            strokeWidth={2.5}
            fill="none"
            strokeLinecap="round"
          />
          <Path
            d="M186 43q-3-13 12-20-1 12-12 20zm4 20q5-14 23-11-7 10-23 11zm-22 0q-14 2-17-9 10-1 17 9z"
            fill="#bcd4a2"
            stroke="#88ac7e"
            strokeWidth={1.5}
            strokeLinejoin="round"
          />
          <Path
            d="M44 30c6-8 14-8 20-3 2-10 15-10 19 0 6-2 11 2 11 6H44q-4 0 0-3z"
            fill="#fffdf3"
            stroke="#c2d0bd"
            strokeWidth={1.3}
          />
          <Circle cx={147} cy={23} r={11} fill="#f4d68f" opacity={0.7} />
          <Path
            d="M23 145l-2-5m2 5 4-3m145-2 2-5m-2 5-4-3m62-6 4-6m-4 6 6-2"
            fill="none"
            stroke="#91ab83"
            strokeWidth={1.6}
            strokeLinecap="round"
          />
        </Svg>
      );
  }
}
