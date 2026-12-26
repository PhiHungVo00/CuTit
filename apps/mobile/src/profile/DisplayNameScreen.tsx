import { useEffect, useRef, useState } from 'react';
import { request, type RequestTokenProvider } from '@vietlearning/api-client';
import { DisplayNameSchema, FriendProfileResponseSchema } from '@vietlearning/contracts/api';
import { session } from '../auth/session';
import { DetailButton, DetailCard, DetailField, DetailPage, DetailText } from '../more/DetailParts';
import type { SubRouteProps } from '../more';

export function DisplayNameScreen({ onBack }: SubRouteProps) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [ready, setReady] = useState(false);
  const [revision, setRevision] = useState(0);
  const binding = useRef<{ getToken: RequestTokenProvider; signal: AbortSignal } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const load = async () => {
      if (!(await session.info())) await session.getToken();
      const owner = await session.info();
      if (!owner) throw new Error();
      const getToken: RequestTokenProvider = rejected => session.getUserToken(owner, rejected);
      const profile = await request('/v1/friends/profile', { schema: FriendProfileResponseSchema, getToken, signal });
      if (!signal.aborted) {
        binding.current = { getToken, signal };
        setName(profile.displayName ?? '');
        setReady(true);
      }
    };
    void load().catch(() => { if (!signal.aborted) setError('Chưa tải được tên hiển thị. Kiểm tra mạng rồi thử lại.'); });
    return () => { binding.current = null; controller.abort(); };
  }, [revision]);

  const save = async () => {
    const input = DisplayNameSchema.safeParse(name);
    const options = binding.current;
    if (!options || saving) return;
    if (!input.success) {
      setError("Tên chưa hợp lệ. Dùng 2–24 ký tự: chữ, số, khoảng trắng và . _ - '.");
      return;
    }
    setSaving(true);
    setError('');
    try {
      await request('/v1/friends/profile', { ...options, method: 'PUT', body: { displayName: input.data }, schema: FriendProfileResponseSchema });
      if (!options.signal.aborted) onBack();
    } catch {
      if (!options.signal.aborted) setError('Chưa lưu được tên. Kiểm tra mạng rồi thử lại.');
    } finally {
      if (!options.signal.aborted) setSaving(false);
    }
  };

  return <DetailPage title="Tên hiển thị" eyebrow="Hồ sơ" onBack={onBack}>
    <DetailCard>
      {ready ? <>
        <DetailText>Bạn bè thấy tên này khi học cùng hoặc nhắn tin, nhưng không thấy điểm hay chi tiết bài học. Tên đăng nhập và @tên tìm kiếm không đổi.</DetailText>
        <DetailText title>Tên hiển thị cho bạn bè</DetailText>
        <DetailField accessibilityLabel="Tên hiển thị cho bạn bè" value={name} maxLength={40}
          editable={!saving} onChangeText={value => { setName(value); setError(''); }} />
        <DetailText>2–24 ký tự: chữ, số, khoảng trắng và . _ - '. Không cần tên thật.</DetailText>
        <DetailButton primary label={saving ? 'Đang lưu…' : 'Lưu tên'} disabled={saving || name.trim().length < 2} onPress={() => void save()} />
      </> : error ? <DetailButton label="Thử lại" onPress={() => { setError(''); setRevision(n => n + 1); }} />
        : <DetailText>Đang tải tên hiển thị…</DetailText>}
      {error && <DetailText>{error}</DetailText>}
    </DetailCard>
  </DetailPage>;
}
