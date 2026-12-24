export interface Product {
  _id: string;
  shopId: string;
  name: string;
  sku: string;
  barcode?: string;
  description?: string;
  categoryId?: string;
  brandId?: string;
  price: number;
  costPrice: number;
  taxRate: number;
  unit: string;
  images: string[];
  lowStockThreshold: number;
  isActive: boolean;
  isArchived: boolean;
  archivedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface ProductListParams {
  page?: number;
  limit?: number;
  categoryId?: string;
  brandId?: string;
  isActive?: boolean;
  includeArchived?: boolean;
  minPrice?: number;
  maxPrice?: number;
  sortBy?: 'createdAt' | 'name' | 'price' | 'sku';
  sortOrder?: 'asc' | 'desc';
}

export interface ProductListResponse {
  products: Product[];
  pagination: Pagination;
}

export interface ProductFormData {
  name: string;
  sku?: string;
  barcode?: string;
  description?: string;
  categoryId?: string;
  brandId?: string;
  price: number;
  costPrice?: number;
  taxRate?: number;
  unit?: string;
  lowStockThreshold?: number;
  isActive?: boolean;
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

export function listProducts(
  params: ProductListParams = {},
  token?: string
): Promise<ProductListResponse> {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== '') {
      query.set(key, String(value));
    }
  });
  const suffix = query.toString() ? `?${query.toString()}` : '';
  return requestJson<ProductListResponse>(`${API_BASE}/products${suffix}`, {
    headers: getHeaders(token),
  });
}

export function searchProducts(
  q: string,
  token?: string
): Promise<{ query: string; products: Product[] }> {
  return requestJson<{ query: string; products: Product[] }>(
    `${API_BASE}/products/search?q=${encodeURIComponent(q)}`,
    { headers: getHeaders(token) }
  );
}

export function getProduct(
  id: string,
  token?: string
): Promise<{ product: Product }> {
  return requestJson<{ product: Product }>(`${API_BASE}/products/${id}`, {
    headers: getHeaders(token),
  });
}

export function createProduct(
  data: ProductFormData,
  token?: string
): Promise<{ product: Product }> {
  return requestJson<{ product: Product }>(`${API_BASE}/products`, {
    method: 'POST',
    headers: getHeaders(token),
    body: JSON.stringify(data),
  });
}

export function updateProduct(
  id: string,
  data: Partial<ProductFormData>,
  token?: string
): Promise<{ product: Product }> {
  return requestJson<{ product: Product }>(`${API_BASE}/products/${id}`, {
    method: 'PATCH',
    headers: getHeaders(token),
    body: JSON.stringify(data),
  });
}

export function archiveProduct(
  id: string,
  token?: string
): Promise<{ message: string; product: Product }> {
  return requestJson<{ message: string; product: Product }>(
    `${API_BASE}/products/${id}`,
    {
      method: 'DELETE',
      headers: getHeaders(token),
    }
  );
}

export function uploadProductImages(
  id: string,
  images: string[],
  token?: string
): Promise<{ images: string[]; product: Product }> {
  return requestJson<{ images: string[]; product: Product }>(
    `${API_BASE}/products/${id}/images`,
    {
      method: 'POST',
      headers: getHeaders(token),
      body: JSON.stringify({ images }),
    }
  );
}
