import Svg, { Path, Rect } from 'react-native-svg';
import { ICON_PATHS } from '../../../../packages/ui/src/icons/paths';

const paths = {
  history: ['M3 12a9 9 0 1 0 3-6.7 M3 4v5h5 M12 8v4l3 2'],
  phone: [
    'M6.5 4.5l3 .8 1 3.4-2 1.4a11 11 0 005.4 5.4l1.4-2 3.4 1 .8 3c-.3 1.6-1.7 2.5-3.3 2.4C9.9 19.3 4.7 14.1 4.1 7.8c-.1-1.6.8-3 2.4-3.3z',
  ],
  video: ['m15 10 6-3v10l-6-3'],
  camera: [
    'M4 8.5a2 2 0 012-2h1.8l1.4-2h5.6l1.4 2H18a2 2 0 012 2V17a2 2 0 01-2 2H6a2 2 0 01-2-2z M12 16.5a3.5 3.5 0 100-7 3.5 3.5 0 000 7z',
  ],
  mic: ['M5 11a7 7 0 0 0 14 0 M12 18v3'],
  send: ['m4 12 16-8-6 16-3-7z'],
  plus: ['M12 5v14', 'M5 12h14'],
  chevron: ['m9 6 6 6-6 6'],
  'nhap-vai': ICON_PATHS['nhap-vai'],
  'cai-dat': ICON_PATHS['cai-dat'],
  hoc: ICON_PATHS.hoc,
  'ban-be': ICON_PATHS['ban-be'],
  chat: ICON_PATHS.chat,
  loa: ICON_PATHS.loa,
  'luyen-tap': ICON_PATHS['luyen-tap'],
  'ngon-ngu': ICON_PATHS['ngon-ngu'],
  'mui-ten-phai': ICON_PATHS['mui-ten-phai'],
} as const;

export type ChatIconName = keyof typeof paths;

export function ChatIcon({
  name,
  expanded,
  rotated,
  size: sizeOverride,
  color,
}: {
  name: ChatIconName;
  expanded?: boolean;
  rotated?: boolean;
  size?: number;
  color?: string;
}) {
  const chevron = name === 'chevron';
  const size = sizeOverride ?? (chevron ? 18 : 22);
  const stroke = color ?? (name === 'send' ? '#FFFDF4' : '#29372F');
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      style={
        expanded
          ? { transform: [{ rotate: '90deg' }] }
          : rotated
            ? { transform: [{ rotate: '45deg' }] }
            : undefined
      }
    >
      {paths[name].map(d => (
        <Path
          key={d}
          d={d}
          fill="none"
          stroke={stroke}
          strokeWidth={chevron ? 2.4 : 1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
      {name === 'mic' && (
        <Rect
          x={9}
          y={3}
          width={6}
          height={11}
          rx={3}
          fill="none"
          stroke={stroke}
          strokeWidth={1.75}
        />
      )}
      {name === 'video' && (
        <Rect
          x={3}
          y={6}
          width={12}
          height={12}
          rx={2}
          fill="none"
          stroke={stroke}
          strokeWidth={1.75}
        />
      )}
    </Svg>
  );
}
