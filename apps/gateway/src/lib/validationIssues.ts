import { z } from 'zod';
import { defaultErrorMap, getParsedType, type ZodIssueOptionalMessage } from 'zod/v3';

const englishError = z.locales.en().localeError;
type ValidationIssue = { code: string; path: (string | number)[]; message: string; [key: string]: unknown };

/** Giữ định dạng lỗi Zod 3 mà không đưa trường input của Zod 4 vào phản hồi. */
export function validationIssues(error: { issues: readonly z.core.$ZodIssue[] }): ValidationIssue[] {
  return error.issues.flatMap<ValidationIssue>((rawIssue) => {
    const { input, ...issue } = rawIssue;
    const path = issue.path.filter((key): key is string | number => typeof key !== 'symbol');
    const received = getParsedType(input);
    const legacy = (details: Omit<ZodIssueOptionalMessage, 'path'> & Record<string, unknown>) => ({
      ...details,
      path,
      message: issue.message === englishError({ ...rawIssue, input } as Parameters<typeof englishError>[0])
        ? defaultErrorMap({ ...details, path } as ZodIssueOptionalMessage, { data: input, defaultError: issue.message }).message
        : issue.message
    });
    switch (issue.code) {
      case 'invalid_type':
        return legacy(issue.expected === 'int' && typeof input === 'number'
          ? { code: 'invalid_type', expected: 'integer', received: 'float' }
          : { code: 'invalid_type', expected: issue.expected, received });
      case 'invalid_format':
        return legacy({ code: 'invalid_string', validation: issue.format === 'guid' ? 'uuid' : issue.format });
      case 'invalid_value': {
        if (issue.values.length === 1) return legacy({ code: 'invalid_literal', expected: issue.values[0] });
        if (typeof input !== 'string') {
          return legacy({ code: 'invalid_type', expected: issue.values.map((value) => `'${String(value)}'`).join(' | '), received });
        }
        return legacy({ code: 'invalid_enum_value', options: issue.values, received: input });
      }
      case 'too_big':
      case 'too_small':
        return legacy({
          code: issue.code,
          ...(issue.code === 'too_big' ? { maximum: issue.maximum } : { minimum: issue.minimum }),
          type: issue.origin,
          inclusive: issue.inclusive,
          exact: issue.exact ?? false
        });
      case 'unrecognized_keys':
        return legacy({ code: issue.code, keys: issue.keys });
      case 'invalid_union':
        if (issue.discriminator !== undefined && 'options' in issue && issue.options !== undefined) {
          return legacy({ code: 'invalid_union_discriminator', options: issue.options });
        }
        return legacy({
          code: issue.code,
          unionErrors: issue.errors.map((issues) => ({ issues: validationIssues({ issues }), name: 'ZodError' }))
        });
      case 'invalid_key':
        return validationIssues({ issues: issue.issues.map((keyIssue) => ({ ...keyIssue, path: [...path, ...keyIssue.path] })) });
      default:
        return { ...issue, path };
    }
  });
}
