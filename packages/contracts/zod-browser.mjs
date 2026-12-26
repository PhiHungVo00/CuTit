import { config } from 'zod/v4';

// CSP cấm new Function. Tắt JIT trước khi các module nhập Zod tạo schema.
config({ jitless: true });

export { default, z } from 'zod/v4';
export * from 'zod/v4';
