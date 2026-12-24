import { useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, ArrowLeft, Loader2, Save } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { getProduct, updateProduct } from '../services/productService';

const BARCODE_REGEX = /^[A-Za-z0-9-]{4,32}$/;

export function EditProductPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [barcode, setBarcode] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [costPrice, setCostPrice] = useState('0');
  const [taxRate, setTaxRate] = useState('0');
  const [unit, setUnit] = useState('pcs');
  const [lowStockThreshold, setLowStockThreshold] = useState('10');
  const [categoryId, setCategoryId] = useState('');
  const [brandId, setBrandId] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!id) {
      setErrorMessage('Invalid product id.');
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    setErrorMessage(null);

    getProduct(id)
      .then(({ product }) => {
        if (cancelled) return;
        setName(product.name);
        setSku(product.sku);
        setBarcode(product.barcode ?? '');
        setDescription(product.description ?? '');
        setPrice(String(product.price));
        setCostPrice(String(product.costPrice ?? 0));
        setTaxRate(String(product.taxRate ?? 0));
        setUnit(product.unit || 'pcs');
        setLowStockThreshold(String(product.lowStockThreshold ?? 10));
        setCategoryId(product.categoryId ?? '');
        setBrandId(product.brandId ?? '');
        setIsActive(product.isActive);
      })
      .catch((error) => {
        if (cancelled) return;
        setErrorMessage(
          error instanceof Error ? error.message : 'Failed to load product.'
        );
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [id]);

  const validate = (): string | null => {
    if (!name.trim()) return 'Product name is required.';
    if (!sku.trim()) return 'SKU is required.';
    const parsedPrice = Number(price);
    if (!price.trim() || !Number.isFinite(parsedPrice) || parsedPrice < 0) {
      return 'Valid non-negative price is required.';
    }
    const parsedCost = Number(costPrice);
    if (!Number.isFinite(parsedCost) || parsedCost < 0) {
      return 'Cost price cannot be negative.';
    }
    const parsedTax = Number(taxRate);
    if (!Number.isFinite(parsedTax) || parsedTax < 0 || parsedTax > 100) {
      return 'Tax rate must be between 0 and 100.';
    }
    const parsedThreshold = Number(lowStockThreshold);
    if (!Number.isFinite(parsedThreshold) || parsedThreshold < 0) {
      return 'Low stock threshold cannot be negative.';
    }
    if (barcode.trim() && !BARCODE_REGEX.test(barcode.trim())) {
      return 'Barcode must be 4-32 alphanumeric characters or hyphens.';
    }
    return null;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!id) return;
    setErrorMessage(null);

    const validationError = validate();
    if (validationError) {
      setErrorMessage(validationError);
      return;
    }

    setIsSubmitting(true);
    try {
      await updateProduct(id, {
        name: name.trim(),
        sku: sku.trim(),
        ...(barcode.trim() ? { barcode: barcode.trim() } : {}),
        description: description.trim(),
        price: Number(price),
        costPrice: Number(costPrice),
        taxRate: Number(taxRate),
        unit: unit.trim() || 'pcs',
        lowStockThreshold: Number(lowStockThreshold),
        ...(categoryId.trim() ? { categoryId: categoryId.trim() } : {}),
        ...(brandId.trim() ? { brandId: brandId.trim() } : {}),
        isActive,
      });

      navigate(`/products/${id}`);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Failed to update product.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-6">
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex items-center gap-3">
          <Link
            to={id ? `/products/${id}` : '/products'}
            className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Edit Product</h1>
            <p className="text-sm text-slate-600">
              Update product details, pricing, and status.
            </p>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          {isLoading ? (
            <div className="flex items-center justify-center py-12 text-slate-500 gap-2 text-sm">
              <Loader2 className="w-4 h-4 animate-spin" />
              Loading product...
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="space-y-5">
              {errorMessage && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
                >
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>{errorMessage}</span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label htmlFor="edit-name" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Product Name *
                  </label>
                  <input
                    id="edit-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>

                <div>
                  <label htmlFor="edit-sku" className="block text-sm font-medium text-slate-700 mb-1.5">
                    SKU *
                  </label>
                  <input
                    id="edit-sku"
                    type="text"
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>

                <div>
                  <label htmlFor="edit-barcode" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Barcode (optional)
                  </label>
                  <input
                    id="edit-barcode"
                    type="text"
                    value={barcode}
                    onChange={(e) => setBarcode(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>

                <div>
                  <label htmlFor="edit-price" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Selling Price *
                  </label>
                  <input
                    id="edit-price"
                    type="number"
                    min="0"
                    step="0.01"
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>

                <div>
                  <label htmlFor="edit-cost" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Cost Price
                  </label>
                  <input
                    id="edit-cost"
                    type="number"
                    min="0"
                    step="0.01"
                    value={costPrice}
                    onChange={(e) => setCostPrice(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>

                <div>
                  <label htmlFor="edit-tax" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Tax Rate (%)
                  </label>
                  <input
                    id="edit-tax"
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    value={taxRate}
                    onChange={(e) => setTaxRate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>

                <div>
                  <label htmlFor="edit-unit" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Unit
                  </label>
                  <input
                    id="edit-unit"
                    type="text"
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>

                <div>
                  <label htmlFor="edit-threshold" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Low Stock Threshold
                  </label>
                  <input
                    id="edit-threshold"
                    type="number"
                    min="0"
                    value={lowStockThreshold}
                    onChange={(e) => setLowStockThreshold(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>

                <div>
                  <label htmlFor="edit-category" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Category ID (optional)
                  </label>
                  <input
                    id="edit-category"
                    type="text"
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>

                <div>
                  <label htmlFor="edit-brand" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Brand ID (optional)
                  </label>
                  <input
                    id="edit-brand"
                    type="text"
                    value={brandId}
                    onChange={(e) => setBrandId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="edit-description" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Description
                  </label>
                  <textarea
                    id="edit-description"
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>

                <label className="sm:col-span-2 flex items-center gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  Active product (visible in catalog)
                </label>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200">
                <Link
                  to={id ? `/products/${id}` : '/products'}
                  className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </Link>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {isSubmitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Save className="w-4 h-4" />
                  )}
                  Update Product
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

export default EditProductPage;
