import { AdminRequestError, type AdminClient } from '@vietlearning/api-client/admin';
import type { T } from '../i18n';
import { errorText } from '../session';

export function contentApi(client: AdminClient) {
  return {
    list: client.contentItems,
    detail: client.contentDetail,
    create: client.contentCreate,
    update: (id: string, doc: Record<string, unknown>, baseRev: number) => client.contentUpdate(id, { doc, baseRev }),
    transition: client.contentTransition,
    audio: {
      list: client.contentAudio,
      upload: client.contentAudioUpload,
      review: client.contentAudioReview,
      queue: client.contentAudioQueue,
    },
  };
}

export type ContentApi = ReturnType<typeof contentApi>;
export type ContentAudioApi = ContentApi['audio'];
export type ItemDetail = Awaited<ReturnType<ContentApi['detail']>>;
export type ItemSummary = Awaited<ReturnType<ContentApi['list']>>['items'][number];

export function releaseApi(client: AdminClient) {
  return {
    preview: client.contentReleasePreview,
    history: client.contentReleaseHistory,
    publish: client.contentPublish,
    rollback: client.contentRollback,
  };
}
export type ReleaseApi = ReturnType<typeof releaseApi>;

export function contentError(t: T, error: unknown): string {
  if (error instanceof AdminRequestError) {
    switch (error.code) {
      case 'stale': return t('contentStale');
      case 'self_review': return t('contentSelfReview');
      case 'broken_ref': return t('contentBrokenRef');
      case 'schema': return t('contentInvalid');
      case 'bad_state': return t('contentBadState');
      case 'publish_blocked': return t('releaseBlocked');
      case 'invalid_wav': return t('audioInvalidWav');
      case 'too_long': return t('audioTooLong');
    }
  }
  return errorText(t, error);
}
