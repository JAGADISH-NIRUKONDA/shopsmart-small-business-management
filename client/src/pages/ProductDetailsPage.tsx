import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Archive,
  ArrowLeft,
  Loader2,
  Package,
  Pencil,
} from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  archiveProduct,
  getProduct,
  type Product,
} from '../services/productService';

export function ProductDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [product, setProduct] = useState<Product | null>(null);
  const [selectedImage, setSelectedImage] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isArchiving, setIsArchiving] = useState(false);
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
      .then(({ product: fetched }) => {
        if (cancelled) return;
        setProduct(fetched);
        setSelectedImage(0);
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

  const handleArchive = async () => {
    if (!product) return;
    setIsArchiving(true);
    setErrorMessage(null);
    try {
      await archiveProduct(product._id);
      navigate('/products');
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Failed to archive product.'
      );
    } finally {
      setIsArchiving(false);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-slate-500 gap-2 text-sm">
        <Loader2 className="w-4 h-4 animate-spin" />
        Loading product details...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-6">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <Link
              to="/products"
              className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div>
              <h1 className="text-2xl font-bold text-slate-900">
                {product?.name ?? 'Product Details'}
              </h1>
              {product && (
                <p className="text-sm text-slate-600 font-mono">{product.sku}</p>
              )}
            </div>
          </div>

          {product && !product.isArchived && (
            <div className="flex items-center gap-2">
              <Link
                to={`/products/${product._id}/edit`}
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
              >
                <Pencil className="w-4 h-4" />
                Edit
              </Link>
              <button
                type="button"
                onClick={() => void handleArchive()}
                disabled={isArchiving}
                className="inline-flex items-center gap-2 rounded-lg border border-rose-200 bg-white px-4 py-2 text-sm font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-60"
              >
                <Archive className="w-4 h-4" />
                Archive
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

        {product && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
              {product.images.length > 0 ? (
                <>
                  <img
                    src={product.images[selectedImage] ?? product.images[0]}
                    alt={product.name}
                    className="h-64 w-full rounded-xl object-cover border border-slate-200"
                  />
                  {product.images.length > 1 && (
                    <div className="flex gap-2 overflow-x-auto">
                      {product.images.map((image, index) => (
                        <button
                          key={image}
                          type="button"
                          onClick={() => setSelectedImage(index)}
                          className={`h-14 w-14 shrink-0 rounded-lg border overflow-hidden ${
                            selectedImage === index
                              ? 'border-indigo-600 ring-2 ring-indigo-500/20'
                              : 'border-slate-200'
                          }`}
                        >
                          <img
                            src={image}
                            alt={`${product.name} ${index + 1}`}
                            className="h-full w-full object-cover"
                          />
                        </button>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <div className="flex h-64 items-center justify-center rounded-xl bg-slate-100 text-slate-400">
                  <Package className="w-10 h-10" />
                </div>
              )}
            </div>

            <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Selling Price
                  </p>
                  <p className="text-3xl font-bold text-slate-900 mt-1">
                    ₹{product.price.toFixed(2)}
                  </p>
                </div>
                <span
                  className={`inline-flex rounded-full px-3 py-1 text-xs font-medium ${
                    product.isArchived
                      ? 'bg-rose-50 text-rose-700'
                      : product.isActive
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {product.isArchived
                    ? 'Archived'
                    : product.isActive
                      ? 'Active'
                      : 'Inactive'}
                </span>
              </div>

              <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 text-sm">
                <div>
                  <dt className="text-slate-500">Cost Price</dt>
                  <dd className="font-medium text-slate-900 mt-0.5">
                    ₹{product.costPrice.toFixed(2)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Tax Rate</dt>
                  <dd className="font-medium text-slate-900 mt-0.5">
                    {product.taxRate}%
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Unit</dt>
                  <dd className="font-medium text-slate-900 mt-0.5">
                    {product.unit}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Barcode</dt>
                  <dd className="font-mono text-xs text-slate-900 mt-1">
                    {product.barcode || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Low Stock Alert</dt>
                  <dd className="font-medium text-slate-900 mt-0.5">
                    {product.lowStockThreshold} {product.unit}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Category ID</dt>
                  <dd className="font-mono text-xs text-slate-900 mt-1 truncate">
                    {product.categoryId || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Brand ID</dt>
                  <dd className="font-mono text-xs text-slate-900 mt-1 truncate">
                    {product.brandId || '—'}
                  </dd>
                </div>
              </dl>

              <div className="border-t border-slate-200 pt-4">
                <h2 className="text-sm font-semibold text-slate-900 mb-1.5">
                  Description
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  {product.description || 'No description provided.'}
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default ProductDetailsPage;
