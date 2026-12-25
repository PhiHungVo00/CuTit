import { AdminRequestError, type AdminClient } from '@vietlearning/api-client/admin';
import type { T } from '../i18n';
import { errorText } from '../session';

export function contentApi(client: AdminClient) {
  return {
    list: client.contentItems,
    detail: client.contentDetail,
    create: client.contentCreate,
    searchFluent: client.contentSearchFluent,
    createFluent: client.contentCreateFluent,
    uploadImage: client.contentUploadImage,
    update: (id: string, doc: Record<string, unknown>, baseRev: number) => client.contentUpdate(id, { doc, baseRev }),
    transition: client.contentTransition,
    deprecate: client.contentDeprecate,
    audio: {
      list: client.contentAudio,
      upload: client.contentAudioUpload,
      review: client.contentAudioReview,
      synthesize: client.contentAudioSynthesize,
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
      case 'in_use': return t('contentInUse');
      case 'publish_blocked': return t('releaseBlocked');
      case 'intro_dialect': return t('audioIntroDialect');
      case 'invalid_wav': return t('audioInvalidWav');
      case 'too_long': return t('audioTooLong');
      case 'tts_disabled': return t('audioTtsDisabled');
      case 'tts_unavailable': return t('audioTtsUnavailable');
      case 'tts_quota_exhausted': return t('audioTtsQuota');
      case 'tts_bad_output': return t('audioTtsBadOutput');
      case 'image_too_large': return t('mediaTooLarge');
      case 'unsupported_image': return t('mediaUnsupported');
      case 'invalid_image': return t('mediaInvalid');
      case 'invalid_image_fields': return t('mediaRequired');
      case 'content_storage_full': return t('mediaStorageFull');
    }
  }
  return errorText(t, error);
}
