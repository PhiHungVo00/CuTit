import { useState } from 'react';
import { dayKey, useLearningState } from '../lesson/learningStore';
import { useUiLanguage } from '../i18n';
import { ProfileInsights } from '../profile/ProfileInsights';
import { canScheduleStudyReminders, requestStudyReminderPermission, syncStudyReminders } from '../lesson/studyReminders';
import { pathMessages } from '../i18n/messages';
import { DetailPage, DetailText } from './DetailParts';
import { dailyGoalOptions, updateDeviceSettings, useDeviceSettings } from './deviceSettings';
import type { SubRouteProps } from './index';
import { PrefRadioGroup, QuietButton, SettingPaper, WebField } from './WebControls';

export function PathMorePage({ onBack, open }: SubRouteProps) {
  const t = pathMessages.useT();
  const { onboarding } = useLearningState();
  const en = useUiLanguage() === 'en';
  return (
    <DetailPage zone="trail" title={t('more')} onBack={onBack}>
      <SettingPaper>
        <QuietButton fullWidth label={en ? 'Progress' : 'Tiến độ'} onPress={() => open('/tien-do')} />
        {!onboarding && <QuietButton fullWidth label={en ? 'Find your level' : 'Tìm trình độ phù hợp'} onPress={() => open('/bat-dau')} />}
        <QuietButton fullWidth label={en ? 'Achievements and daily goal' : 'Thành tích và mục tiêu'} onPress={() => open('/muc-tieu')} />
      </SettingPaper>
    </DetailPage>
  );
}

export function DailyGoalPage({ onBack, open }: SubRouteProps) {
  const en = useUiLanguage() === 'en';
  const { dailyGoal } = useDeviceSettings();
  const { studySecondsByDay, xpByDay, frozenDays, badges, freezes } = useLearningState();
  const [error, setError] = useState(false);
  const now = new Date();
  const minutes = Math.floor((studySecondsByDay[dayKey(now)] ?? 0) / 60);
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay() + 6) % 7);
  const week = Array.from({ length: 7 }, (_, offset) => new Date(
    monday.getFullYear(), monday.getMonth(), monday.getDate() + offset,
  ));
  const formatter = new Intl.DateTimeFormat(en ? 'en' : 'vi', { weekday: 'short' });
  return (
    <DetailPage zone="trail" title={en ? 'Achievements and daily goal' : 'Thành tích và mục tiêu'} onBack={onBack}>
      <SettingPaper>
        <DetailText title>{en ? 'This week' : 'Tuần này'}</DetailText>
        <DetailText>{en ? `${freezes} streak freezes` : `${freezes} lượt giữ chuỗi`}</DetailText>
        {week.map(date => {
          const key = dayKey(date);
          const studied = (xpByDay[key] ?? 0) > 0;
          const status = studied ? (en ? 'Studied' : 'Đã học') : frozenDays.includes(key) ? (en ? 'Streak protected' : 'Đã giữ chuỗi') : '—';
          return <DetailText key={key}>{formatter.format(date)} · {status}</DetailText>;
        })}
        <QuietButton fullWidth label={en ? 'See progress' : 'Xem tiến độ'} onPress={() => open('/tien-do')} />
      </SettingPaper>
      <ProfileInsights xpByDay={xpByDay} badges={badges} />
      <SettingPaper>
        <DetailText>{en ? `Today · ${minutes} / ${dailyGoal} minutes` : `Hôm nay · ${minutes} / ${dailyGoal} phút`}</DetailText>
        <PrefRadioGroup legend={en ? 'Daily goal' : 'Mục tiêu mỗi ngày'} value={String(dailyGoal)}
          options={dailyGoalOptions.map(goal => ({ value: String(goal), label: en ? `${goal} min` : `${goal} phút` }))}
          onChange={value => {
            const goal = dailyGoalOptions.find(option => String(option) === value);
            if (!goal) return;
            setError(false);
            void updateDeviceSettings({ dailyGoal: goal }).catch(() => setError(true));
          }} />
        {error && <DetailText>{en ? 'Could not save the goal.' : 'Chưa lưu được mục tiêu.'}</DetailText>}
      </SettingPaper>
      {canScheduleStudyReminders && <StudyReminderSettings />}
    </DetailPage>
  );
}

function StudyReminderSettings() {
  const en = useUiLanguage() === 'en';
  const { studyReminder } = useDeviceSettings();
  const [time, setTime] = useState(() => {
    const minutes = studyReminder ?? 19 * 60;
    return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const title = en ? 'Study reminders' : 'Nhắc học';
  const clockLabel = en ? 'Reminder time (HH:MM)' : 'Giờ nhắc (HH:MM)';
  const save = async (enabled: boolean) => {
    if (busy) return;
    const match = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
    const hour = Number(match?.[1]);
    const minute = Number(match?.[2]);
    if (enabled && (!match || hour < 7 || hour >= 22 || minute >= 60)) {
      setError(en ? 'Choose a time from 07:00 to 21:59.' : 'Chọn giờ từ 07:00 đến 21:59.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (enabled && !(await requestStudyReminderPermission())) {
        setError(en ? 'Allow notifications in device settings.' : 'Hãy cho phép thông báo trong cài đặt thiết bị.');
        return;
      }
      await updateDeviceSettings({ studyReminder: enabled ? hour * 60 + minute : null });
      await syncStudyReminders();
    } catch {
      setError(en ? 'Could not update reminders.' : 'Chưa cập nhật được lịch nhắc.');
    } finally {
      setBusy(false);
    }
  };

  return <SettingPaper>
    <DetailText title>{title}</DetailText>
    <DetailText>{clockLabel} · 07:00–21:59</DetailText>
    <WebField value={time} onChangeText={setTime} editable={!busy} maxLength={5}
      accessibilityLabel={clockLabel} />
    <QuietButton fullWidth label={studyReminder === null ? (en ? 'Enable reminders' : 'Bật nhắc học') :
      (en ? 'Save reminder time' : 'Lưu giờ nhắc')} disabled={busy} onPress={() => void save(true)} />
    {studyReminder !== null && <QuietButton fullWidth label={en ? 'Turn off reminders' : 'Tắt nhắc học'}
      disabled={busy} onPress={() => void save(false)} />}
    {!!error && <DetailText>{error}</DetailText>}
  </SettingPaper>;
}