import { useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { send } from '@vietlearning/api-client';
import {
  AVATAR_NO_CONTENT,
  AvatarPutBodySchema,
  ME_AVATAR_PATH,
} from '@vietlearning/contracts/api/avatar';
import { authErrorMessage, session, type AuthUser } from '../auth/session';
import { avatarMessages } from '../i18n/account';
import { settingsFullMessages } from '../i18n/learner';
import { knowledgeMessages } from '../i18n/tools';
import { useUiLanguage } from '../i18n';
import type { SubRouteProps } from '../more';
import { PrimaryButton, QuietButton } from '../more/WebControls';
import { theme } from '../theme';
import { CuIcon } from '../ui/CuIcon';
// Ảnh mẫu đã duyệt từ CuTit và avatar-art của web, nguyên byte WebP để gửi qua hợp đồng avatar.
import presets from './avatarPresets.json';

type Category = 'preset' | 'hair' | 'face' | 'outfit' | 'accessory' | 'backdrop';

const CATEGORIES: readonly Category[] = [
  'preset',
  'hair',
  'face',
  'outfit',
  'accessory',
  'backdrop',
];

const CATEGORY_ICONS: Record<Category, string> = {
  preset: 'm11 2 1.7 5.3L18 9l-5.3 1.7L11 16l-1.7-5.3L4 9l5.3-1.7zM19 14v6m-3-3h6',
  hair: 'M4 18c-2-8 2-14 8-14s10 6 8 14l-4-4-3 2-2-3-4 3z',
  face: 'M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20zM8 10h.01M16 10h.01M8 15q4 4 8 0',
  outfit: 'm8 4-5 3 3 5 2-1v9h8v-9l2 1 3-5-5-3q-4 5-8 0z',
  accessory: 'M2 10h3m14 0h3M5 14V9h5v5zm9 0V9h5v5zM10 10h4',
  backdrop: 'M3 18V6h18v12zM4 16l5-5 3 3 4-4 4 5m-4-6h.01',
};

const BACKDROP_COLORS = ['#dce8d6', '#f5eedc', '#e7e1f1', '#dce8f0'] as const;
const PRESET_BACKDROPS = [0, 2, 0, 0] as const;

export function ownAvatar(owner: AuthUser, signal: AbortSignal): Promise<string | undefined> {
  return send('/v1' + ME_AVATAR_PATH, 'GET', undefined, signal, 'image/webp, image/jpeg', false, {
    getToken: rejected => session.getUserToken(owner, rejected),
  }).then(async response => {
    if (response.status === AVATAR_NO_CONTENT) return;
    const file = await response.blob();
    if (signal.aborted) return;
    return new Promise<string | undefined>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = reject;
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : undefined);
      reader.readAsDataURL(file);
    });
  });
}

export function AvatarPage({ onBack }: SubRouteProps) {
  const t = avatarMessages.useT();
  const ts = settingsFullMessages.useT();
  const tk = knowledgeMessages.useT();
  const lang = useUiLanguage();
  const [owner, setOwner] = useState<AuthUser | null>();
  const [index, setIndex] = useState(0);
  const [backdrop, setBackdrop] = useState(0);
  const [category, setCategory] = useState<Category>('preset');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [hasAvatar, setHasAvatar] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void session
      .info()
      .then(async user => {
        if (controller.signal.aborted) return;
        setOwner(user);
        if (user?.kind === 'account') {
          const avatar = await ownAvatar(user, controller.signal);
          if (!controller.signal.aborted) setHasAvatar(Boolean(avatar));
        }
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  const save = async (remove = false) => {
    if (busy || owner?.kind !== 'account') return;
    setBusy(true);
    setError('');
    try {
      const body = remove ? undefined : AvatarPutBodySchema.parse({ image: presets[index].image });
      const result = await send(
        '/v1' + ME_AVATAR_PATH,
        remove ? 'DELETE' : 'PUT',
        body,
        undefined,
        undefined,
        false,
        { getToken: rejected => session.getAccountToken(owner.userId, rejected) },
      );
      if (result.status !== AVATAR_NO_CONTENT) throw new Error();
      onBack();
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const presetLabel = (label: string, i: number) => {
    if (lang === 'en') {
      return t(`preset${i}` as 'preset0');
    }
    return label === 'Nam' ? tk('gender.male') : label === 'Nữ' ? tk('gender.female') : label;
  };

  const canSave = owner?.kind === 'account';

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* Đầu trang riêng của xưởng chibi */}
      <View style={styles.head}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('back')}
          disabled={busy}
          onPress={onBack}
          style={({ pressed }) => [styles.backBtn, pressed && styles.pressedSoft]}
        >
          <CuIcon id="back" size={18} color={theme.colors.ink} />
        </Pressable>
        <View style={styles.headCopy}>
          <Text style={styles.eyebrow}>{t('intro')}</Text>
          <Text accessibilityRole="header" style={styles.title}>
            {t('name')}
          </Text>
        </View>
      </View>

      {/* Khung xem trước */}
      <View style={styles.stage}>
        <View
          style={[
            styles.artFrame,
            { backgroundColor: BACKDROP_COLORS[backdrop] ?? BACKDROP_COLORS[0] },
          ]}
        >
          <Image
            accessibilityLabel={t('preview')}
            source={{ uri: 'data:image/webp;base64,' + presets[index].image }}
            style={styles.avatar}
            resizeMode="contain"
          />
        </View>
      </View>

      {/* Thanh 6 nhóm tùy chỉnh */}
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={t('category')}
        style={styles.categories}
      >
        {CATEGORIES.map(item => {
          const selected = category === item;
          return (
            <Pressable
              key={item}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected, disabled: busy }}
              disabled={busy}
              onPress={() => setCategory(item)}
              style={[styles.tab, selected && styles.tabSelected]}
            >
              <Svg
                width={20}
                height={20}
                viewBox="0 0 24 24"
                fill="none"
                stroke={theme.colors.ink}
                strokeWidth={1.8}
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <Path d={CATEGORY_ICONS[item]} />
              </Svg>
              <Text style={[styles.tabLabel, selected && styles.tabLabelSelected]} numberOfLines={2}>
                {t(item)}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Nội dung nhóm đang chọn */}
      <View style={styles.group}>
        <Text style={styles.groupLegend}>{t(category)}</Text>

        {category === 'preset' ? (
          <>
            <Text style={styles.presetTip}>{t('presetTip')}</Text>
            <View style={styles.choices}>
              {presets.map((item, i) => {
                const selected = index === i;
                const bg = BACKDROP_COLORS[PRESET_BACKDROPS[i] ?? 0];
                return (
                  <Pressable
                    key={item.label}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected, disabled: busy }}
                    disabled={busy}
                    onPress={() => {
                      setIndex(i);
                      setBackdrop(PRESET_BACKDROPS[i] ?? 0);
                    }}
                    style={[styles.option, selected && styles.optionSelected]}
                  >
                    <View style={[styles.thumbWrap, { backgroundColor: bg }]}>
                      <Image
                        source={{ uri: 'data:image/webp;base64,' + item.image }}
                        style={styles.thumb}
                        resizeMode="contain"
                      />
                    </View>
                    <Text
                      style={[styles.optionLabel, selected && styles.optionLabelSelected]}
                      numberOfLines={2}
                    >
                      {presetLabel(item.label, i)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </>
        ) : category === 'backdrop' ? (
          <View style={styles.choices}>
            {BACKDROP_COLORS.map((color, i) => {
              const selected = backdrop === i;
              return (
                <Pressable
                  key={color}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected, disabled: busy }}
                  disabled={busy}
                  onPress={() => setBackdrop(i)}
                  style={[styles.option, selected && styles.optionSelected]}
                >
                  <View style={[styles.swatch, { backgroundColor: color }]} />
                  <Text
                    style={[styles.optionLabel, selected && styles.optionLabelSelected]}
                    numberOfLines={2}
                  >
                    {t(`backdrop${i}` as 'backdrop0')}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : (
          <Text style={styles.presetTip}>
            {lang === 'en'
              ? 'Full part-by-part mixing is currently available on the web version. Pick a starting style in Styles.'
              : 'Bản di động hiện chọn theo mẫu có sẵn; phối lẻ từng phần đang có trên bản web.'}
          </Text>
        )}
      </View>

      {/* Chân trang */}
      <View style={styles.footer}>
        <Text style={styles.footerHint}>{t(canSave ? 'replace' : 'guest')}</Text>
        <View style={styles.actions}>
          <PrimaryButton
            label={t(busy ? 'saving' : 'save')}
            disabled={!canSave || busy}
            onPress={() => void save()}
            style={styles.saveBtn}
          />
          <QuietButton
            label={t('cancel')}
            disabled={busy}
            onPress={onBack}
            style={styles.cancelBtn}
          />
        </View>
        {canSave && hasAvatar ? (
          <QuietButton
            fullWidth
            label={ts('avatarRemove')}
            disabled={busy}
            onPress={() => void save(true)}
          />
        ) : null}
        {error ? <Text style={styles.errorText}>{error}</Text> : null}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: theme.colors.canvas,
  },
  content: {
    paddingHorizontal: 13,
    paddingTop: 14,
    paddingBottom: 24,
    gap: 14,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  backBtn: {
    width: 44,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  pressedSoft: {
    backgroundColor: theme.colors.surface2,
  },
  headCopy: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  eyebrow: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 1.1,
    color: theme.colors.accentText,
    includeFontPadding: false,
  },
  title: {
    fontFamily: theme.fonts.display,
    fontSize: 27,
    lineHeight: 30,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  stage: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.colors.surface,
  },
  artFrame: {
    width: 204,
    height: 204,
    borderRadius: 45,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatar: {
    width: 204,
    height: 204,
  },
  categories: {
    flexDirection: 'row',
    padding: 4,
    gap: 2,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: 15,
    backgroundColor: theme.colors.surface,
  },
  tab: {
    flex: 1,
    minHeight: 54,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 2,
    paddingVertical: 5,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  tabSelected: {
    borderColor: theme.colors.accentText,
    borderBottomWidth: 2,
    backgroundColor: theme.colors.surface2,
  },
  tabLabel: {
    fontFamily: theme.fonts.body,
    fontSize: 11,
    lineHeight: 12.5,
    color: theme.colors.ink,
    textAlign: 'center',
  },
  tabLabelSelected: {
    fontFamily: theme.fonts.bodyExtraBold,
  },
  group: {
    gap: 8,
  },
  groupLegend: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 15,
    lineHeight: 20,
    color: theme.colors.ink,
  },
  presetTip: {
    fontFamily: theme.fonts.body,
    fontSize: 12.5,
    lineHeight: 18,
    color: theme.colors.inkMuted,
  },
  choices: {
    flexDirection: 'row',
    gap: 6,
  },
  option: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 4,
    paddingTop: 5,
    paddingBottom: 7,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
  },
  optionSelected: {
    borderColor: theme.colors.accentText,
    borderBottomWidth: 2,
    backgroundColor: theme.colors.surface2,
  },
  thumbWrap: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: 7,
    overflow: 'hidden',
  },
  thumb: {
    width: '100%',
    height: '100%',
  },
  swatch: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: theme.colors.line,
  },
  optionLabel: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    lineHeight: 14,
    color: theme.colors.ink,
    textAlign: 'center',
  },
  optionLabelSelected: {
    fontFamily: theme.fonts.bodyExtraBold,
  },
  footer: {
    gap: 10,
  },
  footerHint: {
    fontFamily: theme.fonts.body,
    fontSize: 13.5,
    lineHeight: 19,
    color: theme.colors.inkMuted,
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
  },
  saveBtn: {
    flex: 2,
    alignSelf: 'stretch',
  },
  cancelBtn: {
    flex: 1,
    alignSelf: 'stretch',
  },
  errorText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    color: theme.colors.dangerInk,
  },
});
