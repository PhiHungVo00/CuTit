import { integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import type { Plan } from './questions.js';

// Mô hình thử nghiệm, chỉ được dựng trong DB dùng một lần bởi test/fixtures/diligence-ledger.sql.
// Không nhập vào schema chung hoặc công cụ sinh migration.
const instant = (name: string) => timestamp(name, { withTimezone: true });
export const grants = pgTable('qa_diligence_grants', {
  id: uuid('id').primaryKey(),
  userId: uuid('user_id').notNull(),
  policy: text('policy').notNull(),
  grantedAt: instant('granted_at').notNull()
});
export const attempts = pgTable('qa_diligence_attempts', {
  id: uuid('id').primaryKey(),
  grantId: uuid('grant_id').notNull(),
  requestId: uuid('request_id').notNull(),
  lesson: text('lesson').notNull(),
  release: integer('release').notNull(),
  fingerprint: text('fingerprint').notNull(),
  openedAt: instant('opened_at').notNull(),
  expiresAt: instant('expires_at').notNull(),
  total: integer('total').notNull(),
  firstRight: integer('first_right').notNull().default(0),
  cursor: integer('cursor').notNull().default(0),
  plan: jsonb('plan').$type<Plan>(),
  completedAt: instant('completed_at')
});
export type Attempt = typeof attempts.$inferSelect;
