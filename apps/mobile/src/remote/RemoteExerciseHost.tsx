import React, { Component, Suspense } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { getUiLanguage, useUiLanguage } from '../i18n';
import { reportError } from '../monitoring';
import { debugNetwork } from '../networkUrls';
import { ensureExerciseRemoteRegistered } from './setupRemote';

const TAG = 'CuTitRemote';

ensureExerciseRemoteRegistered();

const LazyExercise = React.lazy(() => {
  if (debugNetwork) console.log(`[${TAG}] lazy import exercise/Exercise`);
  return import('exercise/Exercise')
    .then(mod => {
      if (debugNetwork) console.log(`[${TAG}] exercise/Exercise loaded`);
      return mod;
    })
    .catch(error => {
      if (debugNetwork) console.error(`[${TAG}] exercise/Exercise failed`, error);
      throw error;
    });
});

interface BoundaryProps {
  children: React.ReactNode;
  onRetry?: () => void;
}

interface BoundaryState {
  error: Error | null;
}

class RemoteErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    if (debugNetwork) console.error(`[${TAG}] render error`, error, info.componentStack);
    reportError(error, 'screen');
  }

  render() {
    const { error } = this.state;
    if (!error) {
      return this.props.children;
    }

    const en = getUiLanguage() === 'en';
    return (
      <View style={styles.errorBox} testID="remote-error">
        <Text style={styles.errorTitle}>{en ? 'Could not load exercise' : 'Không nạp được bài tập'}</Text>
        <Text style={styles.errorMessage}>
          {__DEV__ ? error.message || String(error) : en ? 'Please try reloading the exercise.' : 'Hãy thử tải lại bài tập.'}
        </Text>
        {__DEV__ && error.stack ? (
          <Text style={styles.errorStack} numberOfLines={8}>
            {error.stack}
          </Text>
        ) : null}
        {this.props.onRetry ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={en ? 'Try again' : 'Thử lại'}
            testID="remote-retry"
            onPress={() => {
              this.setState({ error: null });
              this.props.onRetry?.();
            }}
            style={({ pressed }) => [
              styles.retryButton,
              pressed && styles.retryButtonPressed,
            ]}
          >
            <Text style={styles.retryText}>{en ? 'Try again' : 'Thử lại'}</Text>
          </Pressable>
        ) : null}
      </View>
    );
  }
}

export default function RemoteExerciseHost() {
  const [attempt, setAttempt] = React.useState(0);
  const en = useUiLanguage() === 'en';

  return (
    <RemoteErrorBoundary key={attempt} onRetry={() => setAttempt(v => v + 1)}>
      <Suspense
        fallback={
          <View style={styles.loadingBox} testID="remote-loading">
            <ActivityIndicator size="large" color="#286249" />
            <Text style={styles.loadingText}>{en ? 'Loading exercise…' : 'Đang tải bài tập…'}</Text>
          </View>
        }
      >
        <LazyExercise />
      </Suspense>
    </RemoteErrorBoundary>
  );
}

const styles = StyleSheet.create({
  loadingBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  loadingText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#54645b',
  },
  errorBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    padding: 16,
  },
  errorTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#b83a28',
    textAlign: 'center',
  },
  errorMessage: {
    fontSize: 14,
    color: '#783d32',
    textAlign: 'center',
  },
  errorStack: {
    fontSize: 11,
    color: '#54645b',
    alignSelf: 'stretch',
  },
  retryButton: {
    minHeight: 44,
    paddingHorizontal: 20,
    borderRadius: 12,
    backgroundColor: '#286249',
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryButtonPressed: {
    opacity: 0.8,
  },
  retryText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#fffdf4',
  },
});
