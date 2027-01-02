/**
 * @format
 */

import React from 'react';
import { AppRegistry } from 'react-native';
import { name as appName } from './app.json';
import { LegacyUpgradeGate } from './src/migration/LegacyUpgradeGate';
import { installErrorMonitoring } from './src/monitoring';

// Chỉ cài bộ bắt lỗi JS (không import App hay store). Không có DSN hoặc __DEV__ thì bỏ qua.
installErrorMonitoring();

// App synchronously imports settings/store and starts auth/network on mount.
// Do not use a top-level App import: it would race the Android legacy migration.
const loadApp = () => require('./App').default;
const Entry = () => <LegacyUpgradeGate loadApp={loadApp} />;
AppRegistry.registerComponent(appName, () => Entry);
