import type { RawEvent } from '@vietlearning/shared/monitoring';

export interface ParsedSentryDsn {
  endpoint: string;
}

const DSN_RE =
  /^https:\/\/([A-Za-z0-9]+)@([A-Za-z0-9.-]+(?::(\d{1,5}))?)((?:\/[A-Za-z0-9._-]+)*)\/(\d+)\/?$/;

function isValidHost(hostWithPort: string, portText?: string): boolean {
  const host = portText ? hostWithPort.slice(0, -(portText.length + 1)) : hostWithPort;
  if (!host || host.startsWith('.') || host.endsWith('.') || host.includes('..')) {
    return false;
  }
  if (host.startsWith('-') || host.endsWith('-')) {
    return false;
  }
  if (portText !== undefined) {
    const port = Number(portText);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return false;
    }
  }
  return true;
}

/**
 * Chuyển DSN Sentry sang URL envelope v7:
 * `https://<host>/api/<projectId>/envelope/?sentry_key=<key>&sentry_version=7`
 */
export function parseSentryDsn(raw: string | undefined): ParsedSentryDsn | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const dsn = raw.trim();
  if (!dsn || /[\u0000-\u001f\u007f\s\\]/.test(dsn)) {
    return null;
  }
  const match = DSN_RE.exec(dsn);
  if (!match) {
    return null;
  }
  const [, key, host, portText, pathPrefix, projectId] = match;
  if (!isValidHost(host, portText)) {
    return null;
  }
  return {
    endpoint: `https://${host}${pathPrefix}/api/${projectId}/envelope/?sentry_key=${key}&sentry_version=7`,
  };
}

/** Sinh mã sự kiện 32 ký tự hex chữ thường (không phụ thuộc node:crypto). */
export function makeEventId(): string {
  const hex = '0123456789abcdef';
  let id = '';
  for (let i = 0; i < 32; i++) {
    id += hex[Math.floor(Math.random() * 16)];
  }
  return id;
}

/** Đếm số byte UTF-8 thuần JS (tương thích Hermes/JSC/Jest không cần TextEncoder hay Buffer). */
export function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < value.length ? value.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

/**
 * Đóng gói sự kiện đã lọc theo giao thức Sentry Envelope.
 * Cố ý không ghi trường `dsn` vào header để thân envelope không chứa URL.
 */
export function buildEnvelope(event: RawEvent, sentAt = new Date().toISOString()): string {
  const eventId = event.event_id ?? makeEventId();
  const payload = JSON.stringify(event);
  const header = JSON.stringify({ event_id: eventId, sent_at: sentAt });
  const itemHeader = JSON.stringify({ type: 'event', length: utf8ByteLength(payload) });
  return `${header}\n${itemHeader}\n${payload}`;
}
