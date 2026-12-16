import React, { useEffect, useMemo, useState } from 'react';
import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  sendEmailVerification,
  updatePassword,
  updateProfile,
} from 'firebase/auth';
import {
  AlertCircle,
  ArrowLeft,
  Bell,
  BellOff,
  BellRing,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Eye,
  EyeOff,
  Globe,
  HelpCircle,
  Info,
  KeyRound,
  Languages,
  Lock,
  LogOut,
  MailCheck,
  Monitor,
  Moon,
  Palette,
  Shield,
  ShieldCheck,
  Sun,
  User as UserIcon,
  UserCheck,
  Volume2,
} from 'lucide-react';
import { auth, isFirestoreBackgroundWritesPaused } from '../firebase';
import {
  toggleBlockUserInConversation,
  toggleConversationMute,
  updateUserPresence,
  updateUserPrivacyMode,
  updateUserProfile,
} from '../services/brothersApi';
import {
  canOpenNativeNotificationSettings,
  getBrowserPermissionState,
  getPushEnvironmentInfo,
  getPushNotificationPreference,
  openNativeNotificationSettings,
  registerDeviceForPush,
  unregisterDevicePush,
} from '../services/fcm';
import type { Conversation, UserPublic } from '../types';
import { useAppPreferences } from '../utils/i18n';
import { Avatar } from './Avatar';

type SettingsSection =
  | 'menu'
  | 'account'
  | 'appearance'
  | 'privacy'
  | 'security'
  | 'notifications'
  | 'help'
  | 'about';

interface SettingsViewProps {
  currentUser: UserPublic;
  allUsersMap: Map<string, UserPublic>;
  conversations: Conversation[];
  isAdmin?: boolean;
  onBack: () => void;
  onOpenProfile: () => void;
  onOpenFriends: () => void;
  onOpenAdmin?: () => void;
  onSignOut: () => Promise<void>;
}

const PRESENCE_HIDDEN_KEY = 'brothers_presence_hidden';

function readPresenceHiddenPref(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(PRESENCE_HIDDEN_KEY) === '1';
  } catch {
    return false;
  }
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  currentUser,
  allUsersMap,
  conversations,
  isAdmin = false,
  onBack,
  onOpenProfile,
  onOpenFriends,
  onOpenAdmin,
  onSignOut,
}) => {
  const { t, num, themeMode, setThemeMode, lang, setLang } = useAppPreferences();
  const [section, setSection] = useState<SettingsSection>('menu');

  // Account Settings state
  const [displayNameDraft, setDisplayNameDraft] = useState(currentUser.displayName);
  const [accountSaving, setAccountSaving] = useState(false);
  const [accountSuccess, setAccountSuccess] = useState('');
  const [accountError, setAccountError] = useState('');
  const [verifySent, setVerifySent] = useState(false);
  const [verifyError, setVerifyError] = useState('');
  const [verifyTick, setVerifyTick] = useState(0);

  // Privacy state
  const [presenceHidden, setPresenceHidden] = useState<boolean>(() => readPresenceHiddenPref());
  const [privacyModeDraft, setPrivacyModeDraft] = useState<'public' | 'friends'>(
    currentUser.privacyMode === 'friends' ? 'friends' : 'public'
  );
  const [privacyBusy, setPrivacyBusy] = useState(false);
  const [privacyMsg, setPrivacyMsg] = useState('');
  const [unblockBusyId, setUnblockBusyId] = useState<string | null>(null);

  // Security / Change Password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [pwSaving, setPwSaving] = useState(false);
  const [pwSuccess, setPwSuccess] = useState('');
  const [pwError, setPwError] = useState('');

  // Notifications state
  const [pushSupported, setPushSupported] = useState(true);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushNote, setPushNote] = useState('');
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [unmuteBusyId, setUnmuteBusyId] = useState<string | null>(null);

  // Help & Logout confirmation state
  const [openFaqId, setOpenFaqId] = useState<string | null>('upload');
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const firebaseUser = auth.currentUser;
  const providerIds = useMemo(
    () => firebaseUser?.providerData?.map((p) => p.providerId) || [],
    [firebaseUser]
  );
  const hasPasswordProvider = providerIds.includes('password');
  const hasGoogleProvider = providerIds.includes('google.com');

  useEffect(() => {
    setDisplayNameDraft(currentUser.displayName);
  }, [currentUser.displayName]);

  useEffect(() => {
    setPrivacyModeDraft(currentUser.privacyMode === 'friends' ? 'friends' : 'public');
  }, [currentUser.privacyMode]);

  useEffect(() => {
    let active = true;
    const loadPushStatus = async () => {
      const env = await getPushEnvironmentInfo();
      if (!active) return;
      setPushSupported(env.supported);
      if (!env.supported) {
        setPushNote(env.detailMessage);
        return;
      }
      const pref = await getPushNotificationPreference(currentUser.uid);
      if (!active) return;
      const perm = getBrowserPermissionState();
      setPermissionDenied(perm === 'denied');
      setPushEnabled(pref && perm === 'granted');
      if (perm === 'denied') {
        setPushNote(
          t(
            'ডিভাইসে নোটিফিকেশন অনুমতি ব্লক করা আছে। সেটিংস থেকে Allow করুন।',
            'Notification permission is blocked on this device. Allow it in device settings.'
          )
        );
      } else if (env.detailMessage) {
        setPushNote(env.detailMessage);
      }
    };
    void loadPushStatus();
    const onResumePerm = () => {
      void loadPushStatus();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void loadPushStatus();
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
  }, [currentUser.uid, t]);

  const blockedConversations = useMemo(() => {
    return conversations.filter(
      (c) => c.type !== 'group' && Boolean(c.blockedBy?.[currentUser.uid])
    );
  }, [conversations, currentUser.uid]);

  const mutedConversations = useMemo(() => {
    return conversations.filter((c) => Boolean(c.mutedBy?.[currentUser.uid]));
  }, [conversations, currentUser.uid]);

  const openSection = (target: SettingsSection) => {
    setAccountError('');
    setAccountSuccess('');
    setPrivacyMsg('');
    setPwError('');
    setPwSuccess('');
    setSection(target);
  };

  const getPasswordStrength = (pw: string): { label: string; colorClass: string } => {
    if (!pw) return { label: '', colorClass: '' };
    let score = 0;
    if (pw.length >= 6) score += 1;
    if (pw.length >= 8) score += 1;
    if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1;
    if (/\d/.test(pw)) score += 1;
    if (/[^A-Za-z0-9]/.test(pw)) score += 1;

    if (score <= 2) {
      return {
        label: t('পাসওয়ার্ডের মান: সাধারণ', 'Password strength: Basic'),
        colorClass: 'text-amber-700 dark:text-amber-400',
      };
    }
    if (score === 3) {
      return {
        label: t('পাসওয়ার্ডের মান: মাঝারি', 'Password strength: Medium'),
        colorClass: 'text-blue-700 dark:text-blue-400',
      };
    }
    return {
      label: t('পাসওয়ার্ডের মান: শক্তিশালী', 'Password strength: Strong'),
      colorClass: 'text-emerald-700 dark:text-emerald-400',
    };
  };

  // --- Handlers: Appearance & Language ---
  const handleSelectTheme = (nextMode: 'light' | 'dark' | 'auto') => {
    setThemeMode(nextMode);
    const resolvedTheme: 'light' | 'dark' =
      nextMode === 'auto'
        ? typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches
          ? 'dark'
          : 'light'
        : nextMode;
    if (!isFirestoreBackgroundWritesPaused()) {
      void updateUserProfile(currentUser.uid, {
        displayName: currentUser.displayName,
        bio: currentUser.bio,
        photoURL: currentUser.photoURL,
        coverURL: currentUser.coverURL,
        theme: resolvedTheme,
      }).catch(() => {});
    }
  };

  const handleSelectLanguage = (nextLang: 'bn' | 'en') => {
    setLang(nextLang);
    if (!isFirestoreBackgroundWritesPaused()) {
      void updateUserProfile(currentUser.uid, {
        displayName: currentUser.displayName,
        bio: currentUser.bio,
        photoURL: currentUser.photoURL,
        coverURL: currentUser.coverURL,
        language: nextLang,
      }).catch(() => {});
    }
  };

  // --- Handlers: Account Settings ---
  const handleSaveDisplayName = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = displayNameDraft.trim();
    setAccountError('');
    setAccountSuccess('');
    if (!trimmed) {
      setAccountError(t('নাম খালি রাখা যাবে না।', 'Display name cannot be empty.'));
      return;
    }
    setAccountSaving(true);
    try {
      await updateUserProfile(currentUser.uid, {
        displayName: trimmed,
        bio: currentUser.bio,
        photoURL: currentUser.photoURL,
        coverURL: currentUser.coverURL,
      });
      if (auth.currentUser && auth.currentUser.uid === currentUser.uid) {
        await updateProfile(auth.currentUser, { displayName: trimmed.slice(0, 60) });
      }
      setAccountSuccess(t('অ্যাকাউন্টের নাম সফলভাবে আপডেট হয়েছে।', 'Display name updated successfully.'));
    } catch (err) {
      setAccountError(
        err instanceof Error && err.message
          ? err.message
          : t('নাম পরিবর্তন করা যায়নি।', 'Could not update display name.')
      );
    } finally {
      setAccountSaving(false);
    }
  };

  const handleSendVerification = async () => {
    if (!auth.currentUser) return;
    setVerifyError('');
    try {
      await sendEmailVerification(auth.currentUser);
      setVerifySent(true);
    } catch {
      setVerifyError(
        t(
          'ভেরিফিকেশন ইমেইল পাঠানো যায়নি। কিছুক্ষণ পর আবার চেষ্টা করুন।',
          'Could not send verification email. Please try again later.'
        )
      );
    }
  };

  const handleRefreshVerification = async () => {
    if (!auth.currentUser) return;
    setVerifyError('');
    try {
      await auth.currentUser.reload();
      setVerifyTick((v) => v + 1);
    } catch {
      setVerifyError(
        t('স্ট্যাটাস রিফ্রেশ করা যায়নি। আবার চেষ্টা করুন।', 'Could not refresh status. Try again.')
      );
    }
  };

  // --- Handlers: Privacy ---
  const handleTogglePresenceVisibility = async () => {
    if (privacyBusy) return;
    const nextHidden = !presenceHidden;
    setPrivacyBusy(true);
    setPrivacyMsg('');
    try {
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(PRESENCE_HIDDEN_KEY, nextHidden ? '1' : '0');
        }
      } catch {
        // Ignore storage errors
      }
      setPresenceHidden(nextHidden);
      if (!isFirestoreBackgroundWritesPaused()) {
        await updateUserPresence(currentUser.uid, !nextHidden);
      }
      setPrivacyMsg(
        nextHidden
          ? t(
              'অ্যাক্টিভ স্ট্যাটাস বন্ধ করা হয়েছে — আপনি এখন অফলাইন হিসেবে দেখা যাবেন।',
              'Active status disabled — you will appear offline.'
            )
          : t('অ্যাক্টিভ স্ট্যাটাস চালু করা হয়েছে।', 'Active status enabled.')
      );
    } catch {
      setPrivacyMsg(t('স্ট্যাটাস আপডেট করা যায়নি।', 'Could not update status.'));
    } finally {
      setPrivacyBusy(false);
    }
  };

  const handleChangeProfilePrivacy = async (nextMode: 'public' | 'friends') => {
    if (privacyBusy || privacyModeDraft === nextMode) return;
    setPrivacyBusy(true);
    setPrivacyMsg('');
    try {
      await updateUserPrivacyMode(currentUser.uid, nextMode);
      setPrivacyModeDraft(nextMode);
      setPrivacyMsg(
        nextMode === 'friends'
          ? t(
              'প্রোফাইল প্রাইভেসি "শুধু বন্ধু" করা হয়েছে। এখন শুধু বন্ধুরা আপনার প্রোফাইলের পোস্ট দেখতে পাবেন।',
              'Profile privacy set to Friends Only.'
            )
          : t('প্রোফাইল প্রাইভেসি "সবার জন্য উন্মুক্ত" করা হয়েছে।', 'Profile privacy set to Public.')
      );
    } catch {
      setPrivacyMsg(t('প্রোফাইল প্রাইভেসি আপডেট করা যায়নি।', 'Could not update profile privacy.'));
    } finally {
      setPrivacyBusy(false);
    }
  };

  const handleUnblockFromSettings = async (conv: Conversation) => {
    const otherUid = conv.participants.find((id) => id !== currentUser.uid);
    if (!otherUid) return;
    setUnblockBusyId(conv.conversationId);
    try {
      await toggleBlockUserInConversation(currentUser.uid, otherUid, conv, false);
      setPrivacyMsg(t('ব্যবহারকারীকে সফলভাবে আনব্লক করা হয়েছে।', 'User unblocked successfully.'));
    } catch {
      setPrivacyMsg(t('আনব্লক করা যায়নি। আবার চেষ্টা করুন।', 'Could not unblock user. Try again.'));
    } finally {
      setUnblockBusyId(null);
    }
  };

  // --- Handlers: Security / Change Password ---
  const mapPasswordChangeError = (err: unknown): string => {
    const code = (err as { code?: string })?.code || '';
    if (
      code === 'auth/wrong-password' ||
      code === 'auth/invalid-credential' ||
      code === 'auth/invalid-login-credentials'
    ) {
      return t('বর্তমান পাসওয়ার্ডটি সঠিক নয়।', 'Current password is incorrect.');
    }
    if (code === 'auth/weak-password') {
      return t('নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।', 'New password must be at least 6 characters.');
    }
    if (code === 'auth/too-many-requests') {
      return t(
        'অনেকবার ভুল চেষ্টা করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।',
        'Too many attempts. Please wait and try again.'
      );
    }
    if (code === 'auth/requires-recent-login') {
      return t(
        'নিরাপত্তার জন্য দয়া করে লগআউট করে পুনরায় লগইন করে চেষ্টা করুন।',
        'Please sign out and sign back in to change your password.'
      );
    }
    if (code === 'auth/network-request-failed') {
      return t('ইন্টারনেট সংযোগ পাওয়া যায়নি।', 'Network error. Please check your connection.');
    }
    return t('পাসওয়ার্ড পরিবর্তন করা যায়নি। আবার চেষ্টা করুন।', 'Could not change password.');
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError('');
    setPwSuccess('');

    const user = auth.currentUser;
    if (!user || !user.email) {
      setPwError(t('অ্যাকাউন্ট তথ্য পাওয়া যায়নি। পুনরায় লগইন করুন।', 'Account not found. Sign in again.'));
      return;
    }

    if (!currentPassword || !newPassword || !confirmPassword) {
      setPwError(t('সবগুলো পাসওয়ার্ড ঘর পূরণ করুন।', 'Fill in all password fields.'));
      return;
    }

    if (newPassword.length < 6) {
      setPwError(t('নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।', 'New password must be at least 6 characters.'));
      return;
    }

    if (newPassword === currentPassword) {
      setPwError(
        t(
          'নতুন পাসওয়ার্ড অবশ্যই বর্তমান পাসওয়ার্ডের চেয়ে আলাদা হতে হবে।',
          'New password must differ from current password.'
        )
      );
      return;
    }

    if (newPassword !== confirmPassword) {
      setPwError(
        t('নতুন পাসওয়ার্ড এবং নিশ্চিতকরণ পাসওয়ার্ড মেলেনি।', 'New password and confirmation do not match.')
      );
      return;
    }

    setPwSaving(true);
    try {
      const credential = EmailAuthProvider.credential(user.email, currentPassword);
      await reauthenticateWithCredential(user, credential);
      await updatePassword(user, newPassword);

      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setShowCurrentPw(false);
      setShowNewPw(false);
      setShowConfirmPw(false);
      setPwSuccess(t('পাসওয়ার্ড সফলভাবে পরিবর্তন হয়েছে!', 'Password updated successfully!'));
    } catch (err) {
      setPwError(mapPasswordChangeError(err));
    } finally {
      setPwSaving(false);
    }
  };

  // --- Handlers: Notifications ---
  const handleTogglePush = async () => {
    if (pushBusy) return;
    setPushBusy(true);
    setPushNote('');
    try {
      if (pushEnabled) {
        await unregisterDevicePush(currentUser.uid);
        setPushEnabled(false);
        setPermissionDenied(false);
        setPushNote(t('পুশ নোটিফিকেশন বন্ধ করা হয়েছে।', 'Push notifications turned off.'));
      } else {
        const res = await registerDeviceForPush(currentUser.uid, true);
        if (res.ok) {
          setPushEnabled(true);
          setPermissionDenied(false);
          setPushNote(
            t('এই ডিভাইসে মেসেজ পুশ নোটিফিকেশন চালু হয়েছে।', 'Push notifications enabled on this device.')
          );
        } else if (res.reason === 'permission-denied') {
          setPushEnabled(false);
          setPermissionDenied(true);
          setPushNote(
            t(
              'ডিভাইসে নোটিফিকেশন অনুমতি ব্লক করা আছে। সেটিংস থেকে Allow করুন।',
              'Notification permission is blocked. Allow it in device settings.'
            )
          );
        } else if (res.reason === 'permission-default') {
          setPushEnabled(false);
          setPushNote(
            t(
              'নোটিফিকেশন অনুমতি দেওয়া হয়নি। চালু করতে আবার চাপুন।',
              'Notification permission was not granted. Tap again to enable.'
            )
          );
        } else if (res.reason === 'missing-vapid-key') {
          setPushEnabled(false);
          setPushNote(t('ওয়েব পুশের জন্য VAPID কী কনফিগার করা নেই।', 'VAPID key not configured.'));
        } else if (res.reason === 'webview-no-bridge') {
          setPushEnabled(false);
          setPushNote(
            t('এই Android WebView পরিবেশে নেটিভ পুশ ব্রিজ নেই।', 'No native push bridge in WebView.')
          );
        } else {
          setPushEnabled(false);
          setPushNote(t('পুশ নোটিফিকেশন চালু করা যায়নি।', 'Could not enable push notifications.'));
        }
      }
    } finally {
      setPushBusy(false);
    }
  };

  const handleUnmuteConversation = async (convId: string) => {
    setUnmuteBusyId(convId);
    try {
      await toggleConversationMute(convId, currentUser.uid, false);
    } finally {
      setUnmuteBusyId(null);
    }
  };

  const handleConfirmLogout = async () => {
    setLoggingOut(true);
    try {
      await onSignOut();
    } finally {
      setLoggingOut(false);
    }
  };

  const strength = getPasswordStrength(newPassword);

  const faqItems = [
    {
      id: 'upload',
      question: t('ছবি, ভিডিও ও ভয়েস কীভাবে কাজ করে?', 'How do photos, videos & voice work?'),
      answer: t(
        'ফোন গ্যালারি থেকে ছবি সরাসরি পোস্ট ও চ্যাটে পাঠানো যায়। রিলস, ভিডিও এবং ভয়েস মেসেজ নিরাপদ Cloudinary সার্ভারে আপলোড হয় এবং মূল ফাইল ডাটাবেসে রাখা হয় না।',
        'Photos can be shared directly in posts and chats. Reels videos and voice messages upload securely via Cloudinary signed uploads while keeping database storage lightweight.'
      ),
    },
    {
      id: 'password',
      question: t('পাসওয়ার্ড পরিবর্তন বা রিসেট কীভাবে করবো?', 'How do I change or reset my password?'),
      answer: t(
        'সেটিংস > নিরাপত্তা > পাসওয়ার্ড পরিবর্তন থেকে বর্তমান পাসওয়ার্ড যাচাই করে নতুন পাসওয়ার্ড সেট করুন। ভুলে গেলে লগইন স্ক্রিনে "পাসওয়ার্ড ভুলে গেছেন?" ব্যবহার করুন।',
        'Go to Settings > Security > Change Password. If you forgot your password, use "Forgot password?" on the sign-in screen.'
      ),
    },
    {
      id: 'privacy',
      question: t('ব্লক ও প্রোফাইল প্রাইভেসি কীভাবে কাজ করে?', 'How do blocking and profile privacy work?'),
      answer: t(
        'প্রোফাইল প্রাইভেসি "শুধু বন্ধু" করলে কেবল অনুমোদিত বন্ধুরাই আপনার প্রোফাইল পোস্ট ও অ্যালবাম দেখবেন। চ্যাট থেকে কাউকে ব্লক করলে তিনি আর মেসেজ পাঠাতে পারবেন না।',
        'Set Profile Privacy to Friends Only so only accepted friends view your profile feed. Blocked users cannot message you, and you can unblock anyone anytime from Settings > Privacy.'
      ),
    },
    {
      id: 'notifications',
      question: t('নতুন মেসেজের নোটিফিকেশন পাচ্ছি না কেন?', 'Why am I not receiving push notifications?'),
      answer: t(
        'সেটিংস > নোটিফিকেশন থেকে পুশ নোটিফিকেশন চালু করুন এবং ব্রাউজার বা ফোনের সেটিংসে অনুমতি (Allow) দেওয়া আছে কিনা পরীক্ষা করুন।',
        'Enable Push Notifications in Settings > Notifications and make sure device or browser notification permission is allowed.'
      ),
    },
  ];

  // --- Sub-section Header ---
  const renderSubHeader = (title: string, subtitle: string) => (
    <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl p-3.5 sm:p-4 flex items-center gap-3">
      <button
        type="button"
        onClick={() => openSection('menu')}
        aria-label={t('সেটিংস মেনুতে ফিরে যান', 'Back to settings menu')}
        className="min-w-[44px] min-h-[44px] rounded-xl bg-[#EAF2FF] dark:bg-[#16243F] hover:bg-[#DBE9FE] dark:hover:bg-[#1E3156] text-[#101D35] dark:text-[#8AB9FF] flex items-center justify-center transition-colors shrink-0"
      >
        <ArrowLeft className="w-5 h-5" />
      </button>
      <div className="min-w-0 flex-1">
        <h1 className="text-base sm:text-lg font-extrabold text-[#101D35] dark:text-slate-100 truncate">
          {title}
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{subtitle}</p>
      </div>
    </div>
  );

  // --- Sub-views ---
  if (section === 'account') {
    return (
      <div className="space-y-2.5 sm:space-y-4">
        {renderSubHeader(
          t('অ্যাকাউন্ট সেটিংস', 'Account Settings'),
          t('আপনার নাম, ইমেইল এবং অ্যাকাউন্ট তথ্য পরিচালনা করুন', 'Manage your name, email & verification')
        )}

        <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl p-4 sm:p-5 space-y-5">
          <div className="flex items-center justify-between gap-3 pb-4 border-b border-[#E3ECFA] dark:border-[#1E3156]">
            <div className="flex items-center gap-3 min-w-0">
              <Avatar src={currentUser.photoURL} name={currentUser.displayName} size="lg" />
              <div className="min-w-0">
                <p className="text-sm font-bold text-[#101D35] dark:text-slate-100 truncate">
                  {currentUser.displayName}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {firebaseUser?.email || t('ইমেইল যুক্ত নেই', 'No email linked')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenProfile}
              className="px-3.5 min-h-[44px] rounded-xl bg-[#EAF2FF] dark:bg-[#16243F] hover:bg-[#DBE9FE] dark:hover:bg-[#1E3156] text-[#101D35] dark:text-[#8AB9FF] text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
            >
              {t('প্রোফাইল দেখুন', 'View Profile')}
            </button>
          </div>

          <form onSubmit={handleSaveDisplayName} className="space-y-3">
            <div>
              <label
                htmlFor="settings-display-name"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                {t('প্রদর্শিত নাম (Display Name)', 'Display Name')}
              </label>
              <input
                id="settings-display-name"
                type="text"
                value={displayNameDraft}
                onChange={(e) => {
                  setDisplayNameDraft(e.target.value);
                  setAccountError('');
                  setAccountSuccess('');
                }}
                maxLength={60}
                className="w-full min-h-[46px] px-3.5 bg-[#F7FAFF] dark:bg-[#081020] border border-[#D5E3F9] dark:border-[#1E3156] rounded-xl text-sm text-[#101D35] dark:text-slate-100 focus:outline-none focus:bg-white dark:focus:bg-[#081020] focus:border-[#397BDB] focus:ring-2 focus:ring-[#397BDB]/20"
              />
            </div>

            {accountSuccess && (
              <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300 text-xs font-semibold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{accountSuccess}</span>
              </div>
            )}

            {accountError && (
              <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-xs font-medium flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                <span>{accountError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={accountSaving}
              className="px-5 min-h-[44px] rounded-xl bg-gradient-to-r from-[#101D35] to-[#397BDB] hover:from-[#16243F] hover:to-[#4B8CE6] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold transition-all shadow-xs"
            >
              {accountSaving ? t('সংরক্ষণ হচ্ছে...', 'Saving...') : t('নাম সংরক্ষণ করুন', 'Save Name')}
            </button>
          </form>

          <div className="pt-4 border-t border-[#E3ECFA] dark:border-[#1E3156] space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#101D35] dark:text-slate-100">
                  {t('ইমেইল ও ভেরিফিকেশন', 'Email & Verification')}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                  {firebaseUser?.email || t('ইমেইল পাওয়া যায়নি', 'No email')}
                  <span aria-hidden="true"> · </span>
                  <span
                    className={
                      firebaseUser?.emailVerified
                        ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                        : 'text-amber-700 dark:text-amber-400 font-semibold'
                    }
                  >
                    {firebaseUser?.emailVerified
                      ? t('ভেরিফাইড', 'Verified')
                      : t('ভেরিফাই করা হয়নি', 'Not Verified')}
                  </span>
                </p>
              </div>
              {verifyTick >= 0 && firebaseUser?.email && !firebaseUser.emailVerified && !verifySent && (
                <button
                  type="button"
                  onClick={handleSendVerification}
                  className="px-3.5 min-h-[44px] rounded-xl bg-[#397BDB] hover:bg-[#2E69C2] text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
                >
                  {t('ভেরিফাই করুন', 'Verify Now')}
                </button>
              )}
              {verifyTick >= 0 && firebaseUser?.email && !firebaseUser.emailVerified && verifySent && (
                <button
                  type="button"
                  onClick={handleRefreshVerification}
                  className="px-3.5 min-h-[44px] rounded-xl bg-white dark:bg-[#16243F] border border-[#C8DBFA] dark:border-[#2A426E] text-[#101D35] dark:text-[#8AB9FF] text-xs font-semibold whitespace-nowrap shrink-0"
                >
                  {t('রিফ্রেশ করুন', 'Check Status')}
                </button>
              )}
            </div>

            {verifySent && (
              <div className="p-2.5 rounded-xl bg-[#EAF2FF] dark:bg-[#16243F] border border-[#C8DBFA] dark:border-[#243758] text-[#101D35] dark:text-[#D5E3F9] text-xs font-medium flex items-center gap-2">
                <MailCheck className="w-4 h-4 text-[#397BDB] dark:text-[#8AB9FF] shrink-0" />
                <span>
                  {t('আপনার ইমেইলে ভেরিফিকেশন লিংক পাঠানো হয়েছে।', 'Verification link sent to your email.')}
                </span>
              </div>
            )}
            {verifyError && <p className="text-xs text-red-600 dark:text-red-400 font-medium">{verifyError}</p>}

            <div className="pt-2">
              <p className="text-xs font-bold text-[#101D35] dark:text-slate-100">
                {t('সাইন-ইন মাধ্যম', 'Sign-in Method')}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {hasPasswordProvider && hasGoogleProvider
                  ? t('ইমেইল ও পাসওয়ার্ড এবং Google অ্যাকাউন্ট', 'Email & Password and Google')
                  : hasGoogleProvider
                  ? t('Google অ্যাকাউন্ট', 'Google Account')
                  : t('ইমেইল ও পাসওয়ার্ড', 'Email & Password')}
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (section === 'appearance') {
    return (
      <div className="space-y-2.5 sm:space-y-4">
        {renderSubHeader(
          t('থিম ও ভাষা', 'Appearance & Language'),
          t('লাইট, ডার্ক, অটোমেটিক থিম এবং বাংলা বা ইংরেজি নির্বাচন করুন', 'Choose Light, Dark, Automatic theme & BN/EN language')
        )}

        {/* Theme Selection */}
        <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl p-4 sm:p-5 space-y-3.5">
          <div className="flex items-center gap-2.5">
            <Palette className="w-4 h-4 text-[#397BDB] dark:text-[#8AB9FF]" />
            <h2 className="text-sm font-bold text-[#101D35] dark:text-slate-100">
              {t('অ্যাপ থিম', 'App Theme')}
            </h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={() => handleSelectTheme('light')}
              className={`min-w-0 min-h-[58px] p-3.5 rounded-2xl border text-left flex items-center gap-3 transition-all ${
                themeMode === 'light'
                  ? 'bg-[#EAF2FF] dark:bg-[#1E3156] border-[#397BDB] text-[#101D35] dark:text-white shadow-xs'
                  : 'bg-[#F7FAFF] dark:bg-[#081020] border-[#D5E3F9] dark:border-[#1E3156] text-slate-700 dark:text-slate-200 hover:bg-[#EAF2FF]/60 dark:hover:bg-[#16243F]'
              }`}
            >
              <span
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                  themeMode === 'light'
                    ? 'bg-[#397BDB] text-white'
                    : 'bg-white dark:bg-[#16243F] text-[#397BDB] dark:text-[#8AB9FF]'
                }`}
              >
                <Sun className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold truncate">{t('লাইট মোড', 'Light')}</p>
                <p className="text-[11px] opacity-80 truncate">{t('সফট আইস ও সাদা', 'Soft Ice & White')}</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleSelectTheme('dark')}
              className={`min-w-0 min-h-[58px] p-3.5 rounded-2xl border text-left flex items-center gap-3 transition-all ${
                themeMode === 'dark'
                  ? 'bg-[#EAF2FF] dark:bg-[#1E3156] border-[#397BDB] text-[#101D35] dark:text-white shadow-xs'
                  : 'bg-[#F7FAFF] dark:bg-[#081020] border-[#D5E3F9] dark:border-[#1E3156] text-slate-700 dark:text-slate-200 hover:bg-[#EAF2FF]/60 dark:hover:bg-[#16243F]'
              }`}
            >
              <span
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                  themeMode === 'dark'
                    ? 'bg-[#397BDB] text-white'
                    : 'bg-white dark:bg-[#16243F] text-[#397BDB] dark:text-[#8AB9FF]'
                }`}
              >
                <Moon className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold truncate">{t('ডার্ক মোড', 'Dark')}</p>
                <p className="text-[11px] opacity-80 truncate">{t('মিডনাইট নেভি ডার্ক', 'Midnight Navy')}</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleSelectTheme('auto')}
              className={`min-w-0 min-h-[58px] p-3.5 rounded-2xl border text-left flex items-center gap-3 transition-all ${
                themeMode === 'auto'
                  ? 'bg-[#EAF2FF] dark:bg-[#1E3156] border-[#397BDB] text-[#101D35] dark:text-white shadow-xs'
                  : 'bg-[#F7FAFF] dark:bg-[#081020] border-[#D5E3F9] dark:border-[#1E3156] text-slate-700 dark:text-slate-200 hover:bg-[#EAF2FF]/60 dark:hover:bg-[#16243F]'
              }`}
            >
              <span
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                  themeMode === 'auto'
                    ? 'bg-[#397BDB] text-white'
                    : 'bg-white dark:bg-[#16243F] text-[#397BDB] dark:text-[#8AB9FF]'
                }`}
              >
                <Monitor className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold truncate">{t('অটোমেটিক', 'Automatic')}</p>
                <p className="text-[11px] opacity-80 truncate">{t('ডিভাইস সেটিং অনুযায়ী', 'Match System')}</p>
              </div>
            </button>
          </div>
        </div>

        {/* Language Selection */}
        <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl p-4 sm:p-5 space-y-3.5">
          <div className="flex items-center gap-2.5">
            <Languages className="w-4 h-4 text-[#397BDB] dark:text-[#8AB9FF]" />
            <h2 className="text-sm font-bold text-[#101D35] dark:text-slate-100">
              {t('অ্যাপের ভাষা', 'App Language')}
            </h2>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => handleSelectLanguage('bn')}
              className={`min-w-0 min-h-[58px] p-3.5 rounded-2xl border text-left transition-all ${
                lang === 'bn'
                  ? 'bg-[#EAF2FF] dark:bg-[#1E3156] border-[#397BDB] text-[#101D35] dark:text-white shadow-xs'
                  : 'bg-[#F7FAFF] dark:bg-[#081020] border-[#D5E3F9] dark:border-[#1E3156] text-slate-700 dark:text-slate-200 hover:bg-[#EAF2FF]/60 dark:hover:bg-[#16243F]'
              }`}
            >
              <p className="text-sm font-bold truncate">বাংলা</p>
              <p className="text-[11px] opacity-80 mt-0.5 truncate">Bengali Interface</p>
            </button>

            <button
              type="button"
              onClick={() => handleSelectLanguage('en')}
              className={`min-w-0 min-h-[58px] p-3.5 rounded-2xl border text-left transition-all ${
                lang === 'en'
                  ? 'bg-[#EAF2FF] dark:bg-[#1E3156] border-[#397BDB] text-[#101D35] dark:text-white shadow-xs'
                  : 'bg-[#F7FAFF] dark:bg-[#081020] border-[#D5E3F9] dark:border-[#1E3156] text-slate-700 dark:text-slate-200 hover:bg-[#EAF2FF]/60 dark:hover:bg-[#16243F]'
              }`}
            >
              <p className="text-sm font-bold truncate">English</p>
              <p className="text-[11px] opacity-80 mt-0.5 truncate">English Interface</p>
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (section === 'privacy') {
    return (
      <div className="space-y-2.5 sm:space-y-4">
        {renderSubHeader(
          t('প্রাইভেসি', 'Privacy'),
          t('প্রোফাইল প্রাইভেসি, অ্যাক্টিভ স্ট্যাটাস ও ব্লক তালিকা', 'Profile privacy, active status & block list')
        )}

        {/* Profile Privacy */}
        <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl p-4 sm:p-5 space-y-3">
          <div>
            <p className="text-sm font-bold text-[#101D35] dark:text-slate-100">
              {t('প্রোফাইল দৃশ্যমানতা (Profile Privacy)', 'Profile Privacy')}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
              {t(
                'আপনার প্রোফাইল পেজের পোস্ট ও ছবি কারা দেখতে পারবেন তা নিয়ন্ত্রণ করুন।',
                'Control who can view posts and media inside your profile page.'
              )}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={privacyBusy}
              onClick={() => void handleChangeProfilePrivacy('public')}
              className={`min-w-0 min-h-[54px] p-3 rounded-2xl border text-left flex items-center gap-2.5 transition-all ${
                privacyModeDraft === 'public'
                  ? 'bg-[#EAF2FF] dark:bg-[#1E3156] border-[#397BDB] text-[#101D35] dark:text-white shadow-xs'
                  : 'bg-[#F7FAFF] dark:bg-[#081020] border-[#D5E3F9] dark:border-[#1E3156] text-slate-700 dark:text-slate-200'
              }`}
            >
              <Globe className="w-4 h-4 shrink-0 text-[#397BDB] dark:text-[#8AB9FF]" />
              <div className="min-w-0">
                <p className="text-xs font-bold truncate">{t('সবার জন্য (Public)', 'Public')}</p>
                <p className="text-[11px] opacity-80 truncate">{t('সব সদস্য দেখবে', 'Visible to all')}</p>
              </div>
            </button>
            <button
              type="button"
              disabled={privacyBusy}
              onClick={() => void handleChangeProfilePrivacy('friends')}
              className={`min-w-0 min-h-[54px] p-3 rounded-2xl border text-left flex items-center gap-2.5 transition-all ${
                privacyModeDraft === 'friends'
                  ? 'bg-[#EAF2FF] dark:bg-[#1E3156] border-[#397BDB] text-[#101D35] dark:text-white shadow-xs'
                  : 'bg-[#F7FAFF] dark:bg-[#081020] border-[#D5E3F9] dark:border-[#1E3156] text-slate-700 dark:text-slate-200'
              }`}
            >
              <Lock className="w-4 h-4 shrink-0 text-[#397BDB] dark:text-[#8AB9FF]" />
              <div className="min-w-0">
                <p className="text-xs font-bold truncate">{t('শুধু বন্ধু (Friends)', 'Friends Only')}</p>
                <p className="text-[11px] opacity-80 truncate">{t('কেবল বন্ধুদের জন্য', 'Friends only')}</p>
              </div>
            </button>
          </div>
        </div>

        {/* Active Status Toggle */}
        <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-bold text-[#101D35] dark:text-slate-100">
                {t('অ্যাক্টিভ স্ট্যাটাস দেখান', 'Show Active Status')}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                {t(
                  'বন্ধ করলে বন্ধুরা মেসেঞ্জারে আপনাকে এখন সক্রিয় (অনলাইন) হিসেবে দেখবে না।',
                  'Turn off so friends do not see you as online in Messenger.'
                )}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={!presenceHidden}
              disabled={privacyBusy}
              onClick={handleTogglePresenceVisibility}
              className={`px-3.5 min-h-[44px] rounded-xl text-xs font-semibold transition-colors shrink-0 whitespace-nowrap ${
                !presenceHidden
                  ? 'bg-gradient-to-r from-[#101D35] to-[#397BDB] text-white shadow-xs'
                  : 'bg-[#F0F5FF] dark:bg-[#16243F] hover:bg-[#EAF2FF] dark:hover:bg-[#1E3156] text-slate-700 dark:text-slate-200'
              } disabled:opacity-50`}
            >
              {privacyBusy
                ? t('অপেক্ষা...', 'Please wait...')
                : !presenceHidden
                ? t('চালু আছে', 'On')
                : t('বন্ধ আছে', 'Off')}
            </button>
          </div>
          {privacyMsg && (
            <p className="text-xs font-medium text-[#101D35] dark:text-[#D5E3F9] bg-[#EAF2FF] dark:bg-[#16243F] border border-[#C8DBFA] dark:border-[#243758] rounded-xl px-3 py-2">
              {privacyMsg}
            </p>
          )}
        </div>

        {/* Blocked Users List */}
        <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[#101D35] dark:text-slate-100">
                {t('ব্লক করা ব্যবহারকারী', 'Blocked Users')}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {t(
                  `মোট ${num(blockedConversations.length)} জন ব্লক তালিকায় আছেন`,
                  `${num(blockedConversations.length)} blocked`
                )}
              </p>
            </div>
          </div>

          {blockedConversations.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-3 border-t border-[#E3ECFA] dark:border-[#1E3156]">
              {t('আপনি এখনও কাউকে ব্লক করেননি।', 'You have not blocked anyone yet.')}
            </p>
          ) : (
            <div className="divide-y divide-[#E3ECFA] dark:divide-[#1E3156] border-t border-[#E3ECFA] dark:border-[#1E3156]">
              {blockedConversations.map((conv) => {
                const otherUid = conv.participants.find((id) => id !== currentUser.uid) || '';
                const otherUser = allUsersMap.get(otherUid);
                return (
                  <div
                    key={conv.conversationId}
                    className="py-3 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar
                        src={otherUser?.photoURL || ''}
                        name={otherUser?.displayName || t('সদস্য', 'Member')}
                        size="md"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#101D35] dark:text-slate-100 truncate">
                          {otherUser?.displayName || t('সদস্য', 'Member')}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {t('মেসেজ পাঠানো বন্ধ রয়েছে', 'Messaging blocked')}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={unblockBusyId === conv.conversationId}
                      onClick={() => void handleUnblockFromSettings(conv)}
                      className="px-3.5 min-h-[44px] rounded-xl bg-[#EAF2FF] dark:bg-[#16243F] hover:bg-[#DBE9FE] text-[#101D35] dark:text-[#8AB9FF] text-xs font-semibold shrink-0 disabled:opacity-50"
                    >
                      {unblockBusyId === conv.conversationId
                        ? t('অপেক্ষা...', 'Wait...')
                        : t('আনব্লক করুন', 'Unblock')}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Privacy Guarantees & Friends Link */}
        <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl p-4 sm:p-5 space-y-3">
          <h2 className="text-sm font-bold text-[#101D35] dark:text-slate-100">
            {t('গোপনীয়তা সুরক্ষা', 'Privacy Protections')}
          </h2>
          <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            <li>
              •{' '}
              {t(
                'আপনার ইমেইল ঠিকানা অন্য কোনো ব্যবহারকারী দেখতে পারবেন না।',
                'Your email address is never exposed to other users.'
              )}
            </li>
            <li>
              •{' '}
              {t(
                'ব্যক্তিগত চ্যাট শুধুমাত্র অনুমোদিত বন্ধু এবং গ্রুপ সদস্যদের মধ্যে সীমাবদ্ধ।',
                'Direct and group chats are restricted solely to conversation participants.'
              )}
            </li>
            <li>
              •{' '}
              {t(
                'আপনার নিজের আপলোড করা ছবি, ভিডিও ও পোস্ট আপনি যেকোনো সময় মুছতে পারবেন।',
                'You can edit or delete your own posts, photos, and videos anytime.'
              )}
            </li>
          </ul>
          <button
            type="button"
            onClick={onOpenFriends}
            className="inline-flex items-center gap-2 px-4 min-h-[44px] rounded-xl bg-[#EAF2FF] dark:bg-[#16243F] hover:bg-[#DBE9FE] dark:hover:bg-[#1E3156] text-[#101D35] dark:text-[#8AB9FF] text-xs font-semibold transition-colors"
          >
            <UserCheck className="w-4 h-4" />
            {t('বন্ধু তালিকা পরিচালনা করুন', 'Manage Friends List')}
          </button>
        </div>
      </div>
    );
  }

  if (section === 'security') {
    return (
      <div className="space-y-2.5 sm:space-y-4">
        {renderSubHeader(
          t('নিরাপত্তা', 'Security'),
          t('পাসওয়ার্ড পরিবর্তন ও অ্যাকাউন্ট নিরাপত্তা', 'Change password & account protection')
        )}

        {/* Change Password Card */}
        <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl p-4 sm:p-5 space-y-4">
          <div className="flex items-start gap-3 pb-3 border-b border-[#E3ECFA] dark:border-[#1E3156]">
            <div className="w-10 h-10 rounded-xl bg-[#EAF2FF] dark:bg-[#16243F] text-[#397BDB] dark:text-[#8AB9FF] flex items-center justify-center shrink-0">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#101D35] dark:text-slate-100">
                {t('পাসওয়ার্ড পরিবর্তন', 'Change Password')}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                {t(
                  'আপনার অ্যাকাউন্ট নিরাপদ রাখতে বর্তমান পাসওয়ার্ড যাচাই করে নতুন পাসওয়ার্ড সেট করুন।',
                  'Verify your current password and choose a strong new password.'
                )}
              </p>
            </div>
          </div>

          {!hasPasswordProvider ? (
            <div className="p-4 rounded-2xl bg-[#EAF2FF] dark:bg-[#16243F] border border-[#C8DBFA] dark:border-[#243758] text-xs text-slate-700 dark:text-slate-200 space-y-2 leading-relaxed">
              <p className="font-bold text-[#101D35] dark:text-white">
                {t('আপনি Google অ্যাকাউন্টের মাধ্যমে লগইন করেছেন', 'Signed in with Google Account')}
              </p>
              <p>
                {t(
                  'এই অ্যাকাউন্টে ইমেইল-পাসওয়ার্ড লগইন যুক্ত নেই। আপনার Google অ্যাকাউন্ট থেকেই পাসওয়ার্ড ও নিরাপত্তা পরিচালিত হয়।',
                  'This account uses Google Sign-In. Manage password and security directly via your Google account.'
                )}
              </p>
            </div>
          ) : (
            <form onSubmit={handleChangePassword} className="space-y-4">
              <div>
                <label
                  htmlFor="cp-current"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  {t('বর্তমান পাসওয়ার্ড', 'Current Password')}
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="cp-current"
                    type={showCurrentPw ? 'text' : 'password'}
                    value={currentPassword}
                    onChange={(e) => {
                      setCurrentPassword(e.target.value);
                      if (pwError) setPwError('');
                    }}
                    placeholder={t('বর্তমান পাসওয়ার্ড লিখুন', 'Enter current password')}
                    autoComplete="current-password"
                    className="w-full min-h-[46px] pl-10 pr-11 bg-[#F7FAFF] dark:bg-[#081020] border border-[#D5E3F9] dark:border-[#1E3156] rounded-xl text-sm text-[#101D35] dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-[#081020] focus:border-[#397BDB] focus:ring-2 focus:ring-[#397BDB]/20"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrentPw((prev) => !prev)}
                    aria-label={showCurrentPw ? t('পাসওয়ার্ড লুকান', 'Hide password') : t('পাসওয়ার্ড দেখুন', 'Show password')}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-400 hover:text-[#101D35] dark:hover:text-slate-200"
                  >
                    {showCurrentPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="cp-new"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  {t('নতুন পাসওয়ার্ড', 'New Password')}
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="cp-new"
                    type={showNewPw ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => {
                      setNewPassword(e.target.value);
                      if (pwError) setPwError('');
                    }}
                    placeholder={t('কমপক্ষে ৬ অক্ষরের নতুন পাসওয়ার্ড', 'At least 6 characters')}
                    autoComplete="new-password"
                    className="w-full min-h-[46px] pl-10 pr-11 bg-[#F7FAFF] dark:bg-[#081020] border border-[#D5E3F9] dark:border-[#1E3156] rounded-xl text-sm text-[#101D35] dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-[#081020] focus:border-[#397BDB] focus:ring-2 focus:ring-[#397BDB]/20"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPw((prev) => !prev)}
                    aria-label={showNewPw ? t('পাসওয়ার্ড লুকান', 'Hide password') : t('পাসওয়ার্ড দেখুন', 'Show password')}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-400 hover:text-[#101D35] dark:hover:text-slate-200"
                  >
                    {showNewPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {strength.label && (
                  <p className={`text-[11px] font-semibold mt-1.5 ${strength.colorClass}`}>
                    {strength.label}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="cp-confirm"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  {t('নতুন পাসওয়ার্ড নিশ্চিত করুন', 'Confirm New Password')}
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="cp-confirm"
                    type={showConfirmPw ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      if (pwError) setPwError('');
                    }}
                    placeholder={t('নতুন পাসওয়ার্ডটি আবার লিখুন', 'Re-enter new password')}
                    autoComplete="new-password"
                    className="w-full min-h-[46px] pl-10 pr-11 bg-[#F7FAFF] dark:bg-[#081020] border border-[#D5E3F9] dark:border-[#1E3156] rounded-xl text-sm text-[#101D35] dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-[#081020] focus:border-[#397BDB] focus:ring-2 focus:ring-[#397BDB]/20"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPw((prev) => !prev)}
                    aria-label={showConfirmPw ? t('পাসওয়ার্ড লুকান', 'Hide password') : t('পাসওয়ার্ড দেখুন', 'Show password')}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-400 hover:text-[#101D35] dark:hover:text-slate-200"
                  >
                    {showConfirmPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {pwSuccess && (
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300 text-xs font-semibold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{pwSuccess}</span>
                </div>
              )}

              {pwError && (
                <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-xs font-medium flex items-start gap-2 leading-relaxed">
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{pwError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={pwSaving}
                className="w-full min-h-[46px] rounded-xl bg-gradient-to-r from-[#101D35] to-[#397BDB] hover:from-[#16243F] hover:to-[#4B8CE6] disabled:opacity-60 text-white text-sm font-semibold transition-all shadow-xs"
              >
                {pwSaving
                  ? t('যাচাই ও পরিবর্তন হচ্ছে...', 'Updating password...')
                  : t('পাসওয়ার্ড পরিবর্তন করুন', 'Update Password')}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  if (section === 'notifications') {
    return (
      <div className="space-y-2.5 sm:space-y-4">
        {renderSubHeader(
          t('নোটিফিকেশন', 'Notifications'),
          t('পুশ অ্যালার্ট ও মিউট করা চ্যাট পরিচালনা করুন', 'Manage push alerts & muted chats')
        )}

        {/* Push Notifications */}
        <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  pushEnabled
                    ? 'bg-[#EAF2FF] dark:bg-[#16243F] text-[#397BDB] dark:text-[#8AB9FF]'
                    : 'bg-[#F0F5FF] dark:bg-[#16243F] text-slate-500 dark:text-slate-400'
                }`}
              >
                {pushEnabled ? (
                  <BellRing className="w-5 h-5" />
                ) : (
                  <BellOff className="w-5 h-5" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-[#101D35] dark:text-slate-100">
                  {t('মেসেজ পুশ নোটিফিকেশন', 'Push Notifications')}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {pushEnabled
                    ? t('এই ডিভাইসে নতুন মেসেজের অ্যালার্ট চালু আছে', 'Alerts enabled on this device')
                    : t('অ্যাপ বন্ধ থাকলেও মেসেজ অ্যালার্ট পেতে চালু করুন', 'Enable alerts even when app is closed')}
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={pushEnabled}
              disabled={!pushSupported || pushBusy}
              onClick={handleTogglePush}
              className={`px-3.5 min-h-[44px] rounded-xl text-xs font-semibold transition-colors shrink-0 whitespace-nowrap ${
                pushEnabled
                  ? 'bg-gradient-to-r from-[#101D35] to-[#397BDB] text-white'
                  : 'bg-[#EAF2FF] dark:bg-[#16243F] hover:bg-[#DBE9FE] text-[#101D35] dark:text-[#8AB9FF]'
              } disabled:opacity-50`}
            >
              {pushBusy
                ? t('অপেক্ষা...', 'Wait...')
                : pushEnabled
                ? t('চালু আছে', 'On')
                : t('চালু করুন', 'Enable')}
            </button>
          </div>

          {pushNote && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{pushNote}</p>
              {permissionDenied && canOpenNativeNotificationSettings() && (
                <button
                  type="button"
                  onClick={() => openNativeNotificationSettings()}
                  className="text-xs font-semibold text-[#397BDB] dark:text-[#8AB9FF] hover:underline"
                >
                  {t('ফোন সেটিংস খুলুন', 'Open Phone Settings')}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Muted Conversations */}
        <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl p-4 sm:p-5 space-y-3">
          <div>
            <h2 className="text-sm font-bold text-[#101D35] dark:text-slate-100">
              {t('মিউট করা কথোপকথন', 'Muted Conversations')}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {t(
                `মোট ${num(mutedConversations.length)}টি চ্যাট মিউট করা আছে`,
                `${num(mutedConversations.length)} muted chats`
              )}
            </p>
          </div>

          {mutedConversations.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-3 border-t border-[#E3ECFA] dark:border-[#1E3156]">
              {t('কোনো চ্যাট মিউট করা নেই।', 'No muted chats.')}
            </p>
          ) : (
            <div className="divide-y divide-[#E3ECFA] dark:divide-[#1E3156] border-t border-[#E3ECFA] dark:border-[#1E3156]">
              {mutedConversations.map((conv) => {
                const isGroup = conv.type === 'group';
                const otherUid = !isGroup
                  ? conv.participants.find((id) => id !== currentUser.uid) || ''
                  : '';
                const otherUser = otherUid ? allUsersMap.get(otherUid) : undefined;
                const title = isGroup
                  ? conv.groupName || t('গ্রুপ চ্যাট', 'Group Chat')
                  : otherUser?.displayName || t('সদস্য', 'Member');

                return (
                  <div
                    key={conv.conversationId}
                    className="py-3 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar src={otherUser?.photoURL || ''} name={title} size="md" />
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#101D35] dark:text-slate-100 truncate">
                          {title}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {isGroup ? t('গ্রুপ চ্যাট', 'Group Chat') : t('ব্যক্তিগত চ্যাট', 'Direct Chat')}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={unmuteBusyId === conv.conversationId}
                      onClick={() => void handleUnmuteConversation(conv.conversationId)}
                      className="inline-flex items-center gap-1.5 px-3.5 min-h-[44px] rounded-xl bg-[#EAF2FF] dark:bg-[#16243F] hover:bg-[#DBE9FE] text-[#101D35] dark:text-[#8AB9FF] text-xs font-semibold shrink-0 disabled:opacity-50"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      {unmuteBusyId === conv.conversationId
                        ? t('অপেক্ষা...', 'Wait...')
                        : t('আনমিউট', 'Unmute')}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  if (section === 'help') {
    return (
      <div className="space-y-2.5 sm:space-y-4">
        {renderSubHeader(
          t('সহায়তা ও সাপোর্ট', 'Help & Support'),
          t('সাধারণ প্রশ্ন ও সমস্যা সমাধানের নির্দেশিকা', 'FAQ & troubleshooting guide')
        )}

        <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl divide-y divide-[#E3ECFA] dark:divide-[#1E3156] overflow-hidden">
          {faqItems.map((item) => {
            const isOpen = openFaqId === item.id;
            return (
              <div key={item.id}>
                <button
                  type="button"
                  onClick={() => setOpenFaqId(isOpen ? null : item.id)}
                  className="w-full p-4 min-h-[54px] flex items-center justify-between gap-3 text-left hover:bg-[#EAF2FF]/50 dark:hover:bg-[#16243F] transition-colors"
                >
                  <span className="text-sm font-bold text-[#101D35] dark:text-slate-100">
                    {item.question}
                  </span>
                  {isOpen ? (
                    <ChevronUp className="w-4 h-4 text-[#397BDB] shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                  )}
                </button>
                {isOpen && (
                  <div className="px-4 pb-4 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {item.answer}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  if (section === 'about') {
    return (
      <div className="space-y-2.5 sm:space-y-4">
        {renderSubHeader(
          t('BROTHERS সম্পর্কে', 'About BROTHERS'),
          t('অ্যাপের সংস্করণ, নিরাপত্তা ও নীতিমালা', 'App version, security & policies')
        )}

        <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-[#E3ECFA] dark:border-[#1E3156] pb-3.5">
            <div>
              <h2 className="font-display text-xl font-extrabold tracking-tight text-[#101D35] dark:text-white">
                BROTHERS
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {t('সংস্করণ ২.০ · প্রফেশনাল সোশ্যাল প্ল্যাটফর্ম', 'Version 2.0 · Social, Reels & Messenger')}
              </p>
            </div>
            <span className="px-3 py-1 rounded-xl bg-[#EAF2FF] dark:bg-[#16243F] text-[#397BDB] dark:text-[#8AB9FF] text-xs font-bold">
              v2.0
            </span>
          </div>

          <div className="space-y-2.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            <p>
              •{' '}
              {t(
                'নিরাপত্তা ও গোপনীয়তা: Firebase Authentication এবং Cloud Firestore সিকিউরিটি রুলস দিয়ে প্রতিটি অ্যাকাউন্ট সুরক্ষিত।',
                'Security & Privacy: Protected by Firebase Authentication and scoped Cloud Firestore security rules.'
              )}
            </p>
            <p>
              •{' '}
              {t(
                'মিডিয়া হোস্টিং: বড় ভিডিও এবং ভয়েস ফাইল Cloudinary স্বাক্ষরিত (Signed) আপলোডের মাধ্যমে দ্রুত ও নিরাপদভাবে সংরক্ষিত হয়।',
                'Media Policy: Videos and voice messages use server-signed Cloudinary uploads while storing only lightweight URLs.'
              )}
            </p>
            <p>
              •{' '}
              {t(
                'কমিউনিটি সুরক্ষা: কোনো অনুপযুক্ত পোস্ট, রিলস বা আচরণ দেখলে সাথে সাথে Report করুন। অ্যাডমিন দল দ্রুত ব্যবস্থা নেয়।',
                'Community Safety: Report inappropriate posts, reels, or behavior directly inside the app for admin review.'
              )}
            </p>
          </div>
        </div>
      </div>
    );
  }

  // --- Main Settings Menu ---
  const themeStatusBn =
    themeMode === 'auto'
      ? 'অটোমেটিক (সিস্টেম)'
      : themeMode === 'dark'
      ? 'ডার্ক মোড'
      : 'লাইট মোড';
  const themeStatusEn =
    themeMode === 'auto'
      ? 'Automatic (System)'
      : themeMode === 'dark'
      ? 'Dark Mode'
      : 'Light Mode';

  const menuItems: {
    id: Exclude<SettingsSection, 'menu'>;
    title: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    {
      id: 'account',
      title: t('অ্যাকাউন্ট সেটিংস', 'Account Settings'),
      subtitle: t('নাম, ইমেইল ও ভেরিফিকেশন তথ্য', 'Display name, email & verification'),
      icon: UserIcon,
    },
    {
      id: 'appearance',
      title: t('থিম ও ভাষা (লাইট/ডার্ক/অটো · BN/EN)', 'Appearance & Language'),
      subtitle: t(
        `${themeStatusBn} · ${lang === 'en' ? 'English' : 'বাংলা'}`,
        `${themeStatusEn} · ${lang === 'en' ? 'English' : 'বাংলা'}`
      ),
      icon: Palette,
    },
    {
      id: 'privacy',
      title: t('প্রাইভেসি', 'Privacy'),
      subtitle: t('প্রোফাইল প্রাইভেসি, অ্যাক্টিভ স্ট্যাটাস ও ব্লক তালিকা', 'Profile visibility, active status & blocks'),
      icon: Lock,
    },
    {
      id: 'security',
      title: t('নিরাপত্তা', 'Security'),
      subtitle: t('পাসওয়ার্ড পরিবর্তন ও লগইন সুরক্ষা', 'Change password & login safety'),
      icon: Shield,
    },
    {
      id: 'notifications',
      title: t('নোটিফিকেশন', 'Notifications'),
      subtitle: t('পুশ অ্যালার্ট ও মিউট করা চ্যাট', 'Push alerts & muted chats'),
      icon: Bell,
    },
    {
      id: 'help',
      title: t('সহায়তা ও সাপোর্ট', 'Help & Support'),
      subtitle: t('সাধারণ প্রশ্ন ও সমস্যা সমাধান', 'FAQ & troubleshooting'),
      icon: HelpCircle,
    },
    {
      id: 'about',
      title: t('BROTHERS সম্পর্কে', 'About BROTHERS'),
      subtitle: t('সংস্করণ, নীতিমালা ও কমিউনিটি নির্দেশিকা', 'Version, policy & safety rules'),
      icon: Info,
    },
  ];

  return (
    <div className="space-y-2.5 sm:space-y-4">
      {/* Header Card */}
      <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl p-3.5 sm:p-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label={t('ফিরে যান', 'Go back')}
            className="min-w-[44px] min-h-[44px] rounded-xl bg-[#EAF2FF] dark:bg-[#16243F] hover:bg-[#DBE9FE] dark:hover:bg-[#1E3156] text-[#101D35] dark:text-[#8AB9FF] flex items-center justify-center transition-colors shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="text-lg font-extrabold text-[#101D35] dark:text-slate-100">
              {t('সেটিংস ও প্রাইভেসি', 'Settings & Privacy')}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {currentUser.displayName}
              {firebaseUser?.email ? ` · ${firebaseUser.email}` : ''}
            </p>
          </div>
        </div>
        <Avatar src={currentUser.photoURL} name={currentUser.displayName} size="md" />
      </div>

      {/* Admin Moderation Shortcut (Only visible to verified Admins) */}
      {isAdmin && onOpenAdmin && (
        <button
          type="button"
          onClick={onOpenAdmin}
          className="w-full px-4 py-3.5 rounded-none sm:rounded-3xl bg-gradient-to-r from-[#101D35] to-[#397BDB] hover:from-[#16243F] hover:to-[#4B8CE6] text-white shadow-sm flex items-center justify-between gap-3 text-left transition-all"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold truncate">
                {t('অ্যাডমিন মডারেশন প্যানেল', 'Admin Moderation Panel')}
              </p>
              <p className="text-xs text-[#D5E3F9] truncate">
                {t('রিপোর্ট পর্যালোচনা ও কনটেন্ট নিয়ন্ত্রণ করুন', 'Review reports & moderate community content')}
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-[#D5E3F9] shrink-0" />
        </button>
      )}

      {/* Settings Menu List */}
      <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl divide-y divide-[#E3ECFA] dark:divide-[#1E3156] overflow-hidden">
        {menuItems.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => openSection(item.id)}
              className="w-full px-4 py-3.5 min-h-[64px] flex items-center justify-between gap-3 text-left hover:bg-[#EAF2FF]/60 dark:hover:bg-[#16243F] transition-colors"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#EAF2FF] dark:bg-[#16243F] text-[#397BDB] dark:text-[#8AB9FF] flex items-center justify-center shrink-0">
                  <Icon className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#101D35] dark:text-slate-100 truncate">{item.title}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {item.subtitle}
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
            </button>
          );
        })}
      </div>

      {/* Log Out Card */}
      <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl overflow-hidden">
        {!confirmLogout ? (
          <button
            type="button"
            onClick={() => setConfirmLogout(true)}
            className="w-full px-4 py-3.5 min-h-[62px] flex items-center justify-between gap-3 text-left hover:bg-red-50/70 dark:hover:bg-red-950/30 transition-colors"
          >
            <div className="flex items-center gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
                <LogOut className="w-5 h-5" />
              </div>
              <div>
                <p className="text-sm font-bold text-red-600 dark:text-red-400">
                  {t('লগআউট', 'Log Out')}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {t('এই ডিভাইস থেকে সেশন শেষ করুন', 'End your session on this device')}
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
          </button>
        ) : (
          <div className="p-4 space-y-3">
            <p className="text-sm font-bold text-[#101D35] dark:text-slate-100">
              {t(
                'আপনি কি নিশ্চিতভাবে অ্যাকাউন্ট থেকে লগআউট করতে চান?',
                'Are you sure you want to log out?'
              )}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={loggingOut}
                onClick={() => void handleConfirmLogout()}
                className="flex-1 min-h-[44px] rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold transition-colors"
              >
                {loggingOut ? t('লগআউট হচ্ছে...', 'Logging out...') : t('হ্যাঁ, লগআউট করুন', 'Yes, Log Out')}
              </button>
              <button
                type="button"
                disabled={loggingOut}
                onClick={() => setConfirmLogout(false)}
                className="flex-1 min-h-[44px] rounded-xl bg-[#F0F5FF] dark:bg-[#16243F] hover:bg-[#EAF2FF] dark:hover:bg-[#1E3156] text-[#101D35] dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors"
              >
                {t('বাতিল', 'Cancel')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
