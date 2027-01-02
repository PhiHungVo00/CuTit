import type { z, ZodType } from 'zod';
import {
  AdminStaffCreateResultSchema, AdminStaffDeleteResultSchema, AdminStaffListSchema, AdminStaffUpdateResultSchema,
  type AdminStaffCreate, type AdminStaffDelete, type AdminStaffUpdate
} from '@vietlearning/contracts/api/admin-staff';

type AdminStaffTransport = <S extends ZodType>(
  path: string, method: 'GET' | 'POST' | 'DELETE', body: unknown, schema: S
) => Promise<z.infer<S>>;

/** Dùng transport đã xác thực của AdminClient để chia sẻ phiên và xử lý refresh. */
export function createAdminStaffClient(request: AdminStaffTransport) {
  return {
    list: () => request('/admin/v1/staff', 'GET', undefined, AdminStaffListSchema),
    create: (body: AdminStaffCreate) => request('/admin/v1/staff', 'POST', body, AdminStaffCreateResultSchema),
    update: (id: string, body: AdminStaffUpdate) =>
      request(`/admin/v1/staff/${encodeURIComponent(id)}`, 'POST', body, AdminStaffUpdateResultSchema),
    remove: (id: string, body: AdminStaffDelete) =>
      request(`/admin/v1/staff/${encodeURIComponent(id)}`, 'DELETE', body, AdminStaffDeleteResultSchema)
  };
}

export type AdminStaffClient = ReturnType<typeof createAdminStaffClient>;
