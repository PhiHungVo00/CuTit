/**
 * Bảng điểm sự kiện nhóm — chuyển từ `apps/mfe-learner/src/events/EventStandings.tsx`
 * với đúng mã màu từ `packages/ui/src/cu/cu-base.css`.
 */
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { LearnerEvent } from '@vietlearning/contracts/api/private-event';
import { eventStandingsMessages } from '../i18n/social';
import { theme } from '../theme';
import { CuIcon } from '../ui/CuIcon';

export type EventStandingRow = Extract<
  LearnerEvent,
  { state: 'finalized' }
>['standings'][number] & {
  identity?: { name: string; avatar: string | null } | null;
};

// --gold, --violet, --coral từ packages/ui/src/cu/cu-base.css
const MEDAL_COLORS = ['#ffdf96', '#f3eff8', '#f9efe9'] as const;

export function EventStandings({
  rows,
  renderChibi,
}: {
  rows: EventStandingRow[] | null;
  renderChibi?: (avatar: string | null) => ReactNode;
}) {
  const t = eventStandingsMessages.useT();
  const heading = t(renderChibi ? 'heading' : 'group');

  return (
    <View style={styles.wrap}>
      <Text accessibilityRole="header" style={styles.heading}>
        {heading}
      </Text>
      {rows ? (
        <View accessibilityRole="list" accessibilityLabel={heading} style={styles.list}>
          {rows.map(({ alias, rank, score, mine, identity }, i) => {
            const medalBg =
              rank >= 1 && rank <= 3 ? MEDAL_COLORS[rank - 1] : undefined;
            const displayName =
              identity?.name ?? (mine ? t('me') : `${t('player')} ${alias}`);

            return (
              <View
                key={`${alias}:${i}`}
                accessibilityLabel={`${t('rank', { n: rank })}, ${displayName}, ${t('score', { n: score })}`}
                style={[styles.row, mine && styles.mineRow]}
              >
                <View
                  style={[
                    styles.rankBox,
                    medalBg
                      ? [styles.medal, { backgroundColor: medalBg }]
                      : undefined,
                  ]}
                >
                  <Text style={styles.rankText}>{rank}</Text>
                </View>

                {identity && renderChibi ? (
                  renderChibi(identity.avatar)
                ) : (
                  <View style={styles.aliasCircle} accessible={false}>
                    <CuIcon id="train-flag" size={20} />
                  </View>
                )}

                <View style={styles.nameWrap}>
                  <Text style={styles.nameText}>{displayName}</Text>
                  {mine && identity ? (
                    <Text style={styles.youText}>{t('me')}</Text>
                  ) : null}
                </View>

                <View style={styles.scorePill}>
                  <Text style={styles.scoreText}>{`${score}/5`}</Text>
                </View>
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 0,
  },
  heading: {
    fontFamily: theme.fonts.display,
    fontSize: 18,
    lineHeight: 22.5,
    color: theme.colors.ink,
    marginBottom: 8,
    includeFontPadding: false,
  },
  list: {
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 8,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surface,
  },
  mineRow: {
    borderColor: theme.colors.accentText,
    backgroundColor: theme.colors.surface2,
  },
  rankBox: {
    width: 28,
    paddingVertical: 4,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  medal: {
    borderRadius: 10,
    borderWidth: 2,
    borderColor: theme.colors.surface,
    boxShadow: `0 2px 0 ${theme.colors.bookRim}`,
  },
  rankText: {
    fontFamily: theme.fonts.display,
    fontSize: 15,
    lineHeight: 18.75,
    color: theme.colors.ink,
    textAlign: 'center',
    includeFontPadding: false,
  },
  aliasCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: theme.colors.zonePassport,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  nameWrap: {
    flex: 1,
    minWidth: 0,
  },
  nameText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 15,
    lineHeight: 20,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  youText: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 17,
    color: theme.colors.accentText,
    includeFontPadding: false,
  },
  scorePill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: theme.colors.zonePassport,
    flexShrink: 0,
  },
  scoreText: {
    fontFamily: theme.fonts.display,
    fontSize: 15,
    lineHeight: 18.75,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
});
