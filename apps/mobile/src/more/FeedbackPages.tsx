import { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { request } from '@vietlearning/api-client';
import { markFeedbackRead, submitFeedback } from '@vietlearning/api-client/feedback';
import {
  FEEDBACK_LIMITS,
  FeedbackCreateMetaSchema,
  MyFeedbackListSchema,
  type FeedbackKind,
  type MyFeedback,
} from '@vietlearning/contracts/api';
import { session, authErrorMessage } from '../auth/session';
import { learnerFullMessages, settingsFullMessages } from '../i18n/learner';
import { useUiLanguage } from '../i18n';
import { theme } from '../theme';
import { DetailPage } from './DetailParts';
import {
  MockHeroArt,
  PrefRadioGroup,
  PrimaryButton,
  QuietButton,
  SettingPaper,
  WebField,
  WebMockCard,
} from './WebControls';
import type { SubRouteProps } from './index';

export function FeedbackPage({ onBack, open, previousRoute }: SubRouteProps) {
  const t = learnerFullMessages.useT();
  const lang = useUiLanguage();
  const [kind, setKind] = useState<FeedbackKind>('bug');
  const [body, setBody] = useState('');
  const [status, setStatus] = useState<'idle' | 'sending' | 'done'>('idle');
  const [error, setError] = useState('');
  const route = previousRoute === '/tro-giup' ? '/tro-giup' : '/ho-so';
  const length = [...body.trim()].length;
  const charCount = [...body].length;
  const canSend =
    Platform.OS === 'android' &&
    length >= FEEDBACK_LIMITS.bodyMin &&
    length <= FEEDBACK_LIMITS.bodyMax &&
    status !== 'sending';

  const send = async () => {
    if (status === 'sending') return;
    const meta = FeedbackCreateMetaSchema.safeParse({
      kind,
      body,
      context: {
        appVersion: '1.0',
        build: '1',
        platform: Platform.OS,
        osVersion: String(Platform.Version),
        locale: lang,
        route,
        recentRoutes: [route],
      },
    });
    if (!meta.success) return;
    setError('');
    setStatus('sending');
    try {
      await submitFeedback(meta.data, [], () => {});
      setStatus('done');
      setBody('');
    } catch (err) {
      setError(authErrorMessage(err));
      setStatus('idle');
    }
  };

  const attached = t('fbAttached', {
    version: '1.0',
    build: '1',
    os: `${Platform.OS} ${String(Platform.Version)}`,
    lang: t(lang === 'en' ? 'fbLang.en' : 'fbLang.vi'),
    route,
  });

  return (
    <DetailPage
      title={t('fbTitle')}
      eyebrow={t('fbEyebrow')}
      back={t('fbBackToProfile')}
      withArrowIcon={false}
      onBack={onBack}
    >
      <WebMockCard
        eyebrow={t('fbEyebrow')}
        title={t('fbHeroTitle')}
        copy={t('fbHeroCopy')}
        prop="letter-note-prop"
        actions={
          <>
            <QuietButton label={t('fbMine')} onPress={() => open('/gop-y/cua-toi')} />
            {status === 'done' ? (
              <QuietButton label={t('fbAnother')} onPress={() => setStatus('idle')} />
            ) : null}
          </>
        }
      >
        {status === 'done' ? (
          <View style={styles.cautionBox}>
            <Text style={styles.cautionTitle}>{t('fbThanks')}</Text>
          </View>
        ) : (
          <View style={styles.form}>
            <PrefRadioGroup<FeedbackKind>
              legend={t('fbKindLegend')}
              value={kind}
              disabled={status === 'sending'}
              options={(['bug', 'idea', 'other'] as FeedbackKind[]).map(value => ({
                value,
                label: t(`fbKind.${value}`),
              }))}
              onChange={setKind}
            />

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>{t('fbBodyLabel')}</Text>
              <WebField
                tint
                accessibilityLabel={t('fbBodyLabel')}
                placeholder={t('fbBodyHint')}
                multiline
                numberOfLines={5}
                value={body}
                editable={status !== 'sending'}
                maxLength={FEEDBACK_LIMITS.bodyMax}
                onChangeText={setBody}
              />
              <Text style={styles.countText}>
                {t('fbCount', { n: charCount, max: FEEDBACK_LIMITS.bodyMax })}
              </Text>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>{t('fbAttachLegend')}</Text>
              <Text style={styles.note}>{t('fbVideoNote')}</Text>
            </View>

            <View style={styles.attachedBox}>
              <Text style={styles.attachedText}>{attached}</Text>
            </View>
            <Text style={styles.privacyText}>{t('fbPrivacy')}</Text>

            {error ? <Text style={styles.errorBox}>{error}</Text> : null}

            <PrimaryButton
              fullWidth
              label={status === 'sending' ? t('fbSending') : t('fbSend')}
              disabled={!canSend}
              onPress={() => void send()}
            />
          </View>
        )}
      </WebMockCard>
    </DetailPage>
  );
}

export function MyFeedbackPage({ onBack, open }: SubRouteProps) {
  const t = learnerFullMessages.useT();
  const ts = settingsFullMessages.useT();
  const lang = useUiLanguage();
  const [items, setItems] = useState<MyFeedback[]>();
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      const owner = await session.info();
      if (!owner) return [];
      const response = await request('/v1/feedback/mine', {
        schema: MyFeedbackListSchema,
        signal: controller.signal,
        getToken: rejected => session.getUserToken(owner, rejected),
      });
      return response.items;
    };
    void load()
      .then(list => {
        if (!controller.signal.aborted) setItems(list);
      })
      .catch(err => {
        if (!controller.signal.aborted) setError(authErrorMessage(err));
      });
    return () => controller.abort();
  }, [revision]);
  const [expanded, setExpanded] = useState<string>();
  const statusLabel = (s: MyFeedback['status']) =>
    s === 'done' && lang !== 'en' ? 'Đã xử lý' : t(`fbStatus.${s}`);
  const show = async (item: MyFeedback) => {
    setExpanded(expanded === item.id ? undefined : item.id);
    if (!item.unread) return;
    try {
      await markFeedbackRead(item.id);
      setItems(current =>
        current?.map(entry => (entry.id === item.id ? { ...entry, unread: false } : entry)),
      );
    } catch (err) {
      setError(authErrorMessage(err));
    }
  };
  return (
    <DetailPage
      title={t('fbMineTitle')}
      eyebrow={t('fbMineEyebrow')}
      subtitle={t('fbMineHeroCopy')}
      headerRight={<MockHeroArt prop="letter-note-prop" />}
      back={t('fbBackToForm')}
      withArrowIcon={false}
      onBack={onBack}
    >
      <SettingPaper>
        {!items && !error ? <Text style={styles.note}>{t('fbLoading')}</Text> : null}
        {error ? (
          <View style={styles.form}>
            <Text style={styles.errorBox}>{t('fbLoadErr')}</Text>
            <QuietButton
              label={t('retry')}
              onPress={() => {
                setError('');
                setRevision(value => value + 1);
              }}
            />
          </View>
        ) : null}
        {items?.length === 0 ? (
          <View style={[styles.cautionBox, styles.emptyCaution]}>
            <Text style={styles.cautionTitle}>{t('fbEmpty')}</Text>
            <Text style={styles.emptyHint}>{t('fbEmptyHint')}</Text>
            <View style={styles.emptyAction}>
              <QuietButton label={t('fbNew')} onPress={() => open('/gop-y')} />
            </View>
          </View>
        ) : null}
        {items && items.length > 0 ? (
          <View style={styles.itemList}>
            {items.map(item => (
              <View key={item.id} style={styles.itemCard}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: expanded === item.id }}
                  onPress={() => void show(item)}
                  style={styles.itemHead}
                >
                  <Text style={styles.itemTitle}>
                    {t(`fbKind.${item.kind}`)} · {statusLabel(item.status)}
                    {item.unread ? ` · ${ts('rowFeedbackDot')}` : ''}
                  </Text>
                  <Text style={styles.note}>
                    {new Date(item.createdAt).toLocaleString(lang === 'en' ? 'en-GB' : 'vi-VN')}
                  </Text>
                </Pressable>
                {expanded === item.id ? (
                  <View style={styles.itemBody}>
                    <Text style={styles.bodyText}>{item.body}</Text>
                    {item.events.map((event, index) => (
                      <View key={`${event.at}:${index}`} style={styles.eventBox}>
                        <Text style={styles.eventMeta}>
                          {new Date(event.at).toLocaleString(lang === 'en' ? 'en-GB' : 'vi-VN')}
                          {event.status ? ` · ${statusLabel(event.status)}` : ''}
                        </Text>
                        {event.message ? <Text style={styles.bodyText}>{event.message}</Text> : null}
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>
            ))}
          </View>
        ) : null}
      </SettingPaper>
    </DetailPage>
  );
}

const styles = StyleSheet.create({
  form: { gap: 12 },
  fieldGroup: { gap: 5 },
  fieldLabel: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 15,
    lineHeight: 20,
    color: theme.colors.inkSoft,
    includeFontPadding: false,
  },
  countText: {
    alignSelf: 'flex-end',
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.inkMuted,
  },
  attachedBox: {
    backgroundColor: theme.colors.surface2,
    borderRadius: 12,
    padding: 12,
  },
  attachedText: {
    fontFamily: theme.fonts.body,
    fontSize: 13.5,
    lineHeight: 19,
    color: theme.colors.inkMuted,
  },
  privacyText: {
    fontFamily: theme.fonts.body,
    fontSize: 13.5,
    lineHeight: 20,
    color: theme.colors.inkSoft,
  },
  cautionBox: {
    padding: 12,
    backgroundColor: theme.colors.canvas,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: theme.colors.bookRim,
    borderLeftWidth: 3,
    borderLeftColor: theme.colors.dangerInk,
    borderRadius: 9,
  },
  cautionTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 16,
    lineHeight: 20,
    color: theme.colors.ink,
  },
  emptyCaution: {
    gap: 4,
  },
  emptyHint: {
    fontFamily: theme.fonts.body,
    fontSize: 13.5,
    lineHeight: 20,
    color: theme.colors.ink,
  },
  emptyAction: {
    paddingTop: 10,
  },
  itemList: {
    gap: 8,
  },
  itemCard: {
    borderWidth: 1,
    borderColor: theme.colors.lineStrong,
    borderRadius: 16,
    backgroundColor: theme.colors.surface,
    padding: 12,
    gap: 8,
  },
  note: {
    fontFamily: theme.fonts.body,
    fontSize: 13.5,
    lineHeight: 19,
    color: theme.colors.inkMuted,
  },
  emptyTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 18,
    color: theme.colors.ink,
  },
  errorBox: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.dangerInk,
    backgroundColor: theme.colors.dangerSoft,
    borderRadius: 12,
    padding: 12,
  },
  itemHead: { gap: 3 },
  itemTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 17,
    lineHeight: 21,
    color: theme.colors.ink,
  },
  itemBody: { gap: 8 },
  bodyText: {
    fontFamily: theme.fonts.body,
    fontSize: 14.5,
    lineHeight: 21,
    color: theme.colors.ink,
  },
  eventBox: {
    backgroundColor: theme.colors.surface2,
    borderRadius: 10,
    padding: 10,
    gap: 3,
  },
  eventMeta: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 12.5,
    color: theme.colors.inkMuted,
  },
});
