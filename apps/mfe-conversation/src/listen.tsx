import { useEffect, useRef, useState } from 'react';
import { getDeviceSpeech } from '@vietlearning/native';
import { playSfx } from '@vietlearning/shared/audio';
import { defineMessages, SLOW_FACTOR, speechRate } from '@vietlearning/state';
import { Button, Icon } from '@vietlearning/ui';
import { useT } from './i18n';

/**
 * Đọc bằng TTS của máy: tốc độ M12 × tốc độ gốc của màn (`base`); `slow` = nút nghe chậm (× SLOW_FACTOR, cùng hệ số với
 * coursePlayer của lộ trình). Mỗi MFE giữ bản riêng (Nguyên tắc 7: không import chéo remote).
 */
const speak = async (text: string, base: number, slow = false): Promise<void> => {
  playSfx('cutit-noi'); // báo hiệu Cu Tít sắp nói, trước khi TTS bắt đầu
  await getDeviceSpeech().speak(text, { rate: speechRate(base * (slow ? SLOW_FACTOR : 1)) });
};

export const say = (text: string, base: number, slow = false): Promise<void> =>
  speak(text, base, slow).catch(() => undefined);

/** Nút đọc chậm đặt cạnh nút nghe thường */
export function SlowListen({ text, base, onListen, className = 'min-h-11 min-w-11 shrink-0 rounded-xl border border-line bg-surface-2 px-3 text-lg' }: { text: string; base: number; onListen?: () => void; className?: string }) {
  const t = useT();
  const label = t('listenSlow');
  return (
    <button type="button" aria-label={label} title={label} onClick={() => onListen ? onListen() : void say(text, base, true)} className={className}>
      0.75×
    </button>
  );
}

// Chuỗi riêng của trạng thái thất bại của nút Nghe. Không thay chuỗi đồng ý AI/STT dùng chung.
const listenMessages = defineMessages(
  {
    failure: 'Chưa phát được âm thanh.',
    hint: 'Hãy kiểm tra giọng tiếng Việt trên thiết bị hoặc thử lại.'
  },
  {
    failure: 'Could not play audio.',
    hint: 'Check Vietnamese voices on your device or try again.'
  }
);

/** Giữ nguyên hai nút Nghe; chỉ hiện trạng thái khi lượt phát thật sự thất bại. */
export function ListenControls({ text, base }: { text: string; base: number }) {
  const t = useT();
  const feedback = listenMessages.useT();
  const [failed, setFailed] = useState(false);
  const attempt = useRef(0);

  useEffect(() => {
    setFailed(false);
    return () => { attempt.current++; };
  }, [text, base]);

  const play = async (slow = false) => {
    const current = ++attempt.current;
    setFailed(false);
    try {
      await speak(text, base, slow);
    } catch (error) {
      // Đổi sang lượt khác/dừng là thao tác chủ động, không phải lỗi phát.
      const interrupted = typeof error === 'object' && error !== null && 'code' in error && error.code === 'interrupted';
      if (attempt.current === current && !interrupted) setFailed(true);
    }
  };

  return (
    <div className="flex flex-col gap-2 self-start">
      <div className="flex gap-2 self-start">
        <Button variant="secondary" onClick={() => void play()}>
          <Icon name="loa" size={18} />
          {t('listen')}
        </Button>
        <SlowListen text={text} base={base} onListen={() => void play(true)} className="min-h-11 min-w-11 rounded-xl border border-line bg-surface-2 px-3 text-base" />
      </div>
      {failed && (
        <div role="status" className="text-sm text-danger-ink">
          <p className="m-0">{feedback('failure')}</p>
          <p className="m-0">{feedback('hint')}</p>
        </div>
      )}
    </div>
  );
}
