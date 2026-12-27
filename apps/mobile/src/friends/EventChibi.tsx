/**
 * Ảnh chibi trên bảng điểm sự kiện — chuyển từ `apps/mfe-learner/src/events/EventChibi.tsx`
 * (tương tự cách dựng trong `apps/mobile/src/more/EventPrivacyPage.tsx`).
 */
import { useEffect, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { decodeChibi, hasNativeChibi, renderChibiPreview } from '../profile/chibiArt';
import { theme } from '../theme';

const cutitWave = require('../assets/cutit/cutit-chao.webp');

function AliasLeaf() {
  return (
    <Svg
      width={24}
      height={24}
      viewBox="0 0 24 24"
      fill="none"
      stroke={theme.colors.ink}
      strokeWidth={1.5}
      strokeLinecap="round"
    >
      <Path d="M5 16C2 5 11 4 20 4c0 9-2 16-12 15M4 20l11-11" />
    </Svg>
  );
}

/** Không tra cứu ảnh theo người dùng. Chỉ dựng bằng bộ phận và nền đã lưu từ xưởng. */
export function EventChibi({
  avatar,
  size = 36,
}: {
  avatar: string | null | undefined;
  size?: number;
}) {
  const [src, setSrc] = useState<string>();

  useEffect(() => {
    if (!avatar || !hasNativeChibi) {
      setSrc(undefined);
      return;
    }
    let live = true;
    try {
      const pick = decodeChibi(avatar);
      void renderChibiPreview(pick)
        .then(uri => {
          if (live) setSrc(uri);
        })
        .catch(() => {
          if (live) setSrc(undefined);
        });
    } catch {
      setSrc(undefined);
    }
    return () => {
      live = false;
    };
  }, [avatar]);

  return (
    <View
      accessible={false}
      style={[
        styles.circle,
        { width: size, height: size, borderRadius: size / 2 },
      ]}
    >
      {avatar === undefined ? (
        <AliasLeaf />
      ) : avatar === null ? (
        <Image
          source={cutitWave}
          style={{ width: size, height: size }}
          resizeMode="cover"
          accessibilityIgnoresInvertColors
        />
      ) : src ? (
        <Image
          source={{ uri: src }}
          style={{ width: size, height: size }}
          resizeMode="cover"
          accessibilityIgnoresInvertColors
        />
      ) : (
        <AliasLeaf />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  circle: {
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    backgroundColor: theme.colors.surface2,
  },
});
