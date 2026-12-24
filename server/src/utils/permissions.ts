import { UserRole, type UserRoleType } from "../models/User.js";

export interface PermissionUser {
  role?: UserRoleType | null;
  permissions?: readonly string[] | null;
}

export const ROLE_PERMISSIONS: Readonly<Record<UserRoleType, readonly string[]>> =
  {
    [UserRole.SUPER_ADMIN]: ["*"],
    [UserRole.SHOP_OWNER]: [
      "shop:manage",
      "users:manage",
      "inventory:read",
      "inventory:write",
      "sales:read",
      "sales:write",
      "purchases:read",
      "purchases:write",
      "accounting:read",
      "accounting:write",
    ],
    [UserRole.EMPLOYEE]: ["inventory:read", "sales:read", "sales:write"],
    [UserRole.CASHIER]: ["sales:read", "sales:write", "inventory:read"],
    [UserRole.INVENTORY_MANAGER]: ["inventory:read", "inventory:write"],
    [UserRole.SALES_MANAGER]: ["sales:read", "sales:write", "inventory:read"],
    [UserRole.PURCHASE_MANAGER]: [
      "purchases:read",
      "purchases:write",
      "inventory:read",
    ],
    [UserRole.ACCOUNTANT]: [
      "accounting:read",
      "accounting:write",
      "sales:read",
      "purchases:read",
    ],
    [UserRole.CUSTOMER]: ["profile:read", "profile:write"],
  };

export function hasPermission(
  user: PermissionUser | null | undefined,
  permission: string | null | undefined
): boolean {
  if (!user || !permission) {
    return false;
  }

  const normalizedPermission = permission.trim();
  if (!normalizedPermission || !user.role) {
    return false;
  }

  const rolePermissions = ROLE_PERMISSIONS[user.role];
  if (!rolePermissions) {
    return false;
  }

  if (
    rolePermissions.includes("*") ||
    rolePermissions.includes(normalizedPermission)
  ) {
    return true;
  }

  if (Array.isArray(user.permissions)) {
    return user.permissions.includes(normalizedPermission);
  }

  return false;
}
