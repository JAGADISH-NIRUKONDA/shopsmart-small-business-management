import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Boxes,
  Loader2,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import { Link } from 'react-router-dom';

interface InventoryRecord {
  _id: string;
  productId: string;
  quantity: number;
  reservedQuantity: number;
  reorderLevel: number;
  location?: string;
  lastRestockedAt?: string | null;
  updatedAt?: string;
}

const API_BASE =
  (typeof import.meta !== 'undefined' &&
    (import.meta as { env?: { VITE_API_URL?: string } }).env?.VITE_API_URL) ||
  'http://localhost:5000/api';

function getHeaders(): Record<string, string> {
  const token =
    typeof localStorage !== 'undefined' ? localStorage.getItem('token') : null;
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

function getStockStatus(item: InventoryRecord): 'out' | 'low' | 'healthy' {
  if (item.quantity <= 0) return 'out';
  if (item.quantity <= item.reorderLevel) return 'low';
  return 'healthy';
}

export function StockListingPage() {
  const [items, setItems] = useState<InventoryRecord[]>([]);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'healthy' | 'low' | 'out'>('all');
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setErrorMessage(null);

    fetch(`${API_BASE}/inventory`, { headers: getHeaders() })
      .then(async (response) => {
        const body = (await response.json().catch(() => ({}))) as {
          inventory?: InventoryRecord[];
          error?: string;
        };
        if (!response.ok) {
          throw new Error(body.error ?? 'Failed to load stock listing.');
        }
        return body.inventory ?? [];
      })
      .then((records) => {
        if (!cancelled) setItems(records);
      })
      .catch((error) => {
        if (!cancelled) {
          setErrorMessage(
            error instanceof Error ? error.message : 'Failed to load stock listing.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const filteredItems = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return items.filter((item) => {
      const status = getStockStatus(item);
      if (statusFilter !== 'all' && status !== statusFilter) return false;
      if (!normalized) return true;
      return (
        item.productId.toLowerCase().includes(normalized) ||
        (item.location ?? '').toLowerCase().includes(normalized)
      );
    });
  }, [items, query, statusFilter]);

  return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-6">
      <div className="mx-auto max-w-7xl space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Stock Listing</h1>
            <p className="text-sm text-slate-600 mt-1">
              Monitor current quantities, reserved units, and reorder levels.
            </p>
          </div>
          <Link
            to="/inventory/adjust"
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-indigo-700"
          >
            <SlidersHorizontal className="w-4 h-4" />
            Adjust Stock
          </Link>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter by product ID or location..."
              className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as 'all' | 'healthy' | 'low' | 'out')
            }
            aria-label="Filter by stock status"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
          >
            <option value="all">All Stock</option>
            <option value="healthy">In Stock</option>
            <option value="low">Low Stock</option>
            <option value="out">Out of Stock</option>
          </select>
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

        <div className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
          {isLoading ? (
            <div className="flex items-center justify-center py-16 text-slate-500 gap-2 text-sm">
              <Loader2 className="w-4 h-4 animate-spin" />
              Loading stock...
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <Boxes className="w-7 h-7 text-slate-400 mb-2" />
              <p className="text-sm font-medium text-slate-900">
                No matching inventory records
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Product ID</th>
                    <th className="px-4 py-3">Location</th>
                    <th className="px-4 py-3">Quantity</th>
                    <th className="px-4 py-3">Reserved</th>
                    <th className="px-4 py-3">Available</th>
                    <th className="px-4 py-3">Reorder Level</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredItems.map((item) => {
                    const status = getStockStatus(item);
                    const available = Math.max(0, item.quantity - item.reservedQuantity);
                    return (
                      <tr key={item._id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-mono text-xs text-slate-800">
                          {item.productId}
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {item.location || '—'}
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-900">
                          {item.quantity}
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {item.reservedQuantity}
                        </td>
                        <td className="px-4 py-3 font-medium text-indigo-600">
                          {available}
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {item.reorderLevel}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                              status === 'out'
                                ? 'bg-rose-50 text-rose-700'
                                : status === 'low'
                                  ? 'bg-amber-50 text-amber-700'
                                  : 'bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {status === 'out'
                              ? 'Out of Stock'
                              : status === 'low'
                                ? 'Low Stock'
                                : 'In Stock'}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default StockListingPage;
