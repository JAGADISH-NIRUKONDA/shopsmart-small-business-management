import { Ban, CreditCard, Store, Users } from 'lucide-react';

export interface SuperAdminOverviewMetrics {
  totalShops?: number | null;
  totalUsers?: number | null;
  activeSubscriptions?: number | null;
  suspendedShops?: number | null;
}

export interface SuperAdminOverviewCardsProps {
  metrics?: SuperAdminOverviewMetrics;
  isLoading?: boolean;
}

interface MetricCardConfig {
  key: keyof SuperAdminOverviewMetrics;
  label: string;
  icon: typeof Store;
  accentClass: string;
}

const cardConfigs: MetricCardConfig[] = [
  {
    key: 'totalShops',
    label: 'Total Shops',
    icon: Store,
    accentClass: 'bg-indigo-50 text-indigo-600',
  },
  {
    key: 'totalUsers',
    label: 'Total Users',
    icon: Users,
    accentClass: 'bg-sky-50 text-sky-600',
  },
  {
    key: 'activeSubscriptions',
    label: 'Active Subscriptions',
    icon: CreditCard,
    accentClass: 'bg-emerald-50 text-emerald-600',
  },
  {
    key: 'suspendedShops',
    label: 'Suspended Shops',
    icon: Ban,
    accentClass: 'bg-rose-50 text-rose-600',
  },
];

function formatMetricValue(value: number | null | undefined): string {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return '—';
  }
  return value.toLocaleString();
}

export function SuperAdminOverviewCards({
  metrics,
  isLoading = false,
}: SuperAdminOverviewCardsProps) {
  return (
    <section aria-label="Platform overview metrics">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {cardConfigs.map((card) => {
          const Icon = card.icon;
          const value = metrics?.[card.key];
          const isUnavailable = value === undefined || value === null;

          return (
            <div
              key={card.key}
              className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs flex flex-col justify-between gap-4"
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-slate-600">
                  {card.label}
                </span>
                <div className={`p-2 rounded-lg ${card.accentClass}`}>
                  <Icon className="w-4 h-4" aria-hidden="true" />
                </div>
              </div>

              <div>
                {isLoading ? (
                  <div
                    role="status"
                    aria-label={`Loading ${card.label}`}
                    className="h-8 w-20 rounded bg-slate-200 animate-pulse"
                  />
                ) : (
                  <p className="text-2xl font-bold text-slate-900">
                    {formatMetricValue(value)}
                  </p>
                )}
                <p className="text-xs text-slate-500 mt-1">
                  {isLoading
                    ? 'Loading...'
                    : isUnavailable
                      ? 'Data unavailable'
                      : 'Current platform total'}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export default SuperAdminOverviewCards;
