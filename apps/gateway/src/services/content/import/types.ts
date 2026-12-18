import type { ContentImportFormat, ContentImportJob, ContentImportResult } from '@vietlearning/contracts/api/content-import';
import type { ContentAudioUpload } from '@vietlearning/contracts/api';
import { CONTENT_LIMITS } from '../limits.js';

export type ImportFailure = Extract<ContentImportJob, { status: 'failed' }>['error'];
export class ImportReadError extends Error {
  constructor(readonly code: ImportFailure, readonly detail?: string, options?: ErrorOptions) {
    super(code, options);
  }
}

export interface RawRow {
  kind: unknown;
  doc: unknown;
  issue?: Omit<ContentImportResult['errors'][number], 'row'>;
}

export interface ImportReader {
  formats: readonly ContentImportFormat[];
  read(file: { name: string; bytes: Buffer }): Promise<RawRow[]>;
}

export interface ImportPreview {
  result: ContentImportResult;
  baseline: Record<string, { rev: number; status: string; editedAt: string }>;
  assets?: {
    images: Record<number, string>;
    audio: Record<number, { path: string; input: ContentAudioUpload }>;
  };
}

export const importBlobKey = (id: string, format: ContentImportFormat = 'json') => `content/import/${id}.${format}`;
export const importByteLimit = (format: ContentImportFormat) => format === 'zip' ? CONTENT_LIMITS.zipBytes : CONTENT_LIMITS.importFileBytes;
