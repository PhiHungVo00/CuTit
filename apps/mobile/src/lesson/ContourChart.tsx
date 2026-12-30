/**
 * Biểu đồ cao độ SVG khớp `packages/exercises/src/tone/ContourChart.tsx`.
 * Lưới bán cung từ -9 đến +6, đường nét đứt là mẫu (căn trung bình về 0).
 */
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Line, Polyline, Text as SvgText } from 'react-native-svg';
import { exerciseMessages } from '../i18n/lesson';
import { theme } from '../theme';

const Y_MIN = -10;
const Y_MAX = 8;
const GRID_VALUES = [6, 3, 0, -3, -6, -9] as const;

export interface ContourChartProps {
  reference: readonly number[];
  learner?: readonly number[] | null;
  label: string;
  /** Chỉ có mẫu, chưa có giọng người học: bỏ chú giải giọng và trục. */
  referenceOnly?: boolean;
}

function mean(data: readonly number[]): number {
  return data.reduce((sum, v) => sum + v, 0) / Math.max(1, data.length);
}

export function ContourChart({
  reference,
  learner = null,
  label,
  referenceOnly = false,
}: ContourChartProps) {
  const t = exerciseMessages.useT();
  const [width, setWidth] = useState(300);
  const height = 176;
  const pad = { l: 34, r: 8, t: 10, b: 10 };

  const x = (i: number, n: number) =>
    pad.l + ((width - pad.l - pad.r) * i) / Math.max(1, n - 1);
  const y = (v: number) =>
    pad.t +
    ((height - pad.t - pad.b) * (Y_MAX - Math.max(Y_MIN, Math.min(Y_MAX, v)))) /
      (Y_MAX - Y_MIN);

  const refMean = mean(reference);
  const refPoints = reference
    .map((v, i) => `${x(i, reference.length)},${y(v - refMean)}`)
    .join(' ');

  const learnerPoints =
    learner && learner.length >= 2
      ? learner
          .map((v, i) => `${x(i, learner.length)},${y(v - mean(learner))}`)
          .join(' ')
      : null;

  return (
    <View style={styles.wrap}>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={label}
        style={styles.canvas}
        onLayout={event => {
          const next = Math.floor(event.nativeEvent.layout.width);
          if (next > 0 && next !== width) setWidth(next);
        }}
      >
        <Svg width={width} height={height}>
          {GRID_VALUES.map(v => {
            const py = y(v);
            return (
              <Line
                key={v}
                x1={pad.l}
                y1={py}
                x2={width - pad.r}
                y2={py}
                stroke={theme.colors.line}
                strokeWidth={v === 0 ? 1.5 : 1}
              />
            );
          })}
          {GRID_VALUES.map(v => (
            <SvgText
              key={`lbl-${v}`}
              x={pad.l - 6}
              y={y(v) + 4}
              fontSize={12}
              fontFamily={theme.fonts.body}
              fill={theme.colors.inkMuted}
              textAnchor="end"
            >
              {v > 0 ? `+${v}` : `${v}`}
            </SvgText>
          ))}
          {reference.length >= 2 && (
            <Polyline
              points={refPoints}
              fill="none"
              stroke={theme.colors.inkSoft}
              strokeWidth={3}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray="8 6"
            />
          )}
          {learnerPoints && (
            <Polyline
              points={learnerPoints}
              fill="none"
              stroke={theme.colors.accent}
              strokeWidth={3.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
        </Svg>
      </View>

      <View style={styles.legend}>
        <View style={styles.legendItem}>
          <View style={styles.dashSwatch} />
          <Text style={styles.legendText}>{t('legendSample')}</Text>
        </View>
        {referenceOnly ? null : (
          <>
            <View style={styles.legendItem}>
              <View style={styles.solidSwatch} />
              <Text style={styles.legendText}>{t('legendYou')}</Text>
            </View>
            <Text style={styles.axisText}>
              {t('yAxis')}
            </Text>
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 8,
  },
  canvas: {
    height: 176,
    width: '100%',
    borderRadius: 12,
    backgroundColor: theme.colors.sunken,
    overflow: 'hidden',
  },
  legend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 16,
    rowGap: 4,
    alignItems: 'center',
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dashSwatch: {
    width: 24,
    height: 0,
    borderTopWidth: 3,
    borderStyle: 'dashed',
    borderTopColor: theme.colors.inkSoft,
  },
  solidSwatch: {
    width: 24,
    height: 0,
    borderTopWidth: 3,
    borderTopColor: theme.colors.accent,
  },
  legendText: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.inkSoft,
  },
  axisText: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    lineHeight: 17,
    color: theme.colors.inkMuted,
  },
});
