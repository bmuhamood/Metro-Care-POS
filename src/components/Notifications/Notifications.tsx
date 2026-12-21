import React from 'react';
import { Bell, Check, CheckCheck, AlertTriangle, Package, ArrowLeftRight, TrendingUp } from 'lucide-react';
import { useStore } from '../../store/useStore';

export const Notifications: React.FC = () => {
  const { notifications, markNotificationRead, markAllNotificationsRead } = useStore();

  const getNotificationIcon = (type: string) => {
    switch (type) {
      case 'low_stock':
        return <AlertTriangle size={20} className="text-yellow-500" />;
      case 'out_of_stock':
        return <Package size={20} className="text-red-500" />;
      case 'large_sale':
        return <TrendingUp size={20} className="text-emerald-500" />;
      case 'transfer_completed':
        return <ArrowLeftRight size={20} className="text-blue-500" />;
      default:
        return <Bell size={20} className="text-slate-500" />;
    }
  };

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between flex-wrap gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-800 dark:text-white">Notifications</h2>
          <p className="text-slate-500">{unreadCount} unread notifications</p>
        </div>
        {unreadCount > 0 && (
          <button
            onClick={markAllNotificationsRead}
            className="flex items-center gap-2 px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg transition-colors"
          >
            <CheckCheck size={18} />
            Mark All as Read
          </button>
        )}
      </div>

      <div className="space-y-3">
        {notifications.length === 0 ? (
          <div className="bg-white dark:bg-slate-800 rounded-xl p-12 shadow-sm border border-slate-200 dark:border-slate-700 text-center">
            <Bell size={48} className="mx-auto text-slate-300 mb-4" />
            <p className="text-slate-500">No notifications</p>
          </div>
        ) : (
          notifications.map((notification) => (
            <div
              key={notification.id}
              className={`bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border transition-all ${
                notification.isRead
                  ? 'border-slate-200 dark:border-slate-700'
                  : 'border-emerald-200 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-900/10'
              }`}
            >
              <div className="flex items-start gap-4">
                <div className="p-2 bg-slate-100 dark:bg-slate-700 rounded-lg">
                  {getNotificationIcon(notification.type)}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <h3 className={`font-medium ${
                        notification.isRead
                          ? 'text-slate-600 dark:text-slate-400'
                          : 'text-slate-800 dark:text-white'
                      }`}>
                        {notification.title}
                      </h3>
                      <p className="text-sm text-slate-500 mt-1">{notification.message}</p>
                    </div>
                    {!notification.isRead && (
                      <button
                        onClick={() => markNotificationRead(notification.id)}
                        className="p-1.5 text-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-lg"
                        title="Mark as read"
                      >
                        <Check size={16} />
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-slate-400 mt-2">
                    {new Date(notification.createdAt).toLocaleString()}
                  </p>
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
