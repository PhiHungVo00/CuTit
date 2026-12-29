import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.androidBridge = {};
const { Capacitor } = await import('@capacitor/core');
Capacitor.PluginHeaders = [{
  name: 'LocalNotifications',
  methods: [
    { name: 'cancel', rtype: 'promise' },
    { name: 'schedule', rtype: 'promise' }
  ]
}];

const { getLocalReminders, REMINDER_IDS } = await import('../dist/reminders.js');

test('Android gửi bộ biểu tượng Cu Tít cùng từng mốc nhắc học', async () => {
  const calls = [];
  Capacitor.nativePromise = async (plugin, method, options) => {
    calls.push([plugin, method, options]);
  };
  const first = { id: 7001, at: new Date('2026-12-27T01:00:00Z'), title: 'Nhắc học', body: 'Cu Tít đợi bạn' };
  const second = { ...first, id: 7002, at: new Date('2026-12-28T01:00:00Z') };
  await getLocalReminders().schedule([first, second]);

  assert.deepEqual(calls, [
    ['LocalNotifications', 'cancel', { notifications: REMINDER_IDS.map((id) => ({ id })) }],
    ['LocalNotifications', 'schedule', {
      notifications: [first, second].map(({ id, at, title, body }) => ({
        id,
        title,
        body,
        smallIcon: 'ic_stat_study_reminder',
        largeIcon: 'cutit_nhac_hoc',
        iconColor: '#286249',
        schedule: { at, allowWhileIdle: true }
      }))
    }]
  ]);
});
