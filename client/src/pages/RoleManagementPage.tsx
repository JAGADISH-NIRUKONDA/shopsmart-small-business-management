import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Save,
  Shield,
} from 'lucide-react';
import { useAuth, type UserRole } from '../context/AuthContext';
import { apiService, normalizeApiError } from '../services/api';

interface RoleDefinition {
  role: UserRole;
  permissions: string[];
}

interface RolesResponse {
  roles: RoleDefinition[];
}

interface AdminUserItem {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  permissions: string[];
}

interface AdminUsersResponse {
  users: AdminUserItem[];
}

interface UpdateUserRoleResponse {
  user: AdminUserItem;
}

export function RoleManagementPage() {
  const { user: currentUser } = useAuth();
  const [roles, setRoles] = useState<RoleDefinition[]>([]);
  const [users, setUsers] = useState<AdminUserItem[]>([]);

  const [selectedUserId, setSelectedUserId] = useState('');
  const [selectedRole, setSelectedRole] = useState<UserRole | ''>('');
  const [selectedPermissions, setSelectedPermissions] = useState<string[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);

    try {
      const [rolesData, usersData] = await Promise.all([
        apiService.get<RolesResponse>('/admin/roles'),
        apiService.get<AdminUsersResponse>('/admin/users', {
          params: { page: 1, limit: 100 },
        }),
      ]);

      setRoles(rolesData.roles);
      setUsers(usersData.users);
    } catch (err) {
      setErrorMessage(normalizeApiError(err).message);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const allPermissions = useMemo(() => {
    const set = new Set<string>();
    for (const r of roles) {
      for (const perm of r.permissions) {
        if (perm !== '*') {
          set.add(perm);
        }
      }
    }
    return Array.from(set).sort();
  }, [roles]);

  const assignableRoles = useMemo(
    () => roles.filter((r) => r.role !== 'SUPER_ADMIN'),
    [roles]
  );

  const currentUserId = currentUser?.userId ?? currentUser?._id;
  const selectedUser = users.find((u) => u.id === selectedUserId);
  const isSelfSelected = Boolean(
    currentUserId && selectedUserId && currentUserId === selectedUserId
  );

  const handleSelectUser = (userId: string) => {
    setSelectedUserId(userId);
    setErrorMessage(null);
    setSuccessMessage(null);

    const found = users.find((u) => u.id === userId);
    if (found) {
      setSelectedRole(found.role === 'SUPER_ADMIN' ? '' : found.role);
      setSelectedPermissions(found.permissions ?? []);
    } else {
      setSelectedRole('');
      setSelectedPermissions([]);
    }
  };

  const togglePermission = (permission: string) => {
    setSelectedPermissions((prev) =>
      prev.includes(permission)
        ? prev.filter((p) => p !== permission)
        : [...prev, permission]
    );
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!selectedUserId) {
      setErrorMessage('Please select a user.');
      return;
    }
    if (isSelfSelected) {
      setErrorMessage('You cannot modify your own role or permissions.');
      return;
    }
    if (!selectedRole || selectedRole === 'SUPER_ADMIN') {
      setErrorMessage('Please select a valid assignable role.');
      return;
    }

    setIsSaving(true);
    try {
      const data = await apiService.patch<
        UpdateUserRoleResponse,
        { role: UserRole; permissions: string[] }
      >(`/admin/users/${selectedUserId}/role`, {
        role: selectedRole,
        permissions: selectedPermissions,
      });

      setUsers((prev) =>
        prev.map((u) => (u.id === data.user.id ? data.user : u))
      );
      setSuccessMessage(
        `Updated role and permissions for ${data.user.name}.`
      );
    } catch (err) {
      setErrorMessage(normalizeApiError(err).message);
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex items-center justify-center py-16 text-sm font-medium text-slate-600"
      >
        <Loader2 className="w-5 h-5 animate-spin text-indigo-600 mr-2.5" />
        <span>Loading roles and users...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <div className="p-2.5 rounded-xl bg-indigo-50 text-indigo-600">
          <Shield className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-2xl font-bold text-slate-900">Role Management</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Review platform roles and assign roles or permissions to users.
          </p>
        </div>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {successMessage && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700"
        >
          <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{successMessage}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Roles & Permissions Reference */}
        <section className="bg-white rounded-xl border border-slate-200 shadow-xs p-5 space-y-4">
          <h3 className="text-base font-semibold text-slate-900">
            Platform Roles &amp; Permissions
          </h3>
          {roles.length === 0 ? (
            <p className="text-sm text-slate-500">No roles available.</p>
          ) : (
            <div className="space-y-3">
              {roles.map((item) => (
                <div
                  key={item.role}
                  className="rounded-lg border border-slate-200 p-3.5 bg-slate-50"
                >
                  <p className="text-sm font-semibold text-slate-900">
                    {item.role}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {item.permissions.length === 0 ? (
                      <span className="text-xs text-slate-500">
                        No permissions
                      </span>
                    ) : (
                      item.permissions.map((perm) => (
                        <span
                          key={perm}
                          className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-white border border-slate-200 text-slate-700"
                        >
                          {perm}
                        </span>
                      ))
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Assign Role & Permissions Form */}
        <section className="bg-white rounded-xl border border-slate-200 shadow-xs p-5">
          <h3 className="text-base font-semibold text-slate-900 mb-4">
            Assign User Role &amp; Permissions
          </h3>

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div>
              <label
                htmlFor="role-user-select"
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                Select User
              </label>
              <select
                id="role-user-select"
                value={selectedUserId}
                onChange={(e) => handleSelectUser(e.target.value)}
                disabled={isSaving}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
              >
                <option value="">Choose a user...</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.email}) — {u.role}
                  </option>
                ))}
              </select>
            </div>

            {selectedUser && (
              <>
                <div>
                  <label
                    htmlFor="assign-role-select"
                    className="block text-sm font-medium text-slate-700 mb-1.5"
                  >
                    Role
                  </label>
                  <select
                    id="assign-role-select"
                    value={selectedRole}
                    onChange={(e) =>
                      setSelectedRole(e.target.value as UserRole)
                    }
                    disabled={isSaving || isSelfSelected}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none disabled:bg-slate-100"
                  >
                    <option value="">Select role...</option>
                    {assignableRoles.map((r) => (
                      <option key={r.role} value={r.role}>
                        {r.role}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <span className="block text-sm font-medium text-slate-700 mb-2">
                    Permissions
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-60 overflow-y-auto p-3 rounded-lg border border-slate-200 bg-slate-50">
                    {allPermissions.map((perm) => (
                      <label
                        key={perm}
                        className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={selectedPermissions.includes(perm)}
                          onChange={() => togglePermission(perm)}
                          disabled={isSaving || isSelfSelected}
                          className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                        />
                        <span>{perm}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="submit"
                    disabled={isSaving || isSelfSelected}
                    className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                  >
                    {isSaving ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Save className="w-4 h-4" />
                    )}
                    {isSaving ? 'Saving...' : 'Update Role'}
                  </button>
                </div>
              </>
            )}
          </form>
        </section>
      </div>
    </div>
  );
}

export default RoleManagementPage;
