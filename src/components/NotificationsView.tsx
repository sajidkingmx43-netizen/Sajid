import React, { useEffect, useState } from 'react';
import {
  Bell,
  BellOff,
  BellRing,
  CheckCheck,
  Heart,
  MessageCircle,
  UserCheck,
  UserPlus,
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
import { formatRelativeTimeBn } from '../utils/image';
import { Avatar } from './Avatar';

interface NotificationsViewProps {
  currentUserId?: string;
  notifications: NotificationItem[];
  onNavigateFromNotification: (item: NotificationItem) => void;
}

const ICON_MAP: Record<NotificationType, React.ReactNode> = {
  like: <Heart className="w-4 h-4 text-blue-600 fill-blue-600" />,
  comment: <MessageCircle className="w-4 h-4 text-blue-600" />,
  friend_request: <UserPlus className="w-4 h-4 text-blue-600" />,
  friend_accept: <UserCheck className="w-4 h-4 text-blue-600" />,
};

export const NotificationsView: React.FC<NotificationsViewProps> = ({
  currentUserId,
  notifications,
  onNavigateFromNotification,
}) => {
  const unreadCount = notifications.filter((n) => !n.read).length;

  const [pushSupported, setPushSupported] = useState(true);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushNote, setPushNote] = useState('');
  const [permissionDenied, setPermissionDenied] = useState(false);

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
        const isNativeOrOneSignal =
          env.mode === 'android-bridge' || env.mode === 'onesignal-sdk';
        setPermissionDenied(perm === 'denied');
        setPushEnabled(pref && (perm === 'granted' || (isNativeOrOneSignal && perm !== 'denied')));
        if (perm === 'denied') {
          setPushNote('ডিভাইসে নোটিফিকেশন ব্লক করা আছে। অ্যাপ/ব্রাউজার সেটিংস থেকে Allow করুন।');
        } else if (env.detailMessage) {
          setPushNote(env.detailMessage);
        }
      }
    };
    void loadStatus();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void loadStatus();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [currentUserId]);

  const handleTogglePush = async () => {
    if (!currentUserId || pushBusy) return;
    setPushBusy(true);
    setPushNote('');
    try {
      if (pushEnabled) {
        await unregisterDevicePush(currentUserId);
        setPushEnabled(false);
        setPermissionDenied(false);
        setPushNote('মেসেজ পুশ নোটিফিকেশন বন্ধ করা হয়েছে।');
      } else {
        const res = await registerDeviceForPush(currentUserId, true);
        if (res.ok) {
          setPushEnabled(true);
          setPermissionDenied(false);
          setPushNote('এই ডিভাইসে নতুন মেসেজের পুশ নোটিফিকেশন চালু হয়েছে।');
        } else if (res.reason === 'permission-denied') {
          setPushEnabled(false);
          setPermissionDenied(true);
          setPushNote('নোটিফিকেশন অনুমতি ব্লক করা আছে। অ্যাপ/ব্রাউজার সেটিংস থেকে Allow করুন।');
        } else if (res.reason === 'permission-default') {
          setPushEnabled(false);
          setPermissionDenied(false);
          setPushNote('নোটিফিকেশন অনুমতি দেওয়া হয়নি। চালু করতে আবার "চালু করুন" চাপুন।');
        } else if (res.reason === 'missing-vapid-key') {
          setPushEnabled(false);
          setPushNote(
            'ওয়েব পুশ চালু করতে Firebase Console থেকে Web Push VAPID Key (VITE_FIREBASE_VAPID_KEY) যুক্ত করুন।'
          );
        } else if (res.reason === 'webview-no-bridge') {
          setPushEnabled(false);
          setPushNote(
            'এই Android APK WebView-তে নেটিভ পুশ ব্রিজ যুক্ত নেই। বন্ধ থাকা অবস্থায় নোটিফিকেশন পেতে APK বিল্ডে নেটিভ Android FCM বা OneSignal SDK যুক্ত করুন।'
          );
        } else if (res.reason === 'unsupported') {
          setPushEnabled(false);
          setPushNote('এই ডিভাইসে ওয়েব পুশ নোটিফিকেশন সমর্থিত নয়।');
        } else {
          setPushEnabled(false);
          setPushNote('পুশ নোটিফিকেশন চালু করা যায়নি। আবার চেষ্টা করুন।');
        }
      }
    } finally {
      setPushBusy(false);
    }
  };

  const handleTap = async (item: NotificationItem) => {
    if (!item.read) {
      await markNotificationRead(item.id);
    }
    onNavigateFromNotification(item);
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-xs flex items-center justify-between gap-3">
        <h1 className="text-lg font-bold text-slate-900">নোটিফিকেশন</h1>
        {unreadCount > 0 && (
          <button
            type="button"
            onClick={() => markAllNotificationsRead(notifications)}
            className="inline-flex items-center gap-1.5 px-3 min-h-[40px] rounded-xl text-xs font-semibold text-blue-600 hover:bg-blue-50 transition-colors whitespace-nowrap"
          >
            <CheckCheck className="w-4 h-4" />
            সব পড়া হয়েছে
          </button>
        )}
      </div>

      {/* Push Notification Settings Card */}
      {currentUserId && (
        <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-xs">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  pushEnabled ? 'bg-blue-50 text-blue-600' : 'bg-slate-100 text-slate-500'
                }`}
              >
                {pushEnabled ? (
                  <BellRing className="w-5 h-5" />
                ) : (
                  <BellOff className="w-5 h-5" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900">মেসেজ পুশ নোটিফিকেশন</p>
                <p className="text-xs text-slate-500 truncate">
                  {pushEnabled
                    ? 'নতুন মেসেজ এলে এই ডিভাইসে অ্যালার্ট পাবেন'
                    : 'অ্যাপ বন্ধ থাকলেও নতুন মেসেজের নোটিফিকেশন পেতে চালু করুন'}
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
                  ? 'bg-blue-600 hover:bg-blue-700 text-white'
                  : 'bg-blue-50 hover:bg-blue-100 text-blue-700'
              } disabled:opacity-50`}
            >
              {pushBusy ? 'অপেক্ষা...' : pushEnabled ? 'চালু আছে' : 'চালু করুন'}
            </button>
          </div>
          {pushNote && (
            <div className="mt-2.5 pl-13 flex flex-wrap items-center gap-2">
              <p className="text-xs text-slate-600 leading-relaxed">{pushNote}</p>
              {permissionDenied && canOpenNativeNotificationSettings() && (
                <button
                  type="button"
                  onClick={() => openNativeNotificationSettings()}
                  className="text-xs font-semibold text-blue-600 hover:underline"
                >
                  সেটিংস খুলুন
                </button>
              )}
            </div>
          )}
        </div>
      )}

      <div className="bg-white border border-slate-200/80 rounded-2xl divide-y divide-slate-100 shadow-xs overflow-hidden">
        {notifications.length === 0 ? (
          <div className="p-10 text-center">
            <Bell className="w-8 h-8 text-blue-200 mx-auto mb-2" />
            <p className="text-sm font-semibold text-slate-700">কোনো নোটিফিকেশন নেই</p>
            <p className="text-xs text-slate-500 mt-1">
              কেউ লাইক, মন্তব্য বা বন্ধুত্বের অনুরোধ পাঠালে এখানে দেখা যাবে।
            </p>
          </div>
        ) : (
          notifications.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleTap(item)}
              className={`w-full text-left p-4 flex items-center gap-3.5 transition-colors hover:bg-slate-50 ${
                !item.read ? 'bg-blue-50/55' : 'bg-white'
              }`}
            >
              <div className="relative shrink-0">
                <Avatar src={item.actorPhoto} name={item.actorName} size="lg" />
                <div className="w-6 h-6 rounded-full bg-white border border-slate-200 flex items-center justify-center absolute -bottom-1 -right-1 shadow-xs">
                  {ICON_MAP[item.type]}
                </div>
              </div>

              <div className="flex-1 min-w-0">
                <p className="text-sm text-slate-800 leading-snug">
                  <span className={!item.read ? 'font-semibold text-slate-950' : 'font-normal'}>
                    {item.message}
                  </span>
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  {formatRelativeTimeBn(item.createdAt)}
                </p>
              </div>
            </button>
          ))
        )}
      </div>
    </div>
  );
};
