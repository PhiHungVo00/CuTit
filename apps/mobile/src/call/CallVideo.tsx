import { StyleSheet, View } from 'react-native';
import { RTCView, type MediaStream } from 'react-native-webrtc';
import { theme } from '../theme';

export function RemoteCallVideo({ streams }: { streams: [string, MediaStream][] }) {
  const rows = Array.from({ length: Math.ceil(streams.length / 2) }, (_, i) => streams.slice(i * 2, i * 2 + 2));
  return (
    <View testID="call-remote-video-grid" pointerEvents="none" style={styles.grid}>
      {rows.map(row => (
        <View key={row[0][0]} style={styles.row}>
          {row.map(([id, stream]) => (
            <RTCView
              key={id}
              testID={`call-remote-video-${id}`}
              streamURL={stream.toURL()}
              objectFit="cover"
              zOrder={0}
              style={styles.video}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

export function CallSelfPreview({ stream, mirror }: { stream: MediaStream; mirror: boolean }) {
  return (
    <View style={styles.preview}>
      <RTCView
        testID="call-self-video"
        streamURL={stream.toURL()}
        objectFit="cover"
        zOrder={1}
        mirror={mirror}
        style={styles.video}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { ...StyleSheet.absoluteFill, gap: 2 },
  row: { flex: 1, flexDirection: 'row', gap: 2 },
  video: { flex: 1 },
  preview: {
    width: 88,
    height: 128,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.colors.surface,
    overflow: 'hidden',
  },
});
