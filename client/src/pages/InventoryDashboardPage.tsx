import { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Boxes,
  History,
  Loader2,
  PackageX,
  SlidersHorizontal,
} from 'lucide-react';
import { Link } from 'react-router-dom';

interface InventoryItem {
  _id: string;
  productId: string;
  quantity: number;
  reorderLevel: number;
  location?: string;
}

interface StockMovement {
  _id: string;
  productId: string;
  type: string;
  quantityChange: number;
  newQuantity: number;
  reason?: string;
  createdAt?: string;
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

export function InventoryDashboardPage() {
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [lowStock, setLowStock] = useState<InventoryItem[]>([]);
  const [outOfStock, setOutOfStock] = useState<InventoryItem[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setErrorMessage(null);

    Promise.all([
      fetch(`${API_BASE}/inventory`, { headers: getHeaders() }).then((r) => r.json()),
      fetch(`${API_BASE}/inventory/low-stock`, { headers: getHeaders() }).then((r) => r.json()),
      fetch(`${API_BASE}/inventory/out-of-stock`, { headers: getHeaders() }).then((r) => r.json()),
      fetch(`${API_BASE}/inventory/movements?limit=8`, { headers: getHeaders() }).then((r) => r.json()),
    ])
      .then(([invRes, lowRes, outRes, movRes]) => {
        if (cancelled) return;
        setInventory((invRes as { inventory?: InventoryItem[] }).inventory ?? []);
        setLowStock((lowRes as { items?: InventoryItem[] }).items ?? []);
        setOutOfStock((outRes as { items?: InventoryItem[] }).items ?? []);
        setMovements((movRes as { movements?: StockMovement[] }).movements ?? []);
      })
      .catch((error) => {
        if (cancelled) return;
        setErrorMessage(
          error instanceof Error
            ? error.message
            : 'Failed to load inventory dashboard.'
        );
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const totalUnits = inventory.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-6">
      <div className="mx-auto max-w-7xl space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">
              Inventory Manager Dashboard
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Real-time stock health, alerts, and recent stock movements.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              to="/inventory/stock"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <Boxes className="w-4 h-4" />
              View Stock
            </Link>
            <Link
              to="/inventory/adjust"
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-indigo-700"
            >
              <SlidersHorizontal className="w-4 h-4" />
              Adjust Stock
            </Link>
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

        {isLoading ? (
          <div className="flex items-center justify-center py-16 text-slate-500 gap-2 text-sm">
            <Loader2 className="w-4 h-4 animate-spin" />
            Loading inventory dashboard...
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                <p className="text-sm text-slate-500">Tracked SKUs</p>
                <p className="text-3xl font-bold text-slate-900 mt-2">
                  {inventory.length}
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                <p className="text-sm text-slate-500">Total Units in Stock</p>
                <p className="text-3xl font-bold text-indigo-600 mt-2">
                  {totalUnits}
                </p>
              </div>
              <Link
                to="/inventory/alerts"
                className="rounded-2xl border border-amber-200 bg-amber-50/50 p-5 shadow-xs hover:bg-amber-50"
              >
                <div className="flex items-center justify-between text-amber-700">
                  <span className="text-sm font-medium">Low Stock</span>
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <p className="text-3xl font-bold text-amber-800 mt-2">
                  {lowStock.length}
                </p>
              </Link>
              <Link
                to="/inventory/alerts"
                className="rounded-2xl border border-rose-200 bg-rose-50/50 p-5 shadow-xs hover:bg-rose-50"
              >
                <div className="flex items-center justify-between text-rose-700">
                  <span className="text-sm font-medium">Out of Stock</span>
                  <PackageX className="w-4 h-4" />
                </div>
                <p className="text-3xl font-bold text-rose-800 mt-2">
                  {outOfStock.length}
                </p>
              </Link>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                    <History className="w-4 h-4 text-slate-500" />
                    Recent Stock Movements
                  </h2>
                  <Link
                    to="/inventory/stock"
                    className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-700"
                  >
                    See all
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>

                {movements.length === 0 ? (
                  <p className="text-sm text-slate-500 py-8 text-center">
                    No stock movements recorded yet.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-200 text-sm">
                    {movements.map((mov) => (
                      <li key={mov._id} className="py-2.5 flex items-center justify-between">
                        <div>
                          <span className="font-medium text-slate-900">{mov.type}</span>
                          <p className="text-xs text-slate-500">
                            {mov.reason || `Product ${mov.productId.slice(-6)}`}
                          </p>
                        </div>
                        <div className="text-right">
                          <span
                            className={`font-semibold ${
                              mov.quantityChange >= 0
                                ? 'text-emerald-600'
                                : 'text-rose-600'
                            }`}
                          >
                            {mov.quantityChange >= 0 ? '+' : ''}
                            {mov.quantityChange}
                          </span>
                          <p className="text-xs text-slate-500">
                            Bal: {mov.newQuantity}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-500" />
                    Attention Needed
                  </h2>
                  <Link
                    to="/inventory/alerts"
                    className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-700"
                  >
                    View alerts
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>

                {lowStock.length === 0 && outOfStock.length === 0 ? (
                  <p className="text-sm text-emerald-600 py-8 text-center">
                    All stocked items are healthy.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-200 text-sm">
                    {[...outOfStock, ...lowStock].slice(0, 6).map((item) => (
                      <li key={item._id} className="py-2.5 flex items-center justify-between">
                        <span className="font-mono text-xs text-slate-700">
                          {item.productId}
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                            item.quantity <= 0
                              ? 'bg-rose-50 text-rose-700'
                              : 'bg-amber-50 text-amber-700'
                          }`}
                        >
                          {item.quantity <= 0
                            ? 'Out of stock'
                            : `${item.quantity} left (min ${item.reorderLevel})`}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default InventoryDashboardPage;
