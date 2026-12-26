import React, { useState } from 'react';
import { Settings as SettingsIcon, Save, Building2, FileText, AlertTriangle, RotateCcw, Image as ImageIcon } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { uploadProductImage } from '../../services/api';
import { reportError } from '../../utils/errorBus';
import { FormError } from '../ui/FormError';
import { useI18n } from '../../utils/i18n';

export const Settings: React.FC = () => {
  const { lang, setLang, t } = useI18n();
  const { settings, updateSettings } = useStore();
  const [formData, setFormData] = useState(settings);
  const [saved, setSaved] = useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const businessName = formData.businessName.trim();
    if (!businessName) {
      setError('Business name is required.');
      return;
    }
    if (!Number.isFinite(formData.taxRate) || formData.taxRate < 0 || formData.taxRate > 100) {
      setError('Tax rate must be between 0 and 100%.');
      return;
    }
    if (!Number.isFinite(formData.lowStockThreshold) || formData.lowStockThreshold < 0) {
      setError('Low stock threshold cannot be negative.');
      return;
    }

    const ok = await updateSettings({ ...formData, businessName });
    if (ok) {
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    }
  };

  const handleResetData = () => {
    window.location.reload();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between flex-wrap gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-800 dark:text-white">{t('settings')}</h2>
          <p className="text-slate-500">Configure your system preferences</p>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-700">
          <h3 className="font-semibold text-slate-800 dark:text-white">{t('app_language')}</h3>
          <p className="text-sm text-slate-500 mt-1">{t('choose_language')}</p>
        </div>
        <div className="p-4 flex gap-3">
          <button type="button" onClick={() => setLang('en')} className={`px-4 py-2 rounded-lg font-medium border ${lang === 'en' ? 'bg-emerald-500 text-white border-emerald-500' : 'bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-600'}`}>English</button>
          <button type="button" onClick={() => setLang('lg')} className={`px-4 py-2 rounded-lg font-medium border ${lang === 'lg' ? 'bg-emerald-500 text-white border-emerald-500' : 'bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-600'}`}>Luganda</button>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Business Information */}
        <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-700 flex items-center gap-2">
            <Building2 size={20} className="text-slate-600 dark:text-slate-400" />
            <h3 className="font-semibold text-slate-800 dark:text-white">{t('business_information')}</h3>
          </div>
          <div className="p-6 space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('business_name')}
              </label>
              <input
                type="text"
                value={formData.businessName}
                onChange={(e) => setFormData({ ...formData, businessName: e.target.value })}
                className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('address')}
              </label>
              <input
                type="text"
                value={formData.businessAddress}
                onChange={(e) => setFormData({ ...formData, businessAddress: e.target.value })}
                className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t('phone')}
                </label>
                <input
                  type="tel"
                  value={formData.businessPhone}
                  onChange={(e) => setFormData({ ...formData, businessPhone: e.target.value })}
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t('email')}
                </label>
                <input
                  type="email"
                  value={formData.businessEmail}
                  onChange={(e) => setFormData({ ...formData, businessEmail: e.target.value })}
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                />
              </div>
            </div>

            {/* Logo Upload */}
            <div className="mb-2">
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('business_logo')}
              </label>
              <div className="flex items-center gap-4">
                <div className="w-16 h-16 rounded-lg overflow-hidden bg-slate-100 dark:bg-slate-700 flex items-center justify-center shrink-0 border border-slate-200 dark:border-slate-600">
                  {formData.logoUrl ? (
                    <img src={formData.logoUrl} alt="Logo preview" className="w-full h-full object-cover" />
                  ) : (
                    <ImageIcon size={24} className="text-slate-400" />
                  )}
                </div>
                <input
                  type="file"
                  accept="image/*"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    if (!file.type.startsWith('image/')) {
                      setError('Please select an image file (PNG, JPG, etc).');
                      return;
                    }
                    if (file.size > 5 * 1024 * 1024) {
                      setError('Logo must be smaller than 5 MB.');
                      return;
                    }
                    setError('');
                    try {
                      const url = await uploadProductImage(file, 'logo', 'logos', formData.logoUrl);
                      const updated = { ...formData, logoUrl: url };
                      setFormData(updated);
                      const ok = await updateSettings(updated);
                      if (ok) {
                        setSaved(true);
                        setTimeout(() => setSaved(false), 2000);
                      }
                    } catch (err) {
                      reportError(err, 'Logo upload');
                    }
                  }}
                  className="block w-full text-sm text-slate-500 file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-sm file:font-medium file:bg-emerald-50 file:text-emerald-700 hover:file:bg-emerald-100"
                />
              </div>
            </div>
          </div>
        </div>

        {/* System Settings */}
        <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-700 flex items-center gap-2">
            <SettingsIcon size={20} className="text-slate-600 dark:text-slate-400" />
            <h3 className="font-semibold text-slate-800 dark:text-white">{t('system_settings')}</h3>
          </div>
          <div className="p-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Tax Rate (%)
                </label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={formData.taxRate}
                  onChange={(e) => setFormData({ ...formData, taxRate: Number(e.target.value) })}
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Currency
                </label>
                <input
                  type="text"
                  value={formData.currency}
                  onChange={(e) => setFormData({ ...formData, currency: e.target.value })}
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Low Stock Threshold
                </label>
                <input
                  type="number"
                  min="0"
                  value={formData.lowStockThreshold}
                  onChange={(e) => setFormData({ ...formData, lowStockThreshold: Number(e.target.value) })}
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Invoice prefix</label>
                <input type="text" maxLength={8} value={formData.invoicePrefix || ''} placeholder="INV"
                  onChange={(e) => setFormData({ ...formData, invoicePrefix: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 outline-none" />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Tax / TIN number</label>
                <input type="text" value={formData.taxId || ''} onChange={(e) => setFormData({ ...formData, taxId: e.target.value })} className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 outline-none" />
              </div>
              <div className="sm:col-span-2 flex items-start gap-2">
                <input id="neg-stock" type="checkbox" className="mt-1" checked={!!formData.allowNegativeStock}
                  onChange={(e) => setFormData({ ...formData, allowNegativeStock: e.target.checked })} />
                <label htmlFor="neg-stock" className="text-sm text-slate-700 dark:text-slate-300">
                  Allow selling when the system shows no stock <span className="text-slate-500">(off is safer: the till blocks sales above the stock you have)</span>
                </label>
              </div>
            </div>
          </div>
        </div>

        {/* Receipt Settings */}
        <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-700 flex items-center gap-2">
            <FileText size={20} className="text-slate-600 dark:text-slate-400" />
            <h3 className="font-semibold text-slate-800 dark:text-white">{t('receipt_settings')}</h3>
          </div>
          <div className="p-6 space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Receipt paper</label>
              <select value={formData.receiptFormat || '80mm'} onChange={(e) => setFormData({ ...formData, receiptFormat: e.target.value as '58mm' | '80mm' | 'a4' })} className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 outline-none">
                <option value="58mm">58 mm thermal</option>
                <option value="80mm">80 mm thermal</option>
                <option value="a4">A4 invoice</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                Receipt Footer Message
              </label>
              <textarea
                value={formData.receiptFooter}
                onChange={(e) => setFormData({ ...formData, receiptFooter: e.target.value })}
                rows={2}
                className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none resize-none"
              />
            </div>
          </div>
        </div>

        {/* Save Button */}
        <div className="flex justify-end flex-col items-end gap-3">
          <FormError message={error} />
          <button
            type="submit"
            className={`px-6 py-2.5 rounded-lg flex items-center gap-2 font-medium transition-colors ${
              saved
                ? 'bg-green-500 text-white'
                : 'bg-emerald-500 hover:bg-emerald-600 text-white'
            }`}
          >
            <Save size={18} />
            {saved ? t('saved') : t('save_settings')}
          </button>
        </div>
      </form>

      {/* Danger Zone */}
      <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-red-200 dark:border-red-800 overflow-hidden">
        <div className="p-4 border-b border-red-200 dark:border-red-800 flex items-center gap-2 bg-red-50 dark:bg-red-900/20">
          <AlertTriangle size={20} className="text-red-600" />
          <h3 className="font-semibold text-red-800 dark:text-red-400">Danger Zone</h3>
        </div>
        <div className="p-6">
          <div className="mb-4">
            <p className="font-medium text-slate-800 dark:text-white mb-1">Reset All Data</p>
            <p className="text-sm text-slate-500 mb-3">
              This will permanently delete all sales, expenses, stock movements, and reset the system to default seed data. This action cannot be undone.
            </p>
          </div>
          {!showResetConfirm ? (
            <button
              type="button"
              onClick={() => setShowResetConfirm(true)}
              className="px-4 py-2 bg-red-500 hover:bg-red-600 text-white rounded-lg flex items-center gap-2 text-sm"
            >
              <RotateCcw size={16} />
              Reset All Data
            </button>
          ) : (
            <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4">
              <p className="text-sm font-medium text-red-800 dark:text-red-400 mb-3">
                Are you absolutely sure? This will delete ALL data.
              </p>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={handleResetData}
                  className="px-4 py-2 bg-red-500 hover:bg-red-600 text-white rounded-lg text-sm font-medium"
                >
                  Yes, Reset Everything
                </button>
                <button
                  type="button"
                  onClick={() => setShowResetConfirm(false)}
                  className="px-4 py-2 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 text-slate-700 dark:text-slate-300 rounded-lg text-sm"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
