import { StyleSheet, Text, View } from 'react-native';
import { theme } from '../theme';

export function RemoteScreen() {
  return (
    <View style={styles.container}>
      <Text style={styles.label}>Đang làm</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.canvas,
    padding: theme.spacing.lg,
  },
  label: {
    fontSize: 16,
    fontWeight: '600',
    color: theme.colors.inkMuted,
  },
});
