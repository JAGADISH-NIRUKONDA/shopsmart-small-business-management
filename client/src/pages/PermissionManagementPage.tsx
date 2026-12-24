import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Loader2,
  Save,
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

export function PermissionManagementPage() {
  const { user: currentUser } = useAuth();
  const [roles, setRoles] = useState<RoleDefinition[]>([]);
  const [users, setUsers] = useState<AdminUserItem[]>([]);

  const [selectedUserId, setSelectedUserId] = useState('');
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
        set.add(perm);
      }
    }
    return Array.from(set);
  }, [roles]);

  const assignablePermissions = useMemo(
    () => allPermissions.filter((perm) => perm !== '*'),
    [allPermissions]
  );

  const currentUserId = currentUser?.userId ?? currentUser?._id;
  const selectedUser = users.find((u) => u.id === selectedUserId);
  const isSelfSelected = Boolean(
    currentUserId && selectedUserId && currentUserId === selectedUserId
  );
  const isSuperAdminSelected = selectedUser?.role === 'SUPER_ADMIN';
  const isEditDisabled = isSaving || isSelfSelected || isSuperAdminSelected;

  const handleSelectUser = (userId: string) => {
    setSelectedUserId(userId);
    setErrorMessage(null);
    setSuccessMessage(null);

    const found = users.find((u) => u.id === userId);
    setSelectedPermissions(found?.permissions ?? []);
  };

  const togglePermission = (permission: string) => {
    if (permission === '*') {
      return;
    }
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

    if (!selectedUser) {
      setErrorMessage('Please select a user.');
      return;
    }
    if (isSelfSelected) {
      setErrorMessage('You cannot modify your own permissions.');
      return;
    }
    if (selectedUser.role === 'SUPER_ADMIN') {
      setErrorMessage('SUPER_ADMIN permissions cannot be modified here.');
      return;
    }

    const validSet = new Set(assignablePermissions);
    const filteredPermissions = selectedPermissions.filter((p) =>
      validSet.has(p)
    );

    setIsSaving(true);
    try {
      const data = await apiService.patch<
        UpdateUserRoleResponse,
        { role: UserRole; permissions: string[] }
      >(`/admin/users/${selectedUser.id}/role`, {
        role: selectedUser.role,
        permissions: filteredPermissions,
      });

      setUsers((prev) =>
        prev.map((u) => (u.id === data.user.id ? data.user : u))
      );
      setSelectedPermissions(data.user.permissions ?? []);
      setSuccessMessage(`Updated permissions for ${data.user.name}.`);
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
        <span>Loading permissions and users...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <div className="p-2.5 rounded-xl bg-indigo-50 text-indigo-600">
          <KeyRound className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-2xl font-bold text-slate-900">
            Permission Management
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Inspect platform permissions and manage user-level permissions.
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
        <section className="bg-white rounded-xl border border-slate-200 shadow-xs p-5 space-y-4">
          <h3 className="text-base font-semibold text-slate-900">
            Available Permission Identifiers
          </h3>
          {allPermissions.length === 0 ? (
            <p className="text-sm text-slate-500">No permissions available.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {allPermissions.map((perm) => (
                <span
                  key={perm}
                  className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-medium bg-slate-100 text-slate-700 border border-slate-200"
                >
                  {perm}
                </span>
              ))}
            </div>
          )}
        </section>

        <section className="bg-white rounded-xl border border-slate-200 shadow-xs p-5">
          <h3 className="text-base font-semibold text-slate-900 mb-4">
            Edit User Permissions
          </h3>

          {users.length === 0 ? (
            <p className="text-sm text-slate-500">No users available.</p>
          ) : (
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              <div>
                <label
                  htmlFor="perm-user-select"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  Select User
                </label>
                <select
                  id="perm-user-select"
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
                  <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
                    Current role:{' '}
                    <span className="font-semibold text-slate-900">
                      {selectedUser.role}
                    </span>
                  </div>

                  <div>
                    <span className="block text-sm font-medium text-slate-700 mb-2">
                      Permissions
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-60 overflow-y-auto p-3 rounded-lg border border-slate-200 bg-slate-50">
                      {assignablePermissions.map((perm) => (
                        <label
                          key={perm}
                          className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={selectedPermissions.includes(perm)}
                            onChange={() => togglePermission(perm)}
                            disabled={isEditDisabled}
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
                      disabled={isEditDisabled}
                      className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                    >
                      {isSaving ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Save className="w-4 h-4" />
                      )}
                      {isSaving ? 'Saving...' : 'Save Permissions'}
                    </button>
                  </div>
                </>
              )}
            </form>
          )}
        </section>
      </div>
    </div>
  );
}

export default PermissionManagementPage;
