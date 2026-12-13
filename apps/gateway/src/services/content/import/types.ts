import type { ContentImportJob, ContentImportResult } from '@vietlearning/contracts/api/content-import';

export type ImportFailure = Extract<ContentImportJob, { status: 'failed' }>['error'];
export class ImportReadError extends Error {
  constructor(readonly code: ImportFailure) {
    super(code);
  }
}

export interface RawRow {
  kind: unknown;
  doc: unknown;
}

export interface ImportReader {
  formats: readonly string[];
  read(file: { name: string; bytes: Buffer }): Promise<RawRow[]>;
}

export interface ImportPreview {
  result: ContentImportResult;
  baseline: Record<string, { rev: number; status: string; editedAt: string }>;
}

export const importBlobKey = (id: string) => `content/import/${id}.json`;
