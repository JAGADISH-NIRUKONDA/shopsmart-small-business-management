import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  SlidersHorizontal,
} from 'lucide-react';
import { Link } from 'react-router-dom';

interface StockMovement {
  _id: string;
  productId: string;
  type: string;
  quantityChange: number;
  previousQuantity: number;
  newQuantity: number;
  reason?: string;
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

export function StockAdjustmentPage() {
  const [productId, setProductId] = useState('');
  const [type, setType] = useState<'ADJUSTMENT' | 'PURCHASE' | 'SALE' | 'RETURN' | 'DAMAGE'>('ADJUSTMENT');
  const [quantityChange, setQuantityChange] = useState('');
  const [reason, setReason] = useState('');
  const [referenceId, setReferenceId] = useState('');
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const loadMovements = useCallback(async () => {
    try {
      const response = await fetch(`${API_BASE}/inventory/movements?limit=10`, {
        headers: getHeaders(),
      });
      const body = (await response.json().catch(() => ({}))) as {
        movements?: StockMovement[];
      };
      if (response.ok) {
        setMovements(body.movements ?? []);
      }
    } catch {
      // Keep adjustment form usable even if movement list fails
    }
  }, []);

  useEffect(() => {
    void loadMovements();
  }, [loadMovements]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!productId.trim()) {
      setErrorMessage('Product ID is required.');
      return;
    }

    const change = Number(quantityChange);
    if (!quantityChange.trim() || !Number.isFinite(change) || change === 0) {
      setErrorMessage('Quantity change must be a non-zero number.');
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch(`${API_BASE}/inventory/adjust`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({
          productId: productId.trim(),
          type,
          quantityChange: change,
          ...(reason.trim() ? { reason: reason.trim() } : {}),
          ...(referenceId.trim() ? { referenceId: referenceId.trim() } : {}),
        }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        inventory?: { quantity: number };
        error?: string;
      };
      if (!response.ok) {
        throw new Error(body.error ?? 'Failed to adjust stock.');
      }

      setSuccessMessage(
        `Stock updated successfully. New quantity: ${body.inventory?.quantity ?? 'updated'}.`
      );
      setQuantityChange('');
      setReason('');
      setReferenceId('');
      await loadMovements();
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Failed to adjust stock.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-6">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex items-center gap-3">
          <Link
            to="/inventory"
            className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Stock Adjustment</h1>
            <p className="text-sm text-slate-600">
              Use positive numbers to add stock or negative numbers to deduct stock.
            </p>
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          noValidate
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-4"
        >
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

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="adj-product" className="block text-sm font-medium text-slate-700 mb-1.5">
                Product ID *
              </label>
              <input
                id="adj-product"
                type="text"
                value={productId}
                onChange={(e) => setProductId(e.target.value)}
                placeholder="Product ObjectId"
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="adj-type" className="block text-sm font-medium text-slate-700 mb-1.5">
                Movement Type
              </label>
              <select
                id="adj-type"
                value={type}
                onChange={(e) => setType(e.target.value as typeof type)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none"
              >
                <option value="ADJUSTMENT">Manual Adjustment</option>
                <option value="PURCHASE">Purchase Restock</option>
                <option value="RETURN">Customer Return</option>
                <option value="SALE">Sale Deduction</option>
                <option value="DAMAGE">Damage / Loss</option>
              </select>
            </div>

            <div>
              <label htmlFor="adj-qty" className="block text-sm font-medium text-slate-700 mb-1.5">
                Quantity Change *
              </label>
              <input
                id="adj-qty"
                type="number"
                value={quantityChange}
                onChange={(e) => setQuantityChange(e.target.value)}
                placeholder="e.g. 10 or -3"
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="adj-ref" className="block text-sm font-medium text-slate-700 mb-1.5">
                Reference ID (optional)
              </label>
              <input
                id="adj-ref"
                type="text"
                value={referenceId}
                onChange={(e) => setReferenceId(e.target.value)}
                placeholder="PO / Invoice number"
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="adj-reason" className="block text-sm font-medium text-slate-700 mb-1.5">
                Reason
              </label>
              <input
                id="adj-reason"
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Cycle count correction, damaged item, etc."
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex justify-end pt-2 border-t border-slate-200">
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              {isSubmitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <SlidersHorizontal className="w-4 h-4" />
              )}
              Apply Adjustment
            </button>
          </div>
        </form>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="text-base font-semibold text-slate-900 mb-3">
            Recent Movements
          </h2>
          {movements.length === 0 ? (
            <p className="text-sm text-slate-500">No recent movements found.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Product</th>
                    <th className="py-2 pr-3">Type</th>
                    <th className="py-2 pr-3">Change</th>
                    <th className="py-2 pr-3">Balance</th>
                    <th className="py-2">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {movements.map((mov) => (
                    <tr key={mov._id}>
                      <td className="py-2 pr-3 font-mono text-xs text-slate-700">
                        {mov.productId}
                      </td>
                      <td className="py-2 pr-3 font-medium text-slate-900">
                        {mov.type}
                      </td>
                      <td
                        className={`py-2 pr-3 font-semibold ${
                          mov.quantityChange >= 0
                            ? 'text-emerald-600'
                            : 'text-rose-600'
                        }`}
                      >
                        {mov.quantityChange >= 0 ? '+' : ''}
                        {mov.quantityChange}
                      </td>
                      <td className="py-2 pr-3 text-slate-600">
                        {mov.previousQuantity} → {mov.newQuantity}
                      </td>
                      <td className="py-2 text-slate-600">{mov.reason || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default StockAdjustmentPage;
