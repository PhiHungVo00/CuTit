import { useEffect, useState } from 'react';
import { Image, NativeModules, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { send } from '@vietlearning/api-client';
import {
  AVATAR_MAX_BYTES,
  AVATAR_NO_CONTENT,
  AvatarPutBodySchema,
  ME_AVATAR_PATH,
} from '@vietlearning/contracts/api/avatar';
import { authErrorMessage, session, type AuthUser } from '../auth/session';
import { avatarMessages } from '../i18n/account';
import { settingsFullMessages } from '../i18n/learner';
import { useUiLanguage } from '../i18n';
import type { SubRouteProps } from '../more';
import { PrimaryButton, QuietButton } from '../more/WebControls';
import { useOnlineStatus } from '../shell/networkStatus';
import { theme } from '../theme';
import { CuIcon } from '../ui/CuIcon';
import {
  avatarChoices,
  avatarLayers,
  avatarPresets,
  avatarToggles,
  backdropColors,
  changeChoice,
  encodeChibi,
  exportChibiJpegBase64,
  getCachedChibiPreview,
  hasNativeChibi,
  initialChibi,
  renderChibiPreview,
  sameChoices,
  type AvatarLayer,
  type ChibiChoices,
} from './chibiArt';
// Giữ dự phòng cho môi trường không có module native (iOS / Jest).
import presetsFallback from './avatarPresets.json';

const categories = ['preset', ...avatarLayers] as const;
type Category = (typeof categories)[number];
const presetIds = [0, 1, 2, 3] as const;

const accessoryPictures = {
  hat: require('./avatar-art/items/hat.webp'),
  scarf: require('./avatar-art/items/scarf.webp'),
  glasses: require('./avatar-art/items/glasses.webp'),
  bow: require('./avatar-art/items/bow.webp'),
  flower: require('./avatar-art/items/flower.webp'),
} as const;

const decorationPictures = [
  undefined,
  accessoryPictures.bow,
  accessoryPictures.flower,
] as const;

const cutitPortrait = require('../assets/cutit/cutit-chan-dung.webp');

const CATEGORY_ICONS: Record<Category, string> = {
  preset: 'm11 2 1.7 5.3L18 9l-5.3 1.7L11 16l-1.7-5.3L4 9l5.3-1.7zM19 14v6m-3-3h6',
  hair: 'M4 18c-2-8 2-14 8-14s10 6 8 14l-4-4-3 2-2-3-4 3z',
  face: 'M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20zM8 10h.01M16 10h.01M8 15q4 4 8 0',
  outfit: 'm8 4-5 3 3 5 2-1v9h8v-9l2 1 3-5-5-3q-4 5-8 0z',
  accessory: 'M2 10h3m14 0h3M5 14V9h5v5zm9 0V9h5v5zM10 10h4',
  backdrop: 'M3 18V6h18v12zM4 16l5-5 3 3 4-4 4 5m-4-6h.01',
};

function fallbackImageFor(pick: ChibiChoices): { uri: string } | number {
  const matched = avatarPresets.findIndex(p => sameChoices(p, pick));
  if (matched >= 0 && presetsFallback[matched]) {
    return { uri: 'data:image/webp;base64,' + presetsFallback[matched].image };
  }
  return cutitPortrait;
}

function AvatarBitmap({
  pick,
  large = false,
  accessibilityLabel,
}: {
  pick: ChibiChoices;
  large?: boolean;
  accessibilityLabel?: string;
}) {
  const key = encodeChibi(pick).slice(0, 4) + encodeChibi(pick).slice(5, 8);
  const [uri, setUri] = useState<string | undefined>(() => getCachedChibiPreview(pick));

  useEffect(() => {
    if (!hasNativeChibi) return;
    let keep = true;
    const cached = getCachedChibiPreview(pick);
    if (cached) {
      setUri(cached);
      return;
    }
    void renderChibiPreview(pick)
      .then(next => {
        if (keep) setUri(next);
      })
      .catch(() => undefined);
    return () => {
      keep = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const source = uri ? { uri } : fallbackImageFor(pick);
  return (
    <Image
      accessibilityLabel={accessibilityLabel}
      source={source}
      style={large ? styles.avatar : styles.thumb}
      resizeMode="contain"
    />
  );
}

function AccessoryPicture({ src }: { src?: number }) {
  return (
    <View style={styles.itemBox} accessible={false}>
      {src ? (
        <Image source={src} style={styles.itemImage} resizeMode="contain" />
      ) : (
        <View style={styles.itemEmpty}>
          <View style={styles.itemEmptySlash} />
        </View>
      )}
    </View>
  );
}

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

function chunkRows<T>(list: readonly T[], size: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < list.length; i += size) rows.push(list.slice(i, i + size));
  return rows;
}

export function AvatarPage({ onBack }: SubRouteProps) {
  const t = avatarMessages.useT();
  const ts = settingsFullMessages.useT();
  const lang = useUiLanguage();
  const online = useOnlineStatus();
  const [owner, setOwner] = useState<AuthUser | null>();
  const [pick, setPick] = useState<ChibiChoices>(initialChibi);
  const [category, setCategory] = useState<Category>('preset');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [hasAvatar, setHasAvatar] = useState(false);

  const picker = NativeModules.CuTitMediaPicker as
    | { pickImage(maxEdge: number): Promise<{ uri: string; size: number } | null>; cleanup(uri: string): void }
    | undefined;
  const canPickPhoto = Boolean(picker?.pickImage);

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

  const canSave = owner?.kind === 'account';

  const pickPhoto = async () => {
    if (busy || !canSave || !online || !owner || !picker?.pickImage) return;
    setBusy(true);
    setError('');
    let pickedUri: string | undefined;
    try {
      const picked = await picker.pickImage(256);
      if (!picked) return;
      pickedUri = picked.uri;
      if (picked.size > AVATAR_MAX_BYTES) throw new Error('avatar_too_big');
      const res = await fetch(picked.uri);
      const blob = await res.blob();
      if (blob.size > AVATAR_MAX_BYTES) throw new Error('avatar_too_big');
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = reject;
        reader.onload = () => (typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('read_failed')));
        reader.readAsDataURL(blob);
      });
      const base64 = dataUrl.includes(',') ? dataUrl.slice(dataUrl.indexOf(',') + 1) : dataUrl;
      const body = AvatarPutBodySchema.parse({ image: base64 });
      const result = await send(
        '/v1' + ME_AVATAR_PATH,
        'PUT',
        body,
        undefined,
        undefined,
        false,
        { getToken: rejected => session.getAccountToken(owner.userId, rejected) },
      );
      if (result.status !== AVATAR_NO_CONTENT) throw new Error();
      setHasAvatar(true);
      onBack();
    } catch {
      setError(ts('avatarFail'));
    } finally {
      if (pickedUri) picker.cleanup(pickedUri);
      setBusy(false);
    }
  };

  const save = async (remove = false) => {
    if (busy || !canSave || !online || !owner) return;
    setBusy(true);
    setError('');
    try {
      let body: ReturnType<typeof AvatarPutBodySchema.parse> | undefined;
      if (!remove) {
        let image: string;
        if (hasNativeChibi) {
          image = await exportChibiJpegBase64(pick);
        } else {
          const presetIdx = avatarPresets.findIndex(p => sameChoices(p, pick));
          const fallback = presetsFallback[presetIdx >= 0 ? presetIdx : 0];
          image = fallback.image;
        }
        body = AvatarPutBodySchema.parse({ image, chibi: encodeChibi(pick) });
      }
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
      setError(remove ? authErrorMessage(err) : t('failed'));
    } finally {
      setBusy(false);
    }
  };

  const choices =
    category === 'preset'
      ? presetIds.map(idx => ({
          key: idx,
          label: t(`preset${idx}`),
          next: avatarPresets[idx],
        }))
      : avatarChoices[category as AvatarLayer].map(choice => ({
          key: choice,
          label: t(`${category}${choice}` as Parameters<typeof t>[0]),
          next: changeChoice(pick, category as AvatarLayer, choice),
        }));

  const cols = category === 'accessory' ? 3 : 4;
  const rows = chunkRows(choices, cols);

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
            { backgroundColor: backdropColors[pick.backdrop] },
          ]}
        >
          <AvatarBitmap pick={pick} large accessibilityLabel={t('preview')} />
        </View>
      </View>

      {/* Thanh 6 nhóm tùy chỉnh */}
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={t('category')}
        style={styles.categories}
      >
        {categories.map(item => {
          const selected = category === item;
          return (
            <Pressable
              key={item}
              testID={`avatar-tab-${item}`}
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
          <Text style={styles.presetTip}>{t('presetTip')}</Text>
        ) : null}

        {category === 'accessory' ? (
          <View style={styles.toggles}>
            {avatarToggles.map(key => {
              const checked = pick[key];
              return (
                <Pressable
                  key={key}
                  testID={`avatar-toggle-${key}`}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked, disabled: busy }}
                  disabled={busy}
                  onPress={() => setPick(prev => ({ ...prev, [key]: !prev[key] }))}
                  style={[styles.toggleCard, checked && styles.optionSelected]}
                >
                  <AccessoryPicture src={accessoryPictures[key]} />
                  <View style={styles.itemNameRow}>
                    <View style={[styles.checkbox, checked && styles.checkboxOn]}>
                      {checked ? <Text style={styles.checkMark}>✓</Text> : null}
                    </View>
                    <Text
                      style={[styles.optionLabel, checked && styles.optionLabelSelected]}
                      numberOfLines={2}
                    >
                      {t(key)}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        ) : null}

        <View style={styles.choiceRows}>
          {rows.map((row, rowIdx) => (
            <View key={rowIdx} style={styles.choices}>
              {row.map(({ key, label, next }) => {
                const selected = sameChoices(pick, next);
                return (
                  <Pressable
                    key={key}
                    testID={`avatar-option-${category}-${key}`}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected, disabled: busy }}
                    disabled={busy}
                    onPress={() => setPick(next)}
                    style={[styles.option, selected && styles.optionSelected]}
                  >
                    {category === 'accessory' ? (
                      <AccessoryPicture src={decorationPictures[next.accessory]} />
                    ) : (
                      <View
                        style={[
                          styles.thumbWrap,
                          { backgroundColor: backdropColors[next.backdrop] },
                        ]}
                      >
                        <AvatarBitmap pick={next} />
                      </View>
                    )}
                    <Text
                      style={[styles.optionLabel, selected && styles.optionLabelSelected]}
                      numberOfLines={2}
                    >
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
              {row.length < cols
                ? Array.from({ length: cols - row.length }).map((_, fillerIdx) => (
                    <View key={`empty-${fillerIdx}`} style={styles.optionFiller} />
                  ))
                : null}
            </View>
          ))}
        </View>
      </View>

      {!hasNativeChibi && category !== 'preset' && category !== 'backdrop' ? (
        <Text style={styles.presetTip}>
          {lang === 'en'
            ? 'Live layer mixing requires the Android build with the avatar module.'
            : 'Phối lớp trực tiếp cần bản Android có mô-đun ghép nhân vật.'}
        </Text>
      ) : null}

      {/* Chân trang */}
      <View style={styles.footer}>
        <Text style={styles.footerHint}>{t(!canSave ? 'guest' : !online ? 'offline' : 'replace')}</Text>
        <View style={styles.actions}>
          <PrimaryButton
            label={t(busy ? 'saving' : 'save')}
            disabled={!canSave || !online || busy}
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
        {canSave && canPickPhoto ? (
          <QuietButton
            testID="avatar-pick-photo"
            fullWidth
            label={busy ? ts('avatarBusy') : ts('avatarPick')}
            disabled={!online || busy}
            onPress={() => void pickPhoto()}
          />
        ) : null}
        {canSave && hasAvatar ? (
          <QuietButton
            fullWidth
            label={ts('avatarRemove')}
            disabled={!online || busy}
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
    padding: 10,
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
    minHeight: 50,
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
  toggles: {
    flexDirection: 'row',
    gap: 6,
  },
  toggleCard: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 3,
    paddingTop: 4,
    paddingBottom: 7,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
  },
  itemBox: {
    width: '100%',
    maxWidth: 76,
    height: 56,
    borderRadius: 7,
    backgroundColor: '#eee8da',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  itemImage: {
    width: 64,
    height: 54,
  },
  itemEmpty: {
    width: 23,
    height: 23,
    borderRadius: 11.5,
    borderWidth: 1.5,
    borderColor: '#6b6459',
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemEmptySlash: {
    width: '80%',
    height: 1.5,
    backgroundColor: '#6b6459',
    transform: [{ rotate: '-43deg' }],
  },
  itemNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 2,
  },
  checkbox: {
    width: 12,
    height: 12,
    borderRadius: 2.5,
    borderWidth: 1.2,
    borderColor: theme.colors.inkMuted,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  checkboxOn: {
    borderColor: theme.colors.accentText,
    backgroundColor: theme.colors.accentText,
  },
  checkMark: {
    fontSize: 9,
    lineHeight: 11,
    color: theme.colors.accentInk,
    fontWeight: '700',
  },
  choiceRows: {
    gap: 6,
  },
  choices: {
    flexDirection: 'row',
    gap: 6,
  },
  option: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 3,
    paddingTop: 5,
    paddingBottom: 7,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
  },
  optionFiller: {
    flex: 1,
  },
  optionSelected: {
    borderColor: theme.colors.accentText,
    borderBottomWidth: 2,
    backgroundColor: theme.colors.surface2,
  },
  thumbWrap: {
    width: '100%',
    maxWidth: 74,
    aspectRatio: 1,
    borderRadius: 7,
    overflow: 'hidden',
  },
  thumb: {
    width: '100%',
    height: '100%',
  },
  optionLabel: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    lineHeight: 14,
    color: theme.colors.ink,
    textAlign: 'center',
    flexShrink: 1,
  },
  optionLabelSelected: {
    fontFamily: theme.fonts.bodyExtraBold,
  },
  footer: {
    gap: 8,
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
