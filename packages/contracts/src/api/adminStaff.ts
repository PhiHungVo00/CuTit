import { z } from 'zod';
import { EmailSchema, PASSWORD_MAX, UsernameSchema } from './account.js';
import { AdminInviteCodeSchema, StaffRoleSchema, TotpCodeSchema } from './admin.js';
import { UuidSchema } from './wire-formats.js';

export const ADMIN_STAFF_PASSWORD_MIN = 12;
export const AdminStaffIdSchema = UuidSchema;
export const AdminStaffAccountSchema = z.object({
  id: AdminStaffIdSchema,
  username: UsernameSchema,
  email: EmailSchema.nullable(),
  roles: z.array(StaffRoleSchema),
  disabled: z.boolean(),
  totpConfirmed: z.boolean(),
  isSelf: z.boolean()
}).strict();
export const AdminStaffListSchema = z.object({ items: z.array(AdminStaffAccountSchema) }).strict();

export const AdminStaffCreateSchema = z.object({
  username: UsernameSchema,
  email: EmailSchema.optional(),
  role: StaffRoleSchema,
  code: TotpCodeSchema
}).strict();

export const AdminStaffUpdateSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('grant'), role: StaffRoleSchema, code: TotpCodeSchema }).strict(),
  z.object({ action: z.literal('revoke'), role: StaffRoleSchema, code: TotpCodeSchema }).strict(),
  z.object({ action: z.literal('enable'), code: TotpCodeSchema }).strict(),
  z.object({ action: z.literal('disable'), code: TotpCodeSchema }).strict(),
  z.object({ action: z.literal('unlock'), code: TotpCodeSchema }).strict(),
  z.object({ action: z.literal('reset-totp'), code: TotpCodeSchema }).strict(),
  z.object({
    action: z.literal('set-password'),
    password: z.string().min(ADMIN_STAFF_PASSWORD_MIN).max(PASSWORD_MAX),
    code: TotpCodeSchema
  }).strict()
]);

export const AdminStaffDeleteSchema = z.object({ code: TotpCodeSchema }).strict();

export const AdminStaffCreateResultSchema = z.object({
  id: AdminStaffIdSchema,
  temporaryPassword: z.string().min(ADMIN_STAFF_PASSWORD_MIN).max(PASSWORD_MAX),
  inviteCode: AdminInviteCodeSchema
}).strict();
export const AdminStaffUpdateResultSchema = z.object({
  changed: z.boolean(),
  inviteCode: AdminInviteCodeSchema.optional()
}).strict();
export const AdminStaffDeleteResultSchema = z.object({
  id: AdminStaffIdSchema,
  deleted: z.literal(true)
}).strict();

export type AdminStaffAccount = z.infer<typeof AdminStaffAccountSchema>;
export type AdminStaffCreate = z.infer<typeof AdminStaffCreateSchema>;
export type AdminStaffUpdate = z.infer<typeof AdminStaffUpdateSchema>;
export type AdminStaffDelete = z.infer<typeof AdminStaffDeleteSchema>;
export type AdminStaffCreateResult = z.infer<typeof AdminStaffCreateResultSchema>;
export type AdminStaffUpdateResult = z.infer<typeof AdminStaffUpdateResultSchema>;
export type AdminStaffDeleteResult = z.infer<typeof AdminStaffDeleteResultSchema>;
