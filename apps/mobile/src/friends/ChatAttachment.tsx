import { useEffect, useState } from 'react';
import { Image } from 'react-native';
import { gatewayBaseUrl } from '@vietlearning/api-client';
import type { Message } from '@vietlearning/contracts/api/chat-social';
import { playRemoteAudio } from '../audio/playSample';
import { DetailButton, DetailText } from '../more/DetailParts';
import { social, useSocialAction } from './SocialRoutes';

type Attachment = NonNullable<Message['attachment']>;

export function ChatAttachment({ attachment }: { attachment: Attachment }) {
  const { id, media, width = 240, height = 180 } = attachment;
  const action = useSocialAction();
  const [image, setImage] = useState<string>();
  const [failed, setFailed] = useState(false);
  const loadUrl = async (signal: AbortSignal) => {
    const { url } = await social.attachmentUrl(id, signal);
    return url.startsWith('/') ? gatewayBaseUrl() + url : url;
  };
  const load = () => void action.run(async signal => {
    const url = await loadUrl(signal);
    if (signal.aborted) return;
    setFailed(false);
    if (media === 'image') setImage(url);
    else await playRemoteAudio(url);
  });
  useEffect(() => { if (media === 'image') load(); }, [id, media]);

  if (media === 'image' && image && !failed) {
    return <Image accessibilityLabel="Ảnh trong tin nhắn" source={{ uri: image }}
      style={{ width: Math.min(220, width), aspectRatio: width / height, borderRadius: 12 }}
      resizeMode="contain" onError={() => setFailed(true)} />;
  }
  return <>
    {(failed || action.notice) && <DetailText>Chưa tải được tệp đính kèm.</DetailText>}
    <DetailButton label={action.busy ? 'Đang tải…' : media === 'voice' ? 'Nghe tin nhắn thoại' : 'Tải lại ảnh'}
      disabled={action.busy} onPress={load} />
  </>;
}
