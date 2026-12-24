import { AlertTriangle, Boxes, Layers, PackageX } from 'lucide-react';
import { Link } from 'react-router-dom';

export interface InventorySummaryCardsProps {
  totalSkus: number;
  totalUnits: number;
  lowStockCount: number;
  outOfStockCount: number;
  isLoading?: boolean;
}

export function InventorySummaryCards({
  totalSkus,
  totalUnits,
  lowStockCount,
  outOfStockCount,
  isLoading = false,
}: InventorySummaryCardsProps) {
  const cards = [
    {
      label: 'Tracked SKUs',
      value: totalSkus,
      icon: Boxes,
      to: '/inventory/stock',
      containerClass: 'border-slate-200 bg-white hover:bg-slate-50',
      labelClass: 'text-slate-600',
      valueClass: 'text-slate-900',
      iconClass: 'bg-slate-100 text-slate-600',
    },
    {
      label: 'Total Units',
      value: totalUnits,
      icon: Layers,
      to: '/inventory/stock',
      containerClass: 'border-slate-200 bg-white hover:bg-slate-50',
      labelClass: 'text-slate-600',
      valueClass: 'text-indigo-600',
      iconClass: 'bg-indigo-50 text-indigo-600',
    },
    {
      label: 'Low Stock Alerts',
      value: lowStockCount,
      icon: AlertTriangle,
      to: '/inventory/alerts',
      containerClass: 'border-amber-200 bg-amber-50/50 hover:bg-amber-50',
      labelClass: 'text-amber-700',
      valueClass: 'text-amber-800',
      iconClass: 'bg-amber-100 text-amber-700',
    },
    {
      label: 'Out of Stock',
      value: outOfStockCount,
      icon: PackageX,
      to: '/inventory/alerts',
      containerClass: 'border-rose-200 bg-rose-50/50 hover:bg-rose-50',
      labelClass: 'text-rose-700',
      valueClass: 'text-rose-800',
      iconClass: 'bg-rose-100 text-rose-700',
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map(({ label, value, icon: Icon, to, containerClass, labelClass, valueClass, iconClass }) => (
        <Link
          key={label}
          to={to}
          className={`rounded-2xl border p-5 shadow-xs transition-colors ${containerClass}`}
        >
          <div className="flex items-center justify-between gap-3">
            <span className={`text-sm font-medium ${labelClass}`}>{label}</span>
            <span className={`rounded-lg p-2 ${iconClass}`}>
              <Icon className="w-4 h-4" />
            </span>
          </div>
          {isLoading ? (
            <div className="mt-3 h-8 w-20 animate-pulse rounded bg-slate-200/70" />
          ) : (
            <p className={`mt-2 text-3xl font-bold ${valueClass}`}>
              {value.toLocaleString()}
            </p>
          )}
        </Link>
      ))}
    </div>
  );
}

export default InventorySummaryCards;
