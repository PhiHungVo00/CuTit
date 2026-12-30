import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { ToneGlyph } from '../src/lesson/ToneGlyph';
import type { ToneId } from '../src/lesson/contentData';

jest.mock('react-native-svg', () => ({
  __esModule: true,
  default: 'Svg',
  Circle: 'Circle',
  Path: 'Path',
}));

const env = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
let renderer: ReactTestRenderer | undefined;
let consoleError: jest.SpyInstance;

beforeEach(() => {
  env.IS_REACT_ACT_ENVIRONMENT = true;
  const log = console.error;
  consoleError = jest.spyOn(console, 'error').mockImplementation((message, ...args) => {
    if (!String(message).includes('react-test-renderer is deprecated')) log(message, ...args);
  });
});
afterEach(async () => {
  await act(async () => { renderer?.unmount(); });
  renderer = undefined;
  consoleError.mockRestore();
  delete env.IS_REACT_ACT_ENVIRONMENT;
});

const marks: [ToneId, string | null][] = [
  ['ngang', null],
  ['huyen', 'M28 15.5 L44 24.5'],
  ['sac', 'M44 15.5 L28 24.5'],
  ['hoi', 'M29 15 A7.5 7.5 0 1 1 36.5 22.5 L36 23.5'],
  ['nga', 'M24 21.5 L28 16.5 L33 14.5 L39 20.5 L44 21.5 L48 16.5'],
  ['nang', null],
];

test.each(marks)('%s draws the approved font-independent ring and its own mark', async (tone, mark) => {
  const color = '#785116';
  await act(async () => {
    renderer = create(<ToneGlyph tone={tone} width={26} height={32} color={color} testID="tone-test" />);
  });
  const svg = renderer!.root.findByType('Svg' as never);
  expect(svg.props).toMatchObject({
    viewBox: '0 0 72 90', width: 26, height: 32, testID: 'tone-test',
    accessible: false, accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants',
    pointerEvents: 'none',
  });
  const dots = svg.findAllByType('Circle' as never);
  expect(dots).toHaveLength(tone === 'nang' ? 16 : 15);
  dots.slice(0, 15).forEach((dot, i) => {
    const angle = (2 * Math.PI * i) / 15;
    expect(dot.props.cx).toBeCloseTo(36 + 15.5 * Math.cos(angle), 6);
    expect(dot.props.cy).toBeCloseTo(45 + 15.5 * Math.sin(angle), 6);
    expect(dot.props).toMatchObject({ r: 1.9, fill: color });
  });
  const paths = svg.findAllByType('Path' as never);
  if (mark) {
    expect(paths).toHaveLength(1);
    expect(paths[0]!.props).toMatchObject({ d: mark, stroke: color, strokeWidth: 4, fill: 'none' });
  } else {
    expect(paths).toHaveLength(0);
  }
  if (tone === 'nang') {
    expect(dots[15]!.props).toMatchObject({ cx: 36, cy: 70.5, r: 3, fill: color });
    expect(dots[15]!.props.cy - dots[15]!.props.r).toBeGreaterThan(45 + 15.5 + 1.9);
  }
});
