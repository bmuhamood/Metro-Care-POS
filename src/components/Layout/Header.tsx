import React, { useState } from 'react';
import { Menu, Bell, Moon, Sun, Lock, ChevronDown, MapPin } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { ChangePassword } from '../Account/ChangePassword';
import { useI18n } from '../../utils/i18n';

interface HeaderProps {
  onMenuClick: () => void;
  isDarkMode: boolean;
  onToggleDarkMode: () => void;
  pageTitle: string;
  onNavigate?: (page: string) => void;
}

export const Header: React.FC<HeaderProps> = ({
  onMenuClick,
  isDarkMode,
  onToggleDarkMode,
  pageTitle,
  onNavigate,
}) => {
  const { currentUser, branches, getUnreadNotificationCount, notifications, markNotificationRead, markAllNotificationsRead, settings } = useStore();
  const { t, lang, setLang } = useI18n();
  const unreadCount = getUnreadNotificationCount();
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [showNotifPanel, setShowNotifPanel] = useState(false);
  const currentBranch = currentUser?.branchId
    ? branches.find((b) => b.id === currentUser.branchId)
    : null;

  return (
    <header className="bg-white dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 px-4 py-3 sticky top-0 z-30">
      <div className="flex items-center justify-between">
        {/* Left Side */}
        <div className="flex items-center gap-4">
          <button
            onClick={onMenuClick}
            className="lg:hidden p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg transition-colors"
          >
            <Menu size={20} className="text-slate-600 dark:text-slate-300" />
          </button>
          <div>
            <h1 className="text-xl font-semibold text-slate-800 dark:text-white flex items-center gap-2">
              {settings.logoUrl && (
                <img src={settings.logoUrl} alt="logo" className="w-7 h-7 rounded-lg object-cover" />
              )}
              {pageTitle}
            </h1>
            {currentBranch ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 flex items-center gap-1">
                <MapPin size={14} className="text-emerald-500" />
                {currentBranch.name}
              </p>
            ) : (
              <p className="text-sm text-slate-400 dark:text-slate-500 flex items-center gap-1">
                <MapPin size={14} />
                {t('no_branch_assigned')}
              </p>
            )}
          </div>
        </div>

        {/* Right Side */}
        <div className="flex items-center gap-2">
          <div className="hidden sm:flex items-center rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden">
            <button onClick={() => setLang('en')} className={`px-2 py-1.5 text-xs font-semibold ${lang === 'en' ? 'bg-emerald-500 text-white' : 'text-slate-600 dark:text-slate-300'}`}>EN</button>
            <button onClick={() => setLang('lg')} className={`px-2 py-1.5 text-xs font-semibold ${lang === 'lg' ? 'bg-emerald-500 text-white' : 'text-slate-600 dark:text-slate-300'}`}>LG</button>
          </div>
          {/* Dark Mode Toggle */}
          <button
            onClick={onToggleDarkMode}
            className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg transition-colors"
          >
            {isDarkMode ? (
              <Sun size={20} className="text-yellow-500" />
            ) : (
              <Moon size={20} className="text-slate-600" />
            )}
          </button>

          {/* Notifications */}
          <div className="relative">
            <button
              onClick={() => setShowNotifPanel(!showNotifPanel)}
              className="relative p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg transition-colors"
            >
              <Bell size={20} className="text-slate-600 dark:text-slate-300" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 bg-red-500 text-white text-xs w-5 h-5 flex items-center justify-center rounded-full">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>

            {showNotifPanel && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setShowNotifPanel(false)} />
                <div className="absolute right-0 top-full mt-2 w-80 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg z-50 overflow-hidden">
                  <div className="p-3 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
                    <span className="text-sm font-semibold text-slate-800 dark:text-white">{t('notifications')}</span>
                    {unreadCount > 0 && (
                      <button onClick={markAllNotificationsRead} className="text-xs text-emerald-600 hover:text-emerald-700 dark:text-emerald-400">{t('mark_all_read')}</button>
                    )}
                  </div>
                  <div className="max-h-64 overflow-auto">
                    {notifications.length === 0 && (
                      <p className="p-4 text-sm text-slate-500 text-center">{t('no_notifications')}</p>
                    )}
                    {notifications.slice(0, 10).map((n) => (
                      <button
                        key={n.id}
                        onClick={() => { markNotificationRead(n.id); setShowNotifPanel(false); }}
                        className={`w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-700/50 border-b border-slate-100 dark:border-slate-700/50 ${!n.isRead ? 'bg-blue-50/50 dark:bg-blue-900/10' : ''}`}
                      >
                        <p className={`text-sm ${!n.isRead ? 'font-medium text-slate-800 dark:text-white' : 'text-slate-500'}`}>{n.message}</p>
                        <p className="text-xs text-slate-400 mt-0.5">{new Date(n.createdAt).toLocaleString()}</p>
                      </button>
                    ))}
                  </div>
                  <div className="p-2 border-t border-slate-200 dark:border-slate-700">
                    <button
                      onClick={() => { setShowNotifPanel(false); if (onNavigate) onNavigate('notifications'); }}
                      className="w-full text-sm text-center text-emerald-600 hover:text-emerald-700 py-2"
                    >
                      {t('view_all_notifications')}
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* User Info with Dropdown */}
          <div className="relative pl-2 border-l border-slate-200 dark:border-slate-700">
            <button
              onClick={() => setShowUserMenu(!showUserMenu)}
              className="flex items-center gap-2 p-1 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg transition-colors"
            >
              <div className="w-8 h-8 bg-emerald-500 rounded-full flex items-center justify-center text-white font-medium">
                {currentUser?.firstName?.[0]}
                {currentUser?.lastName?.[0]}
              </div>
              <div className="hidden sm:block text-left">
                <p className="text-sm font-medium text-slate-800 dark:text-white">
                  {currentUser?.firstName} {currentUser?.lastName}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 capitalize">
                  {currentUser?.role === 'cashier' ? 'Sales Rep' : currentUser?.role}
                </p>
              </div>
              <ChevronDown size={16} className="text-slate-400 hidden sm:block" />
            </button>

            {/* Dropdown Menu */}
            {showUserMenu && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setShowUserMenu(false)}
                />
                <div className="absolute right-0 top-full mt-2 w-64 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg z-50 overflow-hidden">
                  <div className="p-4 border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-700/50">
                    <p className="font-semibold text-slate-800 dark:text-white">
                      {currentUser?.firstName} {currentUser?.lastName}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">{currentUser?.email}</p>
                    <p className="text-xs text-slate-500">@{currentUser?.username}</p>
                    {currentBranch ? (
                      <span className="inline-flex items-center gap-1 mt-2 text-xs bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 px-2 py-0.5 rounded">
                        <MapPin size={12} />
                        {currentBranch.name}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 mt-2 text-xs bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400 px-2 py-0.5 rounded">
                        <MapPin size={12} />
                        {t('no_branch_assigned')}
                      </span>
                    )}
                  </div>
                  <div className="p-2">
                    <button
                      onClick={() => {
                        setShowChangePassword(true);
                        setShowUserMenu(false);
                      }}
                      className="w-full flex items-center gap-3 px-3 py-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg text-left text-sm text-slate-700 dark:text-slate-300"
                    >
                      <Lock size={16} />
                      <span>{t('change_password')}</span>
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Change Password Modal */}
      <ChangePassword
        isOpen={showChangePassword}
        onClose={() => setShowChangePassword(false)}
      />
    </header>
  );
};
