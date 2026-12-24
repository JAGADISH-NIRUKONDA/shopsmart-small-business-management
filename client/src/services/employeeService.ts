export type EmployeeRole =
  | 'MANAGER'
  | 'CASHIER'
  | 'INVENTORY_MANAGER'
  | 'SALES_MANAGER'
  | 'PURCHASE_MANAGER'
  | 'ACCOUNTANT'
  | 'STAFF';

export const EMPLOYEE_ROLES: EmployeeRole[] = [
  'MANAGER',
  'CASHIER',
  'INVENTORY_MANAGER',
  'SALES_MANAGER',
  'PURCHASE_MANAGER',
  'ACCOUNTANT',
  'STAFF',
];

export interface Employee {
  _id: string;
  shopId: string;
  userId?: string;
  employeeCode: string;
  name: string;
  email: string;
  phone?: string;
  designation?: string;
  department?: string;
  role: EmployeeRole;
  salary: number;
  joiningDate?: string;
  isActive: boolean;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface EmployeeFormData {
  name: string;
  email: string;
  employeeCode?: string;
  phone?: string;
  designation?: string;
  department?: string;
  role?: EmployeeRole;
  salary?: number;
  joiningDate?: string;
  notes?: string;
}

const API_BASE =
  (typeof import.meta !== 'undefined' &&
    (import.meta as { env?: { VITE_API_URL?: string } }).env?.VITE_API_URL) ||
  'http://localhost:5000/api';

function getHeaders(token?: string): Record<string, string> {
  const authToken =
    token ??
    (typeof localStorage !== 'undefined' ? localStorage.getItem('token') : null);
  return {
    'Content-Type': 'application/json',
    ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
  };
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const body = (await response.json().catch(() => ({}))) as T & {
    error?: string;
  };
  if (!response.ok) {
    throw new Error(body.error ?? `Request failed (${response.status})`);
  }
  return body;
}

export function listEmployees(
  params: {
    page?: number;
    limit?: number;
    role?: string;
    isActive?: boolean;
    q?: string;
  } = {},
  token?: string
): Promise<{ employees: Employee[]; pagination: Pagination }> {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== '') {
      query.set(key, String(value));
    }
  });
  const suffix = query.toString() ? `?${query.toString()}` : '';
  return requestJson<{ employees: Employee[]; pagination: Pagination }>(
    `${API_BASE}/employees${suffix}`,
    { headers: getHeaders(token) }
  );
}

export function getEmployee(
  id: string,
  token?: string
): Promise<{ employee: Employee }> {
  return requestJson<{ employee: Employee }>(`${API_BASE}/employees/${id}`, {
    headers: getHeaders(token),
  });
}

export function createEmployee(
  data: EmployeeFormData,
  token?: string
): Promise<{ employee: Employee }> {
  return requestJson<{ employee: Employee }>(`${API_BASE}/employees`, {
    method: 'POST',
    headers: getHeaders(token),
    body: JSON.stringify(data),
  });
}

export function updateEmployee(
  id: string,
  data: Partial<EmployeeFormData>,
  token?: string
): Promise<{ employee: Employee }> {
  return requestJson<{ employee: Employee }>(`${API_BASE}/employees/${id}`, {
    method: 'PATCH',
    headers: getHeaders(token),
    body: JSON.stringify(data),
  });
}

export function setEmployeeStatus(
  id: string,
  isActive: boolean,
  token?: string
): Promise<{ message: string; employee: Employee }> {
  return requestJson<{ message: string; employee: Employee }>(
    `${API_BASE}/employees/${id}/status`,
    {
      method: 'PATCH',
      headers: getHeaders(token),
      body: JSON.stringify({ isActive }),
    }
  );
}
