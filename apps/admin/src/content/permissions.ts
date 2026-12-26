import type { StaffRoleValue } from '@vietlearning/contracts/api';

export const canEditContent = (roles: readonly StaffRoleValue[]) =>
  roles.some((role) => role === 'owner' || role === 'editor' || role === 'reviewer');

export const canReviewContent = (roles: readonly StaffRoleValue[]) =>
  roles.some((role) => role === 'owner' || role === 'reviewer');

export const isOwner = (roles: readonly StaffRoleValue[]) => roles.includes('owner');
