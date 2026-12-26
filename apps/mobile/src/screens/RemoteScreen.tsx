import { StyleSheet, Text, View } from 'react-native';
import RemoteExerciseHost from '../remote/RemoteExerciseHost';
import { theme } from '../theme';

export function RemoteScreen() {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Bài tập nạp động</Text>
      <View style={styles.host}>
        <RemoteExerciseHost />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.canvas,
    paddingHorizontal: theme.spacing.lg,
    paddingTop: theme.spacing.lg,
    gap: theme.spacing.md,
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    color: theme.colors.heading,
  },
  host: {
    flex: 1,
  },
});
