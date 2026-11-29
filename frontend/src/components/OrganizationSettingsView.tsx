import React, { useState } from 'react';
import { CheckCircle2 } from 'lucide-react';

export const OrganizationSettingsView: React.FC = () => {
  const [execThreshold, setExecThreshold] = useState('15000');
  const [paymentPolicy, setPaymentPolicy] = useState('Net 60 Days');
  const [requireIso, setRequireIso] = useState(true);
  const [autoGeneratePo, setAutoGeneratePo] = useState(true);
  const [savedBanner, setSavedBanner] = useState(false);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setSavedBanner(true);
    setTimeout(() => setSavedBanner(false), 3000);
  };

  return (
    <div className="flex flex-col w-full space-y-6 max-w-3xl">
      <div>
        <h1 className="text-[24px] leading-8 font-semibold text-on-surface tracking-tight">
          Organization Settings
        </h1>
        <p className="text-[14px] text-secondary">
          Configure approval thresholds, corporate payment benchmarks, and compliance gates.
        </p>
      </div>

      <form
        onSubmit={handleSave}
        className="bg-surface-container-lowest rounded-xl p-6 shadow-sm space-y-6"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-[12px] font-semibold text-on-surface mb-1.5">
              Executive Approval Threshold (USD)
            </label>
            <input
              type="number"
              value={execThreshold}
              onChange={(e) => setExecThreshold(e.target.value)}
              className="w-full h-9 px-3 rounded-lg bg-surface-container-low text-[13px] font-mono text-on-surface focus:outline-none focus:ring-1 focus:ring-primary-container"
            />
            <span className="text-[11px] text-secondary mt-1 block">
              Requests above this value require Director authorization.
            </span>
          </div>

          <div>
            <label className="block text-[12px] font-semibold text-on-surface mb-1.5">
              Corporate Payment Policy Target
            </label>
            <select
              value={paymentPolicy}
              onChange={(e) => setPaymentPolicy(e.target.value)}
              className="w-full h-9 px-3 rounded-lg bg-surface-container-low text-[13px] text-on-surface focus:outline-none focus:ring-1 focus:ring-primary-container"
            >
              <option value="Net 30 Days">Net 30 Days</option>
              <option value="Net 45 Days">Net 45 Days</option>
              <option value="Net 60 Days">Net 60 Days</option>
              <option value="Net 90 Days">Net 90 Days</option>
            </select>
          </div>
        </div>

        <div className="space-y-3 pt-2 border-t border-surface-container-low">
          <label className="flex items-start justify-between gap-4 p-3 rounded-lg bg-surface-container-low cursor-pointer">
            <div>
              <div className="text-[13px] font-semibold text-on-surface">
                Enforce Valid ISO 9001 Certificate Gate
              </div>
              <div className="text-[12px] text-secondary">
                Block quotation awards to suppliers with missing or expired quality certificates.
              </div>
            </div>
            <input
              type="checkbox"
              checked={requireIso}
              onChange={(e) => setRequireIso(e.target.checked)}
              className="mt-1 w-4 h-4 accent-primary"
            />
          </label>

          <label className="flex items-start justify-between gap-4 p-3 rounded-lg bg-surface-container-low cursor-pointer">
            <div>
              <div className="text-[13px] font-semibold text-on-surface">
                Auto-Generate Purchase Order on Approval
              </div>
              <div className="text-[12px] text-secondary">
                Immediately issue PO draft to supplier upon executive sign-off.
              </div>
            </div>
            <input
              type="checkbox"
              checked={autoGeneratePo}
              onChange={(e) => setAutoGeneratePo(e.target.checked)}
              className="mt-1 w-4 h-4 accent-primary"
            />
          </label>
        </div>

        <div className="flex items-center justify-between pt-2">
          <div>
            {savedBanner && (
              <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-tertiary">
                <CheckCircle2 className="w-4 h-4" />
                Policy settings saved
              </span>
            )}
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-primary-container text-on-primary text-[13px] font-medium hover:bg-primary transition-colors cursor-pointer"
          >
            Save Settings
          </button>
        </div>
      </form>
    </div>
  );
};
