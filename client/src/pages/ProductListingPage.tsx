import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Archive,
  ChevronLeft,
  ChevronRight,
  Eye,
  Loader2,
  Package,
  Pencil,
  Plus,
  Search,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  archiveProduct,
  listProducts,
  searchProducts,
  type Pagination,
  type Product,
} from '../services/productService';

export function ProductListingPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [pagination, setPagination] = useState<Pagination>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 0,
  });
  const [searchInput, setSearchInput] = useState('');
  const [activeSearch, setActiveSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [sortBy, setSortBy] = useState<'createdAt' | 'name' | 'price' | 'sku'>('createdAt');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [archivingId, setArchivingId] = useState<string | null>(null);

  const loadProducts = useCallback(
    async (page = 1) => {
      setIsLoading(true);
      setErrorMessage(null);
      try {
        if (activeSearch) {
          const data = await searchProducts(activeSearch);
          setProducts(data.products);
          setPagination({
            page: 1,
            limit: data.products.length || 20,
            total: data.products.length,
            totalPages: data.products.length > 0 ? 1 : 0,
          });
        } else {
          const data = await listProducts({
            page,
            limit: 20,
            sortBy,
            sortOrder,
            ...(statusFilter === 'all' ? {} : { isActive: statusFilter === 'active' }),
          });
          setProducts(data.products);
          setPagination(data.pagination);
        }
      } catch (error) {
        setErrorMessage(
          error instanceof Error ? error.message : 'Failed to load products.'
        );
      } finally {
        setIsLoading(false);
      }
    },
    [activeSearch, sortBy, sortOrder, statusFilter]
  );

  useEffect(() => {
    void loadProducts(1);
  }, [loadProducts]);

  const handleSearchSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setActiveSearch(searchInput.trim());
  };

  const handleArchive = async (product: Product) => {
    setArchivingId(product._id);
    setErrorMessage(null);
    try {
      await archiveProduct(product._id);
      await loadProducts(pagination.page);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Failed to archive product.'
      );
    } finally {
      setArchivingId(null);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-6">
      <div className="mx-auto max-w-7xl space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Products</h1>
            <p className="text-sm text-slate-600 mt-1">
              Manage your store catalog, pricing, and product status.
            </p>
          </div>
          <Link
            to="/products/new"
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-indigo-700"
          >
            <Plus className="w-4 h-4" />
            Add Product
          </Link>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <form onSubmit={handleSearchSubmit} className="flex flex-1 gap-2 max-w-md">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search by name, SKU, or barcode..."
                  className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>
              <button
                type="submit"
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Search
              </button>
              {activeSearch && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    setActiveSearch('');
                  }}
                  className="rounded-lg px-2.5 py-2 text-sm text-slate-600 hover:text-slate-900"
                >
                  Clear
                </button>
              )}
            </form>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')
                }
                aria-label="Filter by status"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
              >
                <option value="all">All Status</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>

              <select
                value={`${sortBy}:${sortOrder}`}
                onChange={(e) => {
                  const [nextBy, nextOrder] = e.target.value.split(':') as [
                    'createdAt' | 'name' | 'price' | 'sku',
                    'asc' | 'desc',
                  ];
                  setSortBy(nextBy);
                  setSortOrder(nextOrder);
                }}
                aria-label="Sort products"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
              >
                <option value="createdAt:desc">Newest First</option>
                <option value="name:asc">Name (A-Z)</option>
                <option value="price:asc">Price (Low-High)</option>
                <option value="price:desc">Price (High-Low)</option>
                <option value="sku:asc">SKU (A-Z)</option>
              </select>
            </div>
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

        <div className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
          {isLoading ? (
            <div className="flex items-center justify-center py-16 text-slate-500 gap-2 text-sm">
              <Loader2 className="w-4 h-4 animate-spin" />
              Loading products...
            </div>
          ) : products.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center px-4">
              <div className="p-3 rounded-xl bg-slate-100 text-slate-500 mb-3">
                <Package className="w-6 h-6" />
              </div>
              <p className="text-sm font-medium text-slate-900">No products found</p>
              <p className="text-sm text-slate-500 mt-1">
                {activeSearch
                  ? 'Try adjusting your search query.'
                  : 'Add your first product to get started.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Product</th>
                    <th className="px-4 py-3">SKU</th>
                    <th className="px-4 py-3">Price</th>
                    <th className="px-4 py-3">Unit</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {products.map((product) => (
                    <tr key={product._id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          {product.images[0] ? (
                            <img
                              src={product.images[0]}
                              alt={product.name}
                              className="h-10 w-10 rounded-lg object-cover border border-slate-200"
                            />
                          ) : (
                            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-100 text-slate-400">
                              <Package className="w-4 h-4" />
                            </div>
                          )}
                          <div>
                            <div className="font-medium text-slate-900">
                              {product.name}
                            </div>
                            {product.barcode && (
                              <div className="text-xs text-slate-500">
                                {product.barcode}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700">
                        {product.sku}
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-900">
                        ₹{product.price.toFixed(2)}
                      </td>
                      <td className="px-4 py-3 text-slate-600">{product.unit}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                            product.isActive
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {product.isActive ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          <Link
                            to={`/products/${product._id}`}
                            aria-label={`View ${product.name}`}
                            className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                          >
                            <Eye className="w-4 h-4" />
                          </Link>
                          <Link
                            to={`/products/${product._id}/edit`}
                            aria-label={`Edit ${product.name}`}
                            className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 hover:text-indigo-600"
                          >
                            <Pencil className="w-4 h-4" />
                          </Link>
                          <button
                            type="button"
                            onClick={() => void handleArchive(product)}
                            disabled={archivingId === product._id}
                            aria-label={`Archive ${product.name}`}
                            className="rounded-lg p-2 text-slate-600 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
                          >
                            <Archive className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {!activeSearch && pagination.totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-sm text-slate-600">
              <span>
                Page {pagination.page} of {pagination.totalPages} ({pagination.total} items)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={pagination.page <= 1 || isLoading}
                  onClick={() => void loadProducts(pagination.page - 1)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 hover:bg-slate-50 disabled:opacity-50"
                >
                  <ChevronLeft className="w-4 h-4" />
                  Prev
                </button>
                <button
                  type="button"
                  disabled={pagination.page >= pagination.totalPages || isLoading}
                  onClick={() => void loadProducts(pagination.page + 1)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 hover:bg-slate-50 disabled:opacity-50"
                >
                  Next
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default ProductListingPage;
