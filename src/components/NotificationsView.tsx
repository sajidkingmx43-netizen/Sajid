import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Bell,
  BellOff,
  BellRing,
  CheckCheck,
  Eye,
  Heart,
  MessageCircle,
  Sparkles,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { markAllNotificationsRead, markNotificationRead } from '../services/brothersApi';
import {
  canOpenNativeNotificationSettings,
  getBrowserPermissionState,
  getPushEnvironmentInfo,
  getPushNotificationPreference,
  openNativeNotificationSettings,
  registerDeviceForPush,
  unregisterDevicePush,
} from '../services/fcm';
import type { NotificationItem, NotificationType } from '../types';
import { useAppPreferences } from '../utils/i18n';
import { Avatar } from './Avatar';

interface NotificationsViewProps {
  currentUserId?: string;
  notifications: NotificationItem[];
  onNavigateFromNotification: (item: NotificationItem) => void;
}

type NotificationFilterTab = 'all' | 'interactions' | 'connections';

const ICON_MAP: Record<NotificationType, React.ReactNode> = {
  like: <Heart className="w-4 h-4 text-[#397BDB] dark:text-[#8AB9FF] fill-current" />,
  comment: <MessageCircle className="w-4 h-4 text-[#397BDB] dark:text-[#8AB9FF]" />,
  friend_request: <UserPlus className="w-4 h-4 text-[#101D35] dark:text-[#8AB9FF]" />,
  friend_accept: <UserCheck className="w-4 h-4 text-[#397BDB] dark:text-[#8AB9FF]" />,
  follow: <Sparkles className="w-4 h-4 text-[#397BDB] dark:text-[#8AB9FF]" />,
  story_reaction: <Sparkles className="w-4 h-4 text-rose-500" />,
  story_view: <Eye className="w-4 h-4 text-[#397BDB] dark:text-[#8AB9FF]" />,
};

export const NotificationsView: React.FC<NotificationsViewProps> = ({
  currentUserId,
  notifications,
  onNavigateFromNotification,
}) => {
  const { t, relTime } = useAppPreferences();
  const unreadCount = notifications.filter((n) => !n.read).length;

  const [filterTab, setFilterTab] = useState<NotificationFilterTab>('all');
  const [pushSupported, setPushSupported] = useState(true);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushNote, setPushNote] = useState('');
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [actionError, setActionError] = useState('');

  const filteredNotifications = useMemo(() => {
    if (filterTab === 'interactions') {
      return notifications.filter(
        (n) =>
          n.type === 'like' ||
          n.type === 'comment' ||
          n.type === 'story_reaction' ||
          n.type === 'story_view'
      );
    }
    if (filterTab === 'connections') {
      return notifications.filter(
        (n) => n.type === 'friend_request' || n.type === 'friend_accept' || n.type === 'follow'
      );
    }
    return notifications;
  }, [notifications, filterTab]);

  useEffect(() => {
    let active = true;
    const loadStatus = async () => {
      const env = await getPushEnvironmentInfo();
      if (!active) return;
      setPushSupported(env.supported);
      if (!env.supported) {
        setPushNote(env.detailMessage);
        return;
      }

      if (currentUserId) {
        const pref = await getPushNotificationPreference(currentUserId);
        if (!active) return;
        const perm = getBrowserPermissionState();
        setPermissionDenied(perm === 'denied');
        setPushEnabled(pref && perm === 'granted');
        if (perm === 'denied') {
          setPushNote(
            t(
              'ডিভাইসে নোটিফিকেশন ব্লক করা আছে। অ্যাপ/ব্রাউজার সেটিংস থেকে Allow করুন।',
              'Notifications are blocked on this device. Allow them in app/browser settings.'
            )
          );
        } else if (env.detailMessage) {
          setPushNote(env.detailMessage);
        }
      }
    };
    void loadStatus();
    const onResumePerm = () => {
      void loadStatus();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void loadStatus();
      }
    };
    window.addEventListener('brothers:app-resume-permissions', onResumePerm);
    window.addEventListener('brothers:native-push-permission', onResumePerm);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      active = false;
      window.removeEventListener('brothers:app-resume-permissions', onResumePerm);
      window.removeEventListener('brothers:native-push-permission', onResumePerm);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [currentUserId, t]);

  const handleTogglePush = async () => {
    if (!currentUserId || pushBusy) return;
    setPushBusy(true);
    setPushNote('');
    try {
      if (pushEnabled) {
        await unregisterDevicePush(currentUserId);
        setPushEnabled(false);
        setPermissionDenied(false);
        setPushNote(
          t('মেসেজ পুশ নোটিফিকেশন বন্ধ করা হয়েছে।', 'Message push notifications disabled.')
        );
      } else {
        const res = await registerDeviceForPush(currentUserId, true);
        if (res.ok) {
          setPushEnabled(true);
          setPermissionDenied(false);
          setPushNote(
            t(
              'এই ডিভাইসে নতুন মেসেজের পুশ নোটিফিকেশন চালু হয়েছে।',
              'Push notifications enabled for new messages on this device.'
            )
          );
        } else if (res.reason === 'permission-denied') {
          setPushEnabled(false);
          setPermissionDenied(true);
          setPushNote(
            t(
              'নোটিফিকেশন অনুমতি ব্লক করা আছে। অ্যাপ/ব্রাউজার সেটিংস থেকে Allow করুন।',
              'Notification permission is blocked. Enable it in device settings.'
            )
          );
        } else if (res.reason === 'permission-default') {
          setPushEnabled(false);
          setPermissionDenied(false);
          setPushNote(
            t(
              'নোটিফিকেশন অনুমতি দেওয়া হয়নি। চালু করতে আবার "চালু করুন" চাপুন।',
              'Permission not granted. Tap Enable again to allow alerts.'
            )
          );
        } else if (res.reason === 'missing-vapid-key') {
          setPushEnabled(false);
          setPushNote(
            t(
              'ওয়েব পুশ চালু করতে Firebase Console থেকে Web Push VAPID Key (VITE_FIREBASE_VAPID_KEY) যুক্ত করুন।',
              'Configure VITE_FIREBASE_VAPID_KEY from Firebase Console for web push.'
            )
          );
        } else if (res.reason === 'webview-no-bridge') {
          setPushEnabled(false);
          setPushNote(
            t(
              'এই Android APK WebView-তে নেটিভ পুশ ব্রিজ যুক্ত নেই। বন্ধ থাকা অবস্থায় নোটিফিকেশন পেতে APK বিল্ডে নেটিভ Android FCM বা OneSignal SDK যুক্ত করুন।',
              'Native push bridge not detected in this APK WebView.'
            )
          );
        } else if (res.reason === 'unsupported') {
          setPushEnabled(false);
          setPushNote(
            t(
              'এই ডিভাইসে ওয়েব পুশ নোটিফিকেশন সমর্থিত নয়।',
              'Web push is not supported on this device.'
            )
          );
        } else {
          setPushEnabled(false);
          setPushNote(
            t(
              'পুশ নোটিফিকেশন চালু করা যায়নি। আবার চেষ্টা করুন।',
              'Could not enable push notifications. Try again.'
            )
          );
        }
      }
    } finally {
      setPushBusy(false);
    }
  };

  const handleTap = async (item: NotificationItem) => {
    setActionError('');
    if (!item.read) {
      try {
        await markNotificationRead(item.id);
      } catch (err) {
        setActionError(
          err instanceof Error && err.message
            ? err.message
            : t('নোটিফিকেশন আপডেট করা যায়নি।', 'Could not update notification.')
        );
      }
    }
    onNavigateFromNotification(item);
  };

  const handleMarkAllRead = async () => {
    setActionError('');
    try {
      await markAllNotificationsRead(notifications);
    } catch (err) {
      setActionError(
        err instanceof Error && err.message
          ? err.message
          : t('সব নোটিফিকেশন পড়া হিসেবে চিহ্নিত করা যায়নি।', 'Could not mark notifications read.')
      );
    }
  };

  return (
    <div className="space-y-3 sm:space-y-4">
      <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl p-3.5 sm:p-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-lg font-bold text-[#101D35] dark:text-white">
              {t('নোটিফিকেশন', 'Notifications')}
            </h1>
            {unreadCount > 0 && (
              <p className="text-xs font-semibold text-[#397BDB] dark:text-[#8AB9FF]">
                {unreadCount} {t('টি নতুন নোটিফিকেশন', 'unread alerts')}
              </p>
            )}
          </div>
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={handleMarkAllRead}
              className="inline-flex items-center gap-1.5 px-3 min-h-[40px] rounded-xl text-xs font-semibold text-[#397BDB] dark:text-[#8AB9FF] bg-[#EAF2FF] dark:bg-[#16243F] hover:bg-blue-100 dark:hover:bg-[#1E3156] transition-colors whitespace-nowrap"
            >
              <CheckCheck className="w-4 h-4" />
              {t('সব পড়া হয়েছে', 'Mark all read')}
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {(
            [
              { id: 'all', label: t('সব', 'All') },
              { id: 'interactions', label: t('লাইক ও মন্তব্য', 'Likes & Comments') },
              { id: 'connections', label: t('বন্ধু ও ফলো', 'Friends & Follows') },
            ] as const
          ).map((tab) => {
            const active = filterTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterTab(tab.id)}
                className={`px-3.5 min-h-[38px] rounded-xl text-xs font-semibold whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-gradient-to-r from-[#101D35] to-[#397BDB] text-white shadow-xs'
                    : 'bg-[#EAF2FF]/70 dark:bg-[#16243F] text-[#101D35] dark:text-slate-200 hover:bg-[#EAF2FF] dark:hover:bg-[#1E3156]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {actionError && (
        <div className="mx-3 sm:mx-0 p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span className="truncate">{actionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionError('')}
            aria-label={t('বন্ধ করুন', 'Dismiss')}
            className="p-1 rounded-lg hover:bg-red-100 dark:hover:bg-red-900/50 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {currentUserId && (
        <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl p-3.5 sm:p-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  pushEnabled
                    ? 'bg-[#EAF2FF] dark:bg-[#16243F] text-[#397BDB] dark:text-[#8AB9FF]'
                    : 'bg-slate-100 dark:bg-[#16243F] text-slate-500 dark:text-slate-400'
                }`}
              >
                {pushEnabled ? <BellRing className="w-5 h-5" /> : <BellOff className="w-5 h-5" />}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-[#101D35] dark:text-white">
                  {t('মেসেজ পুশ নোটিফিকেশন', 'Message Push Notifications')}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                  {pushEnabled
                    ? t('নতুন মেসেজ এলে এই ডিভাইসে অ্যালার্ট পাবেন', 'You will receive alerts on this device')
                    : t('অ্যাপ বন্ধ থাকলেও নতুন মেসেজের নোটিফিকেশন পেতে চালু করুন', 'Enable alerts even when the app is closed')}
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={pushEnabled}
              disabled={!pushSupported || pushBusy}
              onClick={handleTogglePush}
              className={`px-3.5 min-h-[40px] rounded-xl text-xs font-semibold transition-colors shrink-0 whitespace-nowrap ${
                pushEnabled
                  ? 'bg-[#397BDB] hover:bg-[#2E6BC7] text-white'
                  : 'bg-[#EAF2FF] dark:bg-[#16243F] hover:bg-blue-100 text-[#101D35] dark:text-[#8AB9FF]'
              } disabled:opacity-50`}
            >
              {pushBusy
                ? t('অপেক্ষা...', 'Wait...')
                : pushEnabled
                ? t('চালু আছে', 'Enabled')
                : t('চালু করুন', 'Enable')}
            </button>
          </div>
          {pushNote && (
            <div className="mt-2.5 pl-0 sm:pl-13 flex flex-wrap items-center gap-2">
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{pushNote}</p>
              {permissionDenied && canOpenNativeNotificationSettings() && (
                <button
                  type="button"
                  onClick={() => openNativeNotificationSettings()}
                  className="text-xs font-semibold text-[#397BDB] dark:text-[#8AB9FF] hover:underline"
                >
                  {t('সেটিংস খুলুন', 'Open Settings')}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl divide-y divide-slate-100 dark:divide-[#1E3156] overflow-hidden">
        {filteredNotifications.length === 0 ? (
          <div className="p-10 text-center">
            <Bell className="w-8 h-8 text-[#397BDB]/40 mx-auto mb-2" />
            <p className="text-sm font-semibold text-[#101D35] dark:text-white">
              {t('কোনো নোটিফিকেশন নেই', 'No notifications')}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {t(
                'কেউ লাইক, মন্তব্য বা বন্ধুত্বের অনুরোধ পাঠালে এখানে দেখা যাবে।',
                'Likes, comments, follows, and friend requests appear here.'
              )}
            </p>
          </div>
        ) : (
          filteredNotifications.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleTap(item)}
              className={`w-full text-left p-3.5 sm:p-4 flex items-center gap-3.5 transition-colors hover:bg-[#EAF2FF]/55 dark:hover:bg-[#16243F]/80 ${
                !item.read ? 'bg-[#EAF2FF]/70 dark:bg-[#16243F]/75' : 'bg-transparent'
              }`}
            >
              <div className="relative shrink-0">
                <Avatar src={item.actorPhoto} name={item.actorName} size="lg" />
                <div className="w-6 h-6 rounded-full bg-white dark:bg-[#0F1A2E] border border-[#397BDB]/25 dark:border-[#243758] flex items-center justify-center absolute -bottom-1 -right-1 shadow-xs">
                  {ICON_MAP[item.type] || ICON_MAP.like}
                </div>
              </div>

              <div className="flex-1 min-w-0">
                <p className="text-sm text-[#101D35] dark:text-slate-200 leading-snug">
                  <span
                    className={
                      !item.read
                        ? 'font-semibold text-[#101D35] dark:text-white'
                        : 'font-normal'
                    }
                  >
                    {item.message}
                  </span>
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {relTime(item.createdAt)}
                </p>
              </div>

              {!item.read && (
                <span
                  aria-label={t('অপঠিত', 'Unread')}
                  className="w-2.5 h-2.5 rounded-full bg-[#397BDB] shrink-0"
                />
              )}
            </button>
          ))
        )}
      </div>
    </div>
  );
};
