import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { dayKey, deviceSettingsStore, setDeviceSettings } from '@vietlearning/state';
import BubbleIntro from './BubbleIntro';

// Sau phần giới thiệu, đợi lần mở app tiếp theo, kể cả khi đổi tab rồi quay lại Học.
let showedIntro = false;

export default function CuTitBubble() {
  const [day] = useState(() => dayKey(new Date()));
  const [message, setMessage] = useState(() => {
    const { seenBubbleIntro, lastHomeReminderDay } = deviceSettingsStore.getState();
    if (!seenBubbleIntro) return 'intro';
    if (!showedIntro && lastHomeReminderDay !== day) return 'reminder';
    return null;
  });

  useEffect(() => {
    if (message === 'intro') showedIntro = true;
    if (message === 'reminder') setDeviceSettings({ lastHomeReminderDay: day });
  }, [message, day]);

  if (!message) return null;
  return createPortal(
    <BubbleIntro
      reminder={message === 'reminder'}
      onClose={() => {
        if (message === 'intro') setDeviceSettings({ seenBubbleIntro: true });
        setMessage(null);
      }}
    />,
    document.body
  );
}
