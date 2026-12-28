/**
 * @format
 */

import React from 'react';
import { AppRegistry } from 'react-native';
import { name as appName } from './app.json';
import { LegacyUpgradeGate } from './src/migration/LegacyUpgradeGate';

// App synchronously imports settings/store and starts auth/network on mount.
// Do not use a top-level App import: it would race the Android legacy migration.
const loadApp = () => require('./App').default;
const Entry = () => <LegacyUpgradeGate loadApp={loadApp} />;
AppRegistry.registerComponent(appName, () => Entry);
