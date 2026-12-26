/**
 * Icon SVG đúng path từ web:
 * - `SpeakerIcon`: `packages/ui/src/icons/paths.ts` (`loa`)
 * - `CardBookProp`: `packages/ui/src/cu/sprite.ts` (`cu-card-book-prop`)
 * - `ArrowLeftIcon`: mũi tên `←` mảnh cho nút quay lại
 */
import Svg, { Path } from 'react-native-svg';

export function SpeakerIcon({
  size = 20,
  color = '#29372f',
}: {
  size?: number;
  color?: string;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M4.5 10v4h3l4.5 3.8V6.2L7.5 10z"
        fill="none"
        stroke={color}
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M15.5 9.3a4 4 0 010 5.4"
        fill="none"
        stroke={color}
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M18 7a7.4 7.4 0 010 10"
        fill="none"
        stroke={color}
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function CardBookProp({
  width = 44,
  height = 36,
}: {
  width?: number;
  height?: number;
}) {
  return (
    <Svg width={width} height={height} viewBox="0 0 100 82">
      <Path
        d="M20 14h58q6 0 6 6v45q0 6-6 6H20q-5 0-5-6V20q0-6 5-6z"
        fill="#dfd4eb"
        stroke="#68545f"
        strokeWidth={2.5}
      />
      <Path
        d="M25 16v53M36 56h33M36 60h23"
        fill="none"
        stroke="#9a87a9"
        strokeWidth={2}
      />
      <Path
        d="M42 31H69v16H42z"
        fill="#fff6db"
        stroke="#68545f"
        strokeWidth={2}
      />
      <Path
        d="M15 25h8m-8 10h8m-8 10h8m-8 10h8"
        stroke="#68545f"
        strokeWidth={2.5}
        fill="none"
      />
    </Svg>
  );
}
