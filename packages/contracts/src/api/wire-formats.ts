import { z } from 'zod';

// Wire IDs were validated by Zod 3 as plain hexadecimal 8-4-4-4-12 strings.
export const UuidSchema = z.guid({
  error: (issue) => issue.code === 'invalid_format' ? 'Invalid uuid' : undefined
});

// The previous timestamp contract allowed omitted seconds and, on the app
// version config only, offsets with or without a colon.
const calendarDate = z.regexes.date.source.slice(1, -1);
const dateTime = calendarDate + /T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?/.source;
const dateTimeError = {
  error: (issue: { code: string }) => issue.code === 'invalid_format' ? 'Invalid datetime' : undefined
};
export const IsoDateTimeSchema = z.stringFormat('datetime', new RegExp('^' + dateTime + 'Z$'), dateTimeError);
export const OffsetDateTimeSchema = z.stringFormat(
  'datetime',
  new RegExp('^' + dateTime + /(?:Z|[+-]\d{2}:?\d{2})$/.source),
  dateTimeError
);

// Validate with WHATWG URL while preserving the original wire string for
// subsequent prefix/length checks and for callers.
export const UrlSchema = z.stringFormat('url', (value) => {
  try {
    new URL(value);
    return true;
  } catch {
    return false;
  }
}, {
  error: (issue) => issue.code === 'invalid_format' ? 'Invalid url' : undefined
});
