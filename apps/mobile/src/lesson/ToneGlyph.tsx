import Svg, { Circle, Path } from 'react-native-svg';
import type { ToneId } from './contentData';

// Cùng hình đã duyệt #65: 15 chấm tròn, dấu rời không phụ thuộc glyph/font fallback.
// ViewBox giữ tỉ lệ khung chữ 26×32; dùng lại ở xem trước và mảnh đã chọn.
const RING_X = 36;
const RING_Y = 45;
const RING_RADIUS = 15.5;
const RING_DOTS = Array.from({ length: 15 }, (_, i) => {
  const angle = (2 * Math.PI * i) / 15;
  return { x: RING_X + RING_RADIUS * Math.cos(angle), y: RING_Y + RING_RADIUS * Math.sin(angle) };
});

const MARK_PATHS = {
  huyen: 'M28 15.5 L44 24.5',
  sac: 'M44 15.5 L28 24.5',
  hoi: 'M29 15 A7.5 7.5 0 1 1 36.5 22.5 L36 23.5',
  nga: 'M24 21.5 L28 16.5 L33 14.5 L39 20.5 L44 21.5 L48 16.5',
} as const;

/** Biểu tượng trang trí: tên thanh vẫn do nút radio hoặc vùng xem trước đọc. */
export function ToneGlyph({ tone, width, height, color, testID }: {
  tone: ToneId;
  width: number;
  height: number;
  color: string;
  testID?: string;
}) {
  const path = tone === 'ngang' || tone === 'nang' ? undefined : MARK_PATHS[tone];
  return (
    <Svg
      testID={testID}
      width={width}
      height={height}
      viewBox="0 0 72 90"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
    >
      {RING_DOTS.map((dot, i) => (
        <Circle key={i} cx={dot.x} cy={dot.y} r={1.9} fill={color} />
      ))}
      {path && (
        <Path d={path} stroke={color} strokeWidth={4} strokeLinejoin="round" fill="none" />
      )}
      {tone === 'nang' && <Circle cx={36} cy={70.5} r={3} fill={color} />}
    </Svg>
  );
}
