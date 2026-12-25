import React, { useState } from 'react';
import {
  Eye,
  EyeOff,
  AlertCircle,
  Moon,
  Sun,
  HelpCircle,
  X,
} from 'lucide-react';
import { useStore } from '../../store/useStore';
import { reportError } from '../../utils/errorBus';
import { api } from '../../services/api';
import { RegisterBusiness } from './RegisterBusiness';
import { initTheme, toggleTheme, ThemeMode } from '../../utils/theme';
import { useI18n } from '../../utils/i18n';

export const Login: React.FC = () => {
  const { lang, setLang, t } = useI18n();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isDarkMode, setIsDarkMode] = useState<ThemeMode>(() => initTheme());
  const { login, settings } = useStore();
  const businessName = settings.businessName || 'Metro Care POS';

  const [showForgot, setShowForgot] = useState(false);
  const [showRegister, setShowRegister] = useState(false);
  const [canRegister, setCanRegister] = useState(false);
  React.useEffect(() => { void api.registrationOpen().then(setCanRegister).catch(() => setCanRegister(false)); }, []);

  const handleToggleDarkMode = () => {
    const next = toggleTheme(isDarkMode);
    setIsDarkMode(next);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const cleanUsername = username.trim();
    if (!cleanUsername || !password) {
      setError(t('enter_phone_password'));
      return;
    }

    setIsLoading(true);

    try {
      const success = await login(cleanUsername, password);
      if (!success) {
        setError('Incorrect mobile number or password. Please try again.');
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      const isKnown = /No account found|deactivated|Incorrect|Enter your mobile|not linked|not found|contact your administrator/i.test(message);
      setError(
        isKnown
          ? message
          : 'Unable to sign in right now. Please check your connection and try again.'
      );
      reportError(err, 'Login');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-emerald-900 flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        {/* Dark mode toggle */}
        <div className="flex justify-end mb-2">
          <button
            onClick={handleToggleDarkMode}
            className="p-2 bg-white/10 hover:bg-white/20 rounded-lg transition-colors text-slate-200"
            title={isDarkMode === 'dark' ? t('light_mode') : t('dark_mode')}
          >
            {isDarkMode === 'dark' ? <Sun size={20} /> : <Moon size={20} />}
          </button>
        </div>

        {/* Logo and Title */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-20 h-20 bg-emerald-500 rounded-2xl mb-4 shadow-lg shadow-emerald-500/30 overflow-hidden">
            {settings.logoUrl ? (
              <img src={settings.logoUrl} alt="logo" className="w-full h-full object-cover" />
            ) : (
              <img src="/icons/icon-192.png" alt="Metro Care POS" className="w-full h-full object-contain bg-white p-2" />
            )}
          </div>
          <h1 className="text-3xl font-bold text-white mb-2">{businessName}</h1>
          <p className="text-slate-400">Point of Sale & Inventory</p>
        </div>

        <div className="mb-4 bg-white/10 border border-white/20 rounded-xl p-3">
          <p className="text-xs text-slate-200 mb-2 font-medium">{t('language')}</p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setLang('en')} className={`py-2 rounded-lg text-sm font-semibold ${lang === 'en' ? 'bg-emerald-500 text-white' : 'bg-white/10 text-slate-200'}`}>English</button>
            <button type="button" onClick={() => setLang('lg')} className={`py-2 rounded-lg text-sm font-semibold ${lang === 'lg' ? 'bg-emerald-500 text-white' : 'bg-white/10 text-slate-200'}`}>Luganda</button>
          </div>
        </div>

        {/* Login Form */}
        <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl p-8">
          <h2 className="text-2xl font-semibold text-slate-800 dark:text-white mb-6 text-center">
            {t('welcome_back')}
          </h2>

          {error && (
            <div className="mb-4 p-3 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 rounded-lg flex items-center gap-2 text-red-600 dark:text-red-400">
              <AlertCircle size={18} />
              <span className="text-sm">{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                {t('mobile_number')}
              </label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none transition-all text-slate-800 dark:text-white"
                placeholder="e.g. 0771 234 567" inputMode="tel" autoComplete="username"
                required
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                {t('password')}
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none transition-all text-slate-800 dark:text-white pr-12"
                  placeholder={t('enter_password')}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300"
                >
                  {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full py-3 bg-emerald-500 hover:bg-emerald-600 disabled:bg-emerald-300 text-white font-semibold rounded-lg transition-colors flex items-center justify-center gap-2"
            >
              {isLoading ? (
                <>
                  <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  {t('signing_in')}
                </>
              ) : (
                t('sign_in')
              )}
            </button>
          </form>

          {/* Forgot Password Help */}
          <div className="mt-6 text-center space-y-1">
            <button
              type="button"
              onClick={() => {
                setShowForgot(true);
              }}
              className="inline-flex items-center gap-1.5 text-sm text-emerald-400 hover:text-emerald-300 transition-colors"
            >
              <HelpCircle size={16} />
              {t('forgot_password')}
            </button>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              
            </p>
            {canRegister && (
              <button type="button" onClick={() => setShowRegister(true)} className="mt-3 w-full py-2.5 border-2 border-emerald-500 text-emerald-600 dark:text-emerald-300 font-semibold rounded-lg hover:bg-emerald-50 dark:hover:bg-emerald-900/20">
                {t('new_business_trial')}
              </button>
            )}
          </div>
        </div>

        {showRegister && <RegisterBusiness onClose={() => setShowRegister(false)} />}

        {/* Forgot password: no emails or security questions; the business administrator resets it */}
        {showForgot && (
          <div className="fixed inset-0 bg-black/60 flex items-center justify-center p-4 z-50" role="dialog" aria-modal="true">
            <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl w-full max-w-sm p-6">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-lg font-semibold text-slate-800 dark:text-white">{t('forgot_password')}</h3>
                <button
                  onClick={() => setShowForgot(false)}
                  className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg"
                  aria-label="Close"
                >
                  <X size={20} />
                </button>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Ask your business owner or administrator to set a new password for you
                (Users page &rarr; edit your account). Then sign in with your mobile number and the new password.
              </p>
              <button
                onClick={() => setShowForgot(false)}
                className="mt-5 w-full py-3 bg-emerald-500 hover:bg-emerald-600 text-white font-semibold rounded-lg"
              >
                OK
              </button>
            </div>
          </div>
        )}

        {/* Footer */}
        <p className="text-center text-slate-500 text-sm mt-6">
          © 2024 {businessName}. All rights reserved.
        </p>
      </div>
    </div>
  );
};