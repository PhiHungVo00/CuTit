import { AdminRequestError, type AdminClient, type AdminLearnerContentClient } from '@vietlearning/api-client/admin';
import { LEARNER_CONTENT_KINDS, type AuthoringContentKind } from '@vietlearning/contracts/course';
import type { T } from '../i18n';
import { errorText } from '../session';

type AdminContentClient = AdminClient & { learnerContent: AdminLearnerContentClient };
type LearnerContentKind = (typeof LEARNER_CONTENT_KINDS)[number];
type ContentListQuery = Omit<NonNullable<Parameters<AdminClient['contentItems']>[0]>, 'kind'> & { kind?: AuthoringContentKind };
type ContentCreateInput = { kind: Exclude<AuthoringContentKind, 'course'>; doc: Record<string, unknown> };
export type ItemListResponse = Awaited<ReturnType<AdminLearnerContentClient['list']>>;
export type ItemSummary = ItemListResponse['items'][number];
export type ItemDetail = Awaited<ReturnType<AdminLearnerContentClient['detail']>>;
export type DeprecateResult = Awaited<ReturnType<AdminLearnerContentClient['deprecate']>>;
export type DeletionStatus = Awaited<ReturnType<AdminLearnerContentClient['deletionStatus']>>;
export type ContentDeleteResult = Awaited<ReturnType<AdminLearnerContentClient['deleteLesson']>>;

const isLearnerKind = (kind: AuthoringContentKind | undefined): kind is LearnerContentKind =>
  kind !== undefined && (LEARNER_CONTENT_KINDS as readonly string[]).includes(kind);

export function contentApi(client: AdminContentClient) {
  return {
    list: async (q: ContentListQuery = {}): Promise<ItemListResponse> => {
      const { kind, ...rest } = q;
      return kind === undefined || isLearnerKind(kind)
        ? client.learnerContent.list({ ...rest, kind })
        : client.contentItems({ ...rest, kind });
    },
    detail: (id: string): Promise<ItemDetail> => client.learnerContent.detail(id),
    create: async (body: ContentCreateInput): Promise<ItemDetail> => {
      const { kind, doc } = body;
      return isLearnerKind(kind)
        ? client.learnerContent.create({ kind, doc })
        : client.contentCreate({ kind, doc });
    },
    searchFluent: client.contentSearchFluent,
    createFluent: client.contentCreateFluent,
    uploadImage: client.contentUploadImage,
    update: (id: string, doc: Record<string, unknown>, baseRev: number, baseHash: string): Promise<ItemDetail> =>
      client.learnerContent.update(id, { doc, baseRev, baseHash }),
    transition: (id: string, action: 'submit' | 'approve' | 'reject', body: { baseHash: string; reason?: string }): Promise<ItemDetail> =>
      client.learnerContent.transition(id, action, body),
    previewMedia: client.contentMediaPreview,
    deletionStatus: typeof client.learnerContent.deletionStatus === 'function'
      ? (id: string): Promise<DeletionStatus> => client.learnerContent.deletionStatus(id)
      : undefined,
    deleteItem: typeof client.learnerContent.deleteItem === 'function'
      ? (id: string, baseHash: string): Promise<ContentDeleteResult> => client.learnerContent.deleteItem(id, baseHash)
      : undefined,
    deleteLesson: typeof client.learnerContent.deleteLesson === 'function'
      ? (unitId: string, lessonId: string, baseHash: string): Promise<ContentDeleteResult> =>
          client.learnerContent.deleteLesson(unitId, lessonId, baseHash)
      : undefined,
    deprecate: (id: string, baseHash: string): Promise<DeprecateResult> => client.learnerContent.deprecate(id, baseHash),
    restore: typeof client.learnerContent.restore === 'function'
      ? (id: string, baseHash: string): Promise<ItemDetail> => client.learnerContent.restore(id, baseHash)
      : undefined,
    audio: {
      list: client.contentAudio,
      upload: client.contentAudioUpload,
      review: client.contentAudioReview,
      delete: typeof client.contentAudioDelete === 'function' ? client.contentAudioDelete : undefined,
      synthesize: client.contentAudioSynthesize,
      preview: client.contentAudioPreview,
    },
  };
}

type RawContentApi = ReturnType<typeof contentApi>;
export type ContentApi = Omit<RawContentApi, 'deletionStatus' | 'deleteItem' | 'deleteLesson' | 'restore' | 'audio'> & {
  deletionStatus?: (id: string) => Promise<DeletionStatus>;
  deleteItem?: (id: string, baseHash: string) => Promise<ContentDeleteResult>;
  deleteLesson?: (unitId: string, lessonId: string, baseHash: string) => Promise<ContentDeleteResult>;
  restore?: (id: string, baseHash: string) => Promise<ItemDetail>;
  audio: Omit<RawContentApi['audio'], 'delete'> & {
    delete?: AdminClient['contentAudioDelete'];
  };
};
export type ContentAudioApi = ContentApi['audio'];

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
