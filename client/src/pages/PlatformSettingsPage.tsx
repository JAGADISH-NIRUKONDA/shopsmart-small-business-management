import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Save,
  Settings,
} from 'lucide-react';
import { apiService, normalizeApiError } from '../services/api';

interface PlatformSettingsData {
  platformName: string;
  supportEmail: string;
  supportPhone?: string;
  maintenanceMode: boolean;
  defaultCurrency: string;
}

interface PlatformSettingsResponse {
  settings: PlatformSettingsData;
}

interface UpdatePlatformSettingsPayload {
  platformName: string;
  supportEmail: string;
  supportPhone?: string;
  maintenanceMode: boolean;
  defaultCurrency: string;
}

export function PlatformSettingsPage() {
  const [platformName, setPlatformName] = useState('');
  const [supportEmail, setSupportEmail] = useState('');
  const [supportPhone, setSupportPhone] = useState('');
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [defaultCurrency, setDefaultCurrency] = useState('INR');

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;

    async function loadSettings() {
      setIsLoading(true);
      setErrorMessage(null);

      try {
        const data = await apiService.get<PlatformSettingsResponse>(
          '/admin/settings'
        );
        if (!isMounted) {
          return;
        }
        setPlatformName(data.settings.platformName ?? '');
        setSupportEmail(data.settings.supportEmail ?? '');
        setSupportPhone(data.settings.supportPhone ?? '');
        setMaintenanceMode(Boolean(data.settings.maintenanceMode));
        setDefaultCurrency(data.settings.defaultCurrency ?? 'INR');
      } catch (err) {
        if (!isMounted) {
          return;
        }
        setErrorMessage(normalizeApiError(err).message);
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    void loadSettings();

    return () => {
      isMounted = false;
    };
  }, []);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const trimmedName = platformName.trim();
    const trimmedEmail = supportEmail.trim().toLowerCase();
    const trimmedPhone = supportPhone.trim();
    const trimmedCurrency = defaultCurrency.trim().toUpperCase();

    if (!trimmedName) {
      setErrorMessage('Platform name is required.');
      return;
    }
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setErrorMessage('A valid support email is required.');
      return;
    }
    if (trimmedCurrency.length < 3 || trimmedCurrency.length > 5) {
      setErrorMessage('Default currency must be 3 to 5 characters.');
      return;
    }

    setIsSaving(true);
    try {
      const payload: UpdatePlatformSettingsPayload = {
        platformName: trimmedName,
        supportEmail: trimmedEmail,
        ...(trimmedPhone ? { supportPhone: trimmedPhone } : {}),
        maintenanceMode,
        defaultCurrency: trimmedCurrency,
      };

      const data = await apiService.patch<
        PlatformSettingsResponse,
        UpdatePlatformSettingsPayload
      >('/admin/settings', payload);

      setPlatformName(data.settings.platformName);
      setSupportEmail(data.settings.supportEmail);
      setSupportPhone(data.settings.supportPhone ?? '');
      setMaintenanceMode(Boolean(data.settings.maintenanceMode));
      setDefaultCurrency(data.settings.defaultCurrency);
      setSuccessMessage('Platform settings updated successfully.');
    } catch (err) {
      setErrorMessage(normalizeApiError(err).message);
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex items-center justify-center py-16 text-sm font-medium text-slate-600"
      >
        <Loader2 className="w-5 h-5 animate-spin text-indigo-600 mr-2.5" />
        <span>Loading platform settings...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="flex items-center gap-3">
        <div className="p-2.5 rounded-xl bg-indigo-50 text-indigo-600">
          <Settings className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-2xl font-bold text-slate-900">
            Platform Settings
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Manage global ShopSmart configuration and support details.
          </p>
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

      {successMessage && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700"
        >
          <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{successMessage}</span>
        </div>
      )}

      <form
        onSubmit={(e) => void handleSubmit(e)}
        noValidate
        className="bg-white rounded-xl border border-slate-200 shadow-xs p-6 space-y-5"
      >
        <div>
          <label
            htmlFor="platform-name"
            className="block text-sm font-medium text-slate-700 mb-1.5"
          >
            Platform Name
          </label>
          <input
            id="platform-name"
            type="text"
            value={platformName}
            onChange={(e) => setPlatformName(e.target.value)}
            disabled={isSaving}
            className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:bg-slate-100"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="support-email"
              className="block text-sm font-medium text-slate-700 mb-1.5"
            >
              Support Email
            </label>
            <input
              id="support-email"
              type="email"
              value={supportEmail}
              onChange={(e) => setSupportEmail(e.target.value)}
              disabled={isSaving}
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:bg-slate-100"
            />
          </div>

          <div>
            <label
              htmlFor="support-phone"
              className="block text-sm font-medium text-slate-700 mb-1.5"
            >
              Support Phone
            </label>
            <input
              id="support-phone"
              type="tel"
              value={supportPhone}
              onChange={(e) => setSupportPhone(e.target.value)}
              disabled={isSaving}
              placeholder="Optional"
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:bg-slate-100"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
          <div>
            <label
              htmlFor="default-currency"
              className="block text-sm font-medium text-slate-700 mb-1.5"
            >
              Default Currency
            </label>
            <input
              id="default-currency"
              type="text"
              value={defaultCurrency}
              onChange={(e) => setDefaultCurrency(e.target.value)}
              disabled={isSaving}
              maxLength={5}
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm uppercase text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:bg-slate-100"
            />
          </div>

          <div className="flex items-center gap-3 pt-4 sm:pt-6">
            <input
              id="maintenance-mode"
              type="checkbox"
              checked={maintenanceMode}
              onChange={(e) => setMaintenanceMode(e.target.checked)}
              disabled={isSaving}
              className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <label
              htmlFor="maintenance-mode"
              className="text-sm font-medium text-slate-700"
            >
              Maintenance Mode
            </label>
          </div>
        </div>

        <div className="pt-2 flex justify-end">
          <button
            type="submit"
            disabled={isSaving}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 disabled:opacity-60"
          >
            {isSaving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            {isSaving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </form>
    </div>
  );
}

export default PlatformSettingsPage;
