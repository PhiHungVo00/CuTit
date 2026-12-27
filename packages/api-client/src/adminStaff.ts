import type { z, ZodTypeAny } from 'zod';
import {
  AdminStaffCreateResultSchema, AdminStaffListSchema, AdminStaffUpdateResultSchema,
  type AdminStaffCreate, type AdminStaffUpdate
} from '@vietlearning/contracts/api/admin-staff';

type AdminStaffTransport = <S extends ZodTypeAny>(
  path: string, method: 'GET' | 'POST', body: unknown, schema: S
) => Promise<z.infer<S>>;

/** Dùng transport đã xác thực của AdminClient để chia sẻ phiên và xử lý refresh. */
export function createAdminStaffClient(request: AdminStaffTransport) {
  return {
    list: () => request('/admin/v1/staff', 'GET', undefined, AdminStaffListSchema),
    create: (body: AdminStaffCreate) => request('/admin/v1/staff', 'POST', body, AdminStaffCreateResultSchema),
    update: (id: string, body: AdminStaffUpdate) =>
      request(`/admin/v1/staff/${encodeURIComponent(id)}`, 'POST', body, AdminStaffUpdateResultSchema)
  };
}

export type AdminStaffClient = ReturnType<typeof createAdminStaffClient>;
