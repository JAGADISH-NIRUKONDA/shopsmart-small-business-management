import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Loader2,
  Power,
  Save,
} from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import {
  EMPLOYEE_ROLES,
  getEmployee,
  setEmployeeStatus,
  updateEmployee,
  type Employee,
  type EmployeeRole,
} from '../services/employeeService';

export function EmployeeDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const [employee, setEmployee] = useState<Employee | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [designation, setDesignation] = useState('');
  const [department, setDepartment] = useState('');
  const [role, setRole] = useState<EmployeeRole>('STAFF');
  const [salary, setSalary] = useState('0');
  const [notes, setNotes] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadEmployee = useCallback(async () => {
    if (!id) {
      setErrorMessage('Invalid employee id.');
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);
    try {
      const { employee: fetched } = await getEmployee(id);
      setEmployee(fetched);
      setName(fetched.name);
      setPhone(fetched.phone ?? '');
      setDesignation(fetched.designation ?? '');
      setDepartment(fetched.department ?? '');
      setRole(fetched.role);
      setSalary(String(fetched.salary));
      setNotes(fetched.notes ?? '');
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Failed to load employee.'
      );
    } finally {
      setIsLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadEmployee();
  }, [loadEmployee]);

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!id) return;
    if (!name.trim()) {
      setErrorMessage('Employee name is required.');
      return;
    }

    setIsSaving(true);
    setErrorMessage(null);
    try {
      const { employee: updated } = await updateEmployee(id, {
        name: name.trim(),
        phone: phone.trim(),
        designation: designation.trim(),
        department: department.trim(),
        role,
        salary: Number(salary),
        notes: notes.trim(),
      });
      setEmployee(updated);
      setIsEditing(false);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Failed to update employee.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleStatus = async () => {
    if (!employee) return;
    setIsSaving(true);
    setErrorMessage(null);
    try {
      const { employee: updated } = await setEmployeeStatus(
        employee._id,
        !employee.isActive
      );
      setEmployee(updated);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Failed to update status.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-slate-500 gap-2 text-sm">
        <Loader2 className="w-4 h-4 animate-spin" />
        Loading employee details...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-6">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <Link
              to="/employees"
              className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div>
              <h1 className="text-2xl font-bold text-slate-900">
                {employee?.name ?? 'Employee Details'}
              </h1>
              {employee && (
                <p className="text-sm text-slate-600 font-mono">
                  {employee.employeeCode}
                </p>
              )}
            </div>
          </div>

          {employee && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsEditing((prev) => !prev)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                {isEditing ? 'Cancel' : 'Edit Profile'}
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={() => void handleToggleStatus()}
                className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-white disabled:opacity-60 ${
                  employee.isActive
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-emerald-600 hover:bg-emerald-700'
                }`}
              >
                <Power className="w-4 h-4" />
                {employee.isActive ? 'Deactivate' : 'Activate'}
              </button>
            </div>
          )}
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

        {employee && !isEditing && (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-6">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <div>
                <p className="text-sm text-slate-500">{employee.email}</p>
                <p className="text-lg font-semibold text-slate-900 mt-1">
                  {employee.role.replace(/_/g, ' ')}
                </p>
              </div>
              <span
                className={`inline-flex rounded-full px-3 py-1 text-xs font-medium ${
                  employee.isActive
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {employee.isActive ? 'Active' : 'Inactive'}
              </span>
            </div>

            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 text-sm">
              <div>
                <dt className="text-slate-500">Phone</dt>
                <dd className="font-medium text-slate-900 mt-0.5">
                  {employee.phone || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Designation</dt>
                <dd className="font-medium text-slate-900 mt-0.5">
                  {employee.designation || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Department</dt>
                <dd className="font-medium text-slate-900 mt-0.5">
                  {employee.department || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Salary</dt>
                <dd className="font-medium text-slate-900 mt-0.5">
                  ₹{employee.salary.toLocaleString()}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Joining Date</dt>
                <dd className="font-medium text-slate-900 mt-0.5">
                  {employee.joiningDate
                    ? new Date(employee.joiningDate).toLocaleDateString()
                    : '—'}
                </dd>
              </div>
            </dl>

            <div className="border-t border-slate-200 pt-4">
              <h2 className="text-sm font-semibold text-slate-900 mb-1">Notes</h2>
              <p className="text-sm text-slate-600">
                {employee.notes || 'No notes recorded.'}
              </p>
            </div>
          </div>
        )}

        {employee && isEditing && (
          <form
            onSubmit={handleSave}
            className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-4"
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="det-name" className="block text-sm font-medium text-slate-700 mb-1">
                  Full Name *
                </label>
                <input
                  id="det-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="det-phone" className="block text-sm font-medium text-slate-700 mb-1">
                  Phone
                </label>
                <input
                  id="det-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="det-role" className="block text-sm font-medium text-slate-700 mb-1">
                  Role
                </label>
                <select
                  id="det-role"
                  value={role}
                  onChange={(e) => setRole(e.target.value as EmployeeRole)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {EMPLOYEE_ROLES.map((item) => (
                    <option key={item} value={item}>
                      {item.replace(/_/g, ' ')}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="det-salary" className="block text-sm font-medium text-slate-700 mb-1">
                  Salary
                </label>
                <input
                  id="det-salary"
                  type="number"
                  min="0"
                  value={salary}
                  onChange={(e) => setSalary(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="det-desig" className="block text-sm font-medium text-slate-700 mb-1">
                  Designation
                </label>
                <input
                  id="det-desig"
                  type="text"
                  value={designation}
                  onChange={(e) => setDesignation(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="det-dept" className="block text-sm font-medium text-slate-700 mb-1">
                  Department
                </label>
                <input
                  id="det-dept"
                  type="text"
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="det-notes" className="block text-sm font-medium text-slate-700 mb-1">
                  Notes
                </label>
                <textarea
                  id="det-notes"
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end pt-2 border-t border-slate-200">
              <button
                type="submit"
                disabled={isSaving}
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                <Save className="w-4 h-4" />
                Save Changes
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

export default EmployeeDetailsPage;
