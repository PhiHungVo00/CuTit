/**
 * Token giao diện sáng cho bản làm thử React Native.
 * Sao chép từ `packages/ui/src/theme.css` (`[data-theme='light']`, `:root`)
 * và `packages/ui/src/cu/cu-base.css`. Chỉ dùng theme sáng.
 */
export const theme = {
  colors: {
    canvas: '#faf9f5',
    surface: '#fffefd',
    surface2: '#eef5eb',
    sunken: '#f3f1ea',
    line: '#dde3d9',
    lineStrong: '#9db3a3',
    ink: '#29372f',
    inkSoft: '#3f5046',
    inkMuted: '#54645b',
    heading: '#1d3a2b',
    accent: '#286249',
    accentText: '#245e49',
    accentInk: '#fffdf4',
    accentSoft: 'rgba(40, 98, 73, 0.12)',
    btnEdge: '#16432f',
    gold: '#e9b949',
    sky: '#e3eef0',
    danger: '#b83a28',
    dangerSoft: '#fbede6',
    dangerInk: '#783d32',
    zoneTrail: '#e6efe0',
    zonePractice: '#ede7f7',
    zoneStory: '#f8e9df',
    zoneFriends: '#e3eff5',
    zonePassport: '#f8edce',
  },
  radius: {
    chip: 10,
    sm: 10,
    md: 14,
    lg: 20,
    pill: 999,
  },
  spacing: {
    xs: 4,
    sm: 8,
    md: 12,
    lg: 16,
    xl: 20,
    xxl: 24,
    touchMin: 48,
  },
} as const;
