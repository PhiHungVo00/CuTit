import type { ContentKind } from '@vietlearning/contracts/course';
import { BUNDLE_FIELDS } from '../refs.js';
import { CONTENT_LIMITS } from '../limits.js';
import { ImportReadError, type ImportReader, type RawRow } from './types.js';

const {
  roleplay_scenario: _roleplay, culture_card: _culture, honorific_pair: _honorific,
  dialect_entry: _dialect, app_page: _page, placement_question: _placement, tone_set: _tones,
  pitch_reference: _pitchRefs, ...bundleFields
} = BUNDLE_FIELDS;
export { bundleFields };

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function rowsOf(data: unknown): RawRow[] {
  if (Array.isArray(data)) {
    limit(data.length);
    return data.map((item) => isRecord(item) ? { kind: item.kind, doc: item.doc } : { kind: undefined, doc: undefined });
  }
  if (!isRecord(data)) throw new ImportReadError('invalid_shape');
  const rows: RawRow[] = [];
  function add(kind: ContentKind, items: unknown) {
    if (!Array.isArray(items)) throw new ImportReadError('invalid_shape');
    limit(rows.length + items.length);
    for (const doc of items) rows.push({ kind, doc });
  }

  let fields: Record<string, unknown>;
  if (isRecord(data.course) && Array.isArray(data.course.units)) {
    const { id, units } = data.course;
    rows.push({ kind: 'course', doc: { id, unitIds: units.map((unit) => isRecord(unit) ? unit.id : null) } });
    add('unit', units);
    fields = data;
  } else if (isRecord(data.unit) && isRecord(data.items)) {
    rows.push({ kind: 'unit', doc: data.unit });
    fields = data.items;
  } else {
    throw new ImportReadError('invalid_shape');
  }
  for (const [kind, field] of Object.entries(bundleFields)) {
    if (Object.hasOwn(fields, field)) add(kind as keyof typeof bundleFields, fields[field]);
  }
  return rows;
}

function limit(size: number) {
  if (size > CONTENT_LIMITS.importItems) throw new ImportReadError('too_many_rows');
}

export const jsonReader: ImportReader = {
  formats: ['json'],
  async read({ bytes }) {
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      throw new ImportReadError('invalid_utf8');
    }
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      throw new ImportReadError('invalid_json');
    }
    return rowsOf(data);
  },
};
