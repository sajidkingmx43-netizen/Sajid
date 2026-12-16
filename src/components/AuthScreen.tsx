import React, { useEffect, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  getRedirectResult,
  GoogleAuthProvider,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  updateProfile,
} from 'firebase/auth';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Languages,
  Lock,
  Mail,
  Moon,
  ShieldCheck,
  Sparkles,
  Sun,
  User as UserIcon,
} from 'lucide-react';
import { motion } from 'motion/react';
import { auth } from '../firebase';
import { ensureUserProfile, setPendingSignupName } from '../services/brothersApi';
import { useAppPreferences } from '../utils/i18n';
import { BRAND_EMBLEM } from '../utils/image';

const EMAIL_FORMAT_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function withAuthTimeout<T>(promise: Promise<T>, ms = 20000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          const timeoutErr = new Error('Authentication request timed out.');
          (timeoutErr as Error & { code?: string }).code = 'auth/timeout';
          reject(timeoutErr);
        }, ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

interface AuthScreenProps {
  startupError?: string;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ startupError }) => {
  const { t, lang, toggleLang, theme, toggleTheme } = useAppPreferences();
  const mountedRef = useRef(true);
  const [mode, setMode] = useState<'login' | 'signup' | 'forgot'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState(() => startupError || '');
  const [resetSentMsg, setResetSentMsg] = useState('');
  const [needsEmailProviderSetup, setNeedsEmailProviderSetup] = useState(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    void getRedirectResult(auth)
      .then((res) => {
        if (!active || !res?.user) return;
        void ensureUserProfile(res.user, undefined, true, false).catch(() => {});
      })
      .catch((err) => {
        if (!active || !mountedRef.current) return;
        const code = (err as { code?: string })?.code || '';
        if (code && code !== 'auth/no-auth-event') {
          setErrorMsg(mapAuthError(err));
        }
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const neutralResetMessage = t(
    'যদি এই ইমেইল ঠিকানায় কোনো অ্যাকাউন্ট খোলা থাকে, তবে পাসওয়ার্ড রিসেট করার লিংক পাঠানো হয়েছে। আপনার ইনবক্স ও স্প্যাম ফোল্ডার দেখুন।',
    'If an account exists for this email, a password reset link has been sent. Please check your inbox and spam folder.'
  );

  const mapAuthError = (err: unknown): string => {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/operation-not-allowed') {
      setNeedsEmailProviderSetup(true);
      return t(
        'Firebase Console-এ ইমেইল ও পাসওয়ার্ড সাইন-ইন এখনও চালু করা হয়নি। নিচের নির্দেশনা দেখুন অথবা Google দিয়ে লগইন করুন।',
        'Email/Password sign-in is not enabled in Firebase Console yet. See steps below or sign in with Google.'
      );
    }
    if (code === 'auth/email-already-in-use') {
      return t(
        'এই ইমেইল দিয়ে ইতিমধ্যেই একটি অ্যাকাউন্ট তৈরি করা আছে। লগইন করুন।',
        'An account with this email already exists. Please log in.'
      );
    }
    if (code === 'auth/invalid-email') {
      return t('সঠিক ইমেইল ঠিকানা লিখুন।', 'Enter a valid email address.');
    }
    if (code === 'auth/weak-password') {
      return t('পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।', 'Password must be at least 6 characters.');
    }
    if (
      code === 'auth/user-not-found' ||
      code === 'auth/wrong-password' ||
      code === 'auth/invalid-credential' ||
      code === 'auth/invalid-login-credentials'
    ) {
      return t('ইমেইল অথবা পাসওয়ার্ড সঠিক নয়।', 'Incorrect email or password.');
    }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      return t('লগইন পপআপ বন্ধ করা হয়েছে। আবার চেষ্টা করুন।', 'Sign-in popup closed. Try again.');
    }
    if (code === 'auth/popup-blocked') {
      return t(
        'ব্রাউজার পপআপ ব্লক করেছে। পপআপ অনুমতি দিন অথবা ইমেইল ও পাসওয়ার্ড দিয়ে লগইন করুন।',
        'Browser blocked the popup. Allow popups or sign in with email and password.'
      );
    }
    if (code === 'auth/unauthorized-domain' || code === 'auth/app-not-authorized') {
      return t(
        'এই ডোমেইন থেকে Google সাইন-ইন অনুমোদিত নয়। ইমেইল ও পাসওয়ার্ড দিয়ে লগইন করুন।',
        'Google sign-in is not authorized on this domain. Sign in with email and password.'
      );
    }
    if (code === 'auth/operation-not-supported-in-this-environment') {
      return t(
        'এই প্রিভিউতে Google পপআপ সমর্থিত নয়। ইমেইল ও পাসওয়ার্ড দিয়ে লগইন বা সাইন আপ করুন।',
        'Google popup is not supported in this preview environment. Use email and password.'
      );
    }
    if (code === 'auth/network-request-failed') {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return t(
          'ইন্টারনেট সংযোগ বিচ্ছিন্ন রয়েছে। সংযোগ চালু করে আবার চেষ্টা করুন।',
          'You appear to be offline. Check your internet connection and try again.'
        );
      }
      return t(
        'অথেনটিকেশন সার্ভারে সংযোগ করা যায়নি (সাময়িক নেটওয়ার্ক/প্রিভিউ বাধা)। কয়েক সেকেন্ড পর আবার চেষ্টা করুন।',
        'Could not reach authentication server right now. Please retry in a moment.'
      );
    }
    if (code === 'auth/too-many-requests') {
      return t(
        'অনেকবার ভুল চেষ্টা করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।',
        'Too many attempts. Please wait a bit and try again.'
      );
    }
    if (code === 'auth/user-disabled') {
      return t(
        'এই অ্যাকাউন্টটি সাময়িকভাবে বন্ধ রয়েছে।',
        'This account has been disabled.'
      );
    }
    if (code === 'auth/timeout') {
      return t(
        'লগইন সার্ভারের উত্তর আসতে দেরি হচ্ছে। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।',
        'Login request timed out. Check your connection and try again.'
      );
    }
    if (code === 'auth/internal-error') {
      return t(
        'সার্ভার থেকে সাময়িক ত্রুটি হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।',
        'Temporary authentication server error. Please try again.'
      );
    }
    const rawMessage = err instanceof Error ? err.message.trim() : '';
    if (code) {
      return t(
        `অ্যাকাউন্টে প্রবেশ করা যায়নি (${code})। আবার চেষ্টা করুন।`,
        `Unable to sign in (${code}). Please try again.`
      );
    }
    return rawMessage || t('অ্যাকাউন্টে প্রবেশ করা যায়নি। আবার চেষ্টা করুন।', 'Unable to sign in. Please try again.');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setErrorMsg('');
    setResetSentMsg('');
    setNeedsEmailProviderSetup(false);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setErrorMsg(t('ইমেইল এবং পাসওয়ার্ড দিন।', 'Enter both email and password.'));
      return;
    }

    if (!EMAIL_FORMAT_RE.test(trimmedEmail)) {
      setErrorMsg(t('সঠিক ইমেইল ঠিকানা লিখুন।', 'Enter a valid email address.'));
      return;
    }

    if (mode === 'signup') {
      if (!name.trim()) {
        setErrorMsg(t('আপনার পুরো নাম লিখুন।', 'Enter your full name.'));
        return;
      }
      if (password.length < 6) {
        setErrorMsg(t('পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।', 'Password must be at least 6 characters.'));
        return;
      }
    }

    setLoading(true);
    try {
      if (mode === 'signup') {
        const safeName = name.trim().slice(0, 60);
        setPendingSignupName(safeName);
        const cred = await withAuthTimeout(
          createUserWithEmailAndPassword(auth, trimmedEmail, password)
        );
        try {
          await withAuthTimeout(
            updateProfile(cred.user, { displayName: safeName }),
            6000
          );
        } catch (profileErr) {
          console.warn('Non-fatal displayName update error:', profileErr);
        }
        await Promise.race([
          ensureUserProfile(cred.user, safeName, true, false),
          new Promise<void>((resolve) => setTimeout(resolve, 2500)),
        ]).catch((syncErr) => {
          console.warn('Non-fatal signup profile sync error:', syncErr);
        });
      } else {
        setPendingSignupName('');
        const cred = await withAuthTimeout(
          signInWithEmailAndPassword(auth, trimmedEmail, password)
        );
        void ensureUserProfile(cred.user, undefined, true, false).catch((syncErr) => {
          console.warn('Non-fatal login profile sync error:', syncErr);
        });
      }
    } catch (err) {
      setPendingSignupName('');
      if (mountedRef.current) {
        setErrorMsg(mapAuthError(err));
      }
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  };

  const handlePasswordResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setErrorMsg('');
    setResetSentMsg('');
    setNeedsEmailProviderSetup(false);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !EMAIL_FORMAT_RE.test(trimmedEmail)) {
      setErrorMsg(t('সঠিক ইমেইল ঠিকানা লিখুন।', 'Enter a valid email address.'));
      return;
    }

    setLoading(true);
    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const actionCodeSettings = origin.startsWith('http')
        ? { url: origin, handleCodeInApp: false }
        : undefined;

      try {
        await withAuthTimeout(sendPasswordResetEmail(auth, trimmedEmail, actionCodeSettings), 15000);
      } catch (innerErr) {
        const code = (innerErr as { code?: string })?.code || '';
        if (
          actionCodeSettings &&
          (code === 'auth/unauthorized-continue-uri' || code === 'auth/invalid-continue-uri')
        ) {
          await withAuthTimeout(sendPasswordResetEmail(auth, trimmedEmail), 15000);
        } else {
          throw innerErr;
        }
      }
      if (mountedRef.current) {
        setResetSentMsg(neutralResetMessage);
      }
    } catch (err) {
      if (!mountedRef.current) return;
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/user-not-found') {
        setResetSentMsg(neutralResetMessage);
      } else if (code === 'auth/invalid-email') {
        setErrorMsg(t('সঠিক ইমেইল ঠিকানা লিখুন।', 'Enter a valid email address.'));
      } else if (code === 'auth/too-many-requests') {
        setErrorMsg(t('অনেকবার চেষ্টা করা হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।', 'Too many attempts. Try again later.'));
      } else if (code === 'auth/network-request-failed' || code === 'auth/timeout') {
        setErrorMsg(t('ইন্টারনেট সংযোগ বা সার্ভার পাওয়া যায়নি। সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।', 'Network or server timeout. Check connection and retry.'));
      } else {
        setErrorMsg(t('পাসওয়ার্ড রিসেট লিংক পাঠানো যায়নি। একটু পরে আবার চেষ্টা করুন।', 'Could not send reset link. Try again later.'));
      }
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  };

  const handleGoogleLogin = async () => {
    if (loading) return;
    setErrorMsg('');
    setResetSentMsg('');
    setNeedsEmailProviderSetup(false);
    setPendingSignupName('');
    setLoading(true);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const cred = await withAuthTimeout(signInWithPopup(auth, provider), 45000);
      void ensureUserProfile(cred.user, undefined, true, false).catch((syncErr) => {
        console.warn('Non-fatal Google profile sync error:', syncErr);
      });
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      const isEmbeddedFrame = typeof window !== 'undefined' && window.self !== window.top;
      if (
        !isEmbeddedFrame &&
        (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment')
      ) {
        try {
          const redirectProvider = new GoogleAuthProvider();
          redirectProvider.setCustomParameters({ prompt: 'select_account' });
          await signInWithRedirect(auth, redirectProvider);
          return;
        } catch (redirectErr) {
          if (mountedRef.current) {
            setErrorMsg(mapAuthError(redirectErr));
          }
          return;
        }
      }
      if (mountedRef.current) {
        setErrorMsg(mapAuthError(err));
      }
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  };

  return (
    <div className="relative min-h-screen bg-[#F4F8FF] dark:bg-[#081020] flex flex-col justify-center pt-safe pb-safe py-10 px-3.5 sm:px-6 lg:px-8 transition-colors overflow-x-clip">
      {/* Subtle Ambient Brand Gradient Backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div className="absolute -top-32 -left-24 w-96 h-96 rounded-full bg-[#397BDB]/12 dark:bg-[#397BDB]/15 blur-3xl" />
        <div className="absolute -bottom-32 -right-24 w-[28rem] h-[28rem] rounded-full bg-[#101D35]/8 dark:bg-[#397BDB]/10 blur-3xl" />
      </div>

      {/* Top Right Quick Preferences */}
      <div className="fixed top-3 right-3 pt-safe z-20 flex items-center gap-2">
        <button
          type="button"
          onClick={toggleLang}
          className="inline-flex items-center gap-1.5 px-3 min-h-[40px] rounded-xl bg-white/90 dark:bg-[#0F1A2E]/90 backdrop-blur-md border border-[#101D35]/10 dark:border-white/10 text-xs font-bold text-[#101D35] dark:text-[#EAF2FF] shadow-xs hover:border-[#397BDB]/40 transition-colors"
        >
          <Languages className="w-3.5 h-3.5 text-[#397BDB]" />
          <span>{lang === 'bn' ? 'EN' : 'বাংলা'}</span>
        </button>
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={t('থিম পরিবর্তন', 'Toggle theme')}
          className="min-w-[40px] min-h-[40px] rounded-xl bg-white/90 dark:bg-[#0F1A2E]/90 backdrop-blur-md border border-[#101D35]/10 dark:border-white/10 text-[#101D35] dark:text-[#EAF2FF] flex items-center justify-center shadow-xs hover:border-[#397BDB]/40 transition-colors"
        >
          {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
        </button>
      </div>

      <div className="relative z-10 w-full max-w-4xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
        {/* Hero Brand Side */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
          className="lg:col-span-6 text-center lg:text-left space-y-5"
        >
          <div className="inline-flex items-center gap-3.5">
            <div className="p-1 rounded-2xl bg-gradient-to-br from-[#397BDB] to-[#101D35] shadow-md shadow-[#397BDB]/20">
              <img
                src={BRAND_EMBLEM}
                alt="BROTHERS logo"
                referrerPolicy="no-referrer"
                className="w-13 h-13 rounded-xl object-cover bg-[#101D35]"
              />
            </div>
            <div>
              <span className="font-display text-3xl sm:text-4xl font-extrabold tracking-wide text-[#101D35] dark:text-white uppercase">
                BROTHERS
              </span>
              <p className="text-[11px] font-semibold tracking-wider uppercase text-[#397BDB] dark:text-[#7BB2FF] text-left">
                Connect · Share · Together
              </p>
            </div>
          </div>

          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#101D35] dark:text-white leading-snug max-w-md mx-auto lg:mx-0">
            {t(
              'বন্ধুদের সাথে প্রতিদিন যুক্ত থাকার পরিষ্কার ও আধুনিক ঠিকানা',
              'A modern, refined space to stay close with friends every day'
            )}
          </h1>
          <p className="text-sm sm:text-base text-[#101D35]/70 dark:text-[#EAF2FF]/75 leading-relaxed max-w-md mx-auto lg:mx-0">
            {t(
              'আপনার মুহূর্তগুলো ছবি, স্টোরি ও রিলসে শেয়ার করুন, বন্ধুদের সাথে রিঅ্যাকশন ও মন্তব্য বিনিময় করুন এবং মেসেঞ্জারে চ্যাট ও ভয়েস নোট পাঠান।',
              'Share stories, photos, and Reels, react and comment with friends, and message seamlessly with voice notes.'
            )}
          </p>

          <div className="hidden sm:flex items-center justify-center lg:justify-start gap-5 pt-1 text-xs font-semibold text-[#101D35]/65 dark:text-[#EAF2FF]/65">
            <span className="inline-flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-[#397BDB]" />
              {t('রিয়েল-টাইম ফিড ও রিলস', 'Real-time Feed & Reels')}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#397BDB]" />
              {t('নিরাপদ ব্যক্তিগত চ্যাট', 'Protected Messenger')}
            </span>
          </div>
        </motion.div>

        {/* Auth Card */}
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.38, delay: 0.05, ease: [0.16, 1, 0.3, 1] }}
          className="lg:col-span-6 w-full max-w-md mx-auto brothers-surface rounded-3xl p-5 sm:p-8"
        >
          {mode === 'forgot' ? (
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setErrorMsg('');
                    setResetSentMsg('');
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#397BDB] hover:underline min-h-[40px]"
                >
                  <ArrowLeft className="w-4 h-4" />
                  {t('লগইনে ফিরে যান', 'Back to Login')}
                </button>
              </div>

              <div>
                <h2 className="font-display text-lg font-bold text-[#101D35] dark:text-white">
                  {t('পাসওয়ার্ড পুনরুদ্ধার', 'Reset Password')}
                </h2>
                <p className="text-xs text-[#101D35]/60 dark:text-[#EAF2FF]/65 mt-1 leading-relaxed">
                  {t(
                    'আপনার অ্যাকাউন্টের ইমেইল ঠিকানা লিখুন। আমরা ইমেইলে পাসওয়ার্ড রিসেট করার নিরাপদ লিংক পাঠাব।',
                    'Enter your account email and we will send you a secure reset link.'
                  )}
                </p>
              </div>

              <form onSubmit={handlePasswordResetSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-[#101D35]/80 dark:text-[#EAF2FF]/80 mb-1.5">
                    {t('ইমেইল ঠিকানা', 'Email Address')}
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[#101D35]/40 dark:text-[#EAF2FF]/45 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@example.com"
                      autoComplete="email"
                      className="w-full min-h-[46px] pl-10 pr-4 bg-[#EAF2FF]/45 dark:bg-[#16243F] border border-[#101D35]/12 dark:border-white/10 rounded-xl text-sm text-[#101D35] dark:text-white placeholder:text-[#101D35]/40 dark:placeholder:text-[#EAF2FF]/40 focus:outline-none focus:bg-white dark:focus:bg-[#16243F] focus:border-[#397BDB] focus:ring-2 focus:ring-[#397BDB]/20 transition-colors"
                    />
                  </div>
                </div>

                {errorMsg && (
                  <div className="flex items-start gap-2.5 p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs leading-relaxed">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                {resetSentMsg && (
                  <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs leading-relaxed">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                    <span>{resetSentMsg}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full min-h-[48px] bg-gradient-to-r from-[#397BDB] to-[#2764BF] hover:from-[#2F6EC9] hover:to-[#1F54A8] disabled:opacity-60 text-white font-semibold text-sm rounded-xl transition-all shadow-sm shadow-[#397BDB]/25 active:scale-[0.99]"
                >
                  {loading
                    ? t('লিংক পাঠানো হচ্ছে...', 'Sending link...')
                    : t('রিসেট লিংক পাঠান', 'Send Reset Link')}
                </button>
              </form>

              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setErrorMsg('');
                  setResetSentMsg('');
                }}
                className="w-full min-h-[44px] rounded-xl border border-[#101D35]/12 dark:border-white/10 hover:bg-[#EAF2FF]/50 dark:hover:bg-white/5 text-[#101D35] dark:text-[#EAF2FF] font-semibold text-xs transition-colors"
              >
                {t('লগইনে ফিরে যান', 'Back to Login')}
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-1 p-1 bg-[#EAF2FF]/75 dark:bg-[#16243F] rounded-2xl mb-6">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setErrorMsg('');
                    setResetSentMsg('');
                  }}
                  className={`min-h-[44px] text-sm font-semibold rounded-xl transition-all whitespace-nowrap ${
                    mode === 'login'
                      ? 'bg-white dark:bg-[#0F1A2E] text-[#101D35] dark:text-white shadow-xs'
                      : 'text-[#101D35]/65 dark:text-[#EAF2FF]/65 hover:text-[#101D35] dark:hover:text-white'
                  }`}
                >
                  {t('লগইন করুন', 'Log In')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('signup');
                    setErrorMsg('');
                    setResetSentMsg('');
                  }}
                  className={`min-h-[44px] text-sm font-semibold rounded-xl transition-all whitespace-nowrap ${
                    mode === 'signup'
                      ? 'bg-white dark:bg-[#0F1A2E] text-[#101D35] dark:text-white shadow-xs'
                      : 'text-[#101D35]/65 dark:text-[#EAF2FF]/65 hover:text-[#101D35] dark:hover:text-white'
                  }`}
                >
                  {t('সাইন আপ করুন', 'Sign Up')}
                </button>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
                {mode === 'signup' && (
                  <div>
                    <label className="block text-xs font-semibold text-[#101D35]/80 dark:text-[#EAF2FF]/80 mb-1.5">
                      {t('পুরো নাম', 'Full Name')}
                    </label>
                    <div className="relative">
                      <UserIcon className="w-4 h-4 text-[#101D35]/40 dark:text-[#EAF2FF]/45 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder={t('যেমন: সাজিদ কিং', 'e.g. Sajid King')}
                        maxLength={60}
                        className="w-full min-h-[46px] pl-10 pr-4 bg-[#EAF2FF]/45 dark:bg-[#16243F] border border-[#101D35]/12 dark:border-white/10 rounded-xl text-sm text-[#101D35] dark:text-white placeholder:text-[#101D35]/40 dark:placeholder:text-[#EAF2FF]/40 focus:outline-none focus:bg-white dark:focus:bg-[#16243F] focus:border-[#397BDB] focus:ring-2 focus:ring-[#397BDB]/20 transition-colors"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-[#101D35]/80 dark:text-[#EAF2FF]/80 mb-1.5">
                    {t('ইমেইল ঠিকানা', 'Email Address')}
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[#101D35]/40 dark:text-[#EAF2FF]/45 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@example.com"
                      autoComplete="email"
                      className="w-full min-h-[46px] pl-10 pr-4 bg-[#EAF2FF]/45 dark:bg-[#16243F] border border-[#101D35]/12 dark:border-white/10 rounded-xl text-sm text-[#101D35] dark:text-white placeholder:text-[#101D35]/40 dark:placeholder:text-[#EAF2FF]/40 focus:outline-none focus:bg-white dark:focus:bg-[#16243F] focus:border-[#397BDB] focus:ring-2 focus:ring-[#397BDB]/20 transition-colors"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label className="block text-xs font-semibold text-[#101D35]/80 dark:text-[#EAF2FF]/80">
                      {t('পাসওয়ার্ড', 'Password')}
                    </label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => {
                          setMode('forgot');
                          setErrorMsg('');
                          setResetSentMsg('');
                          setNeedsEmailProviderSetup(false);
                        }}
                        className="text-xs font-semibold text-[#397BDB] hover:underline"
                      >
                        {t('পাসওয়ার্ড ভুলে গেছেন?', 'Forgot password?')}
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#101D35]/40 dark:text-[#EAF2FF]/45 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={t('কমপক্ষে ৬ অক্ষর', 'At least 6 characters')}
                      autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                      className="w-full min-h-[46px] pl-10 pr-11 bg-[#EAF2FF]/45 dark:bg-[#16243F] border border-[#101D35]/12 dark:border-white/10 rounded-xl text-sm text-[#101D35] dark:text-white placeholder:text-[#101D35]/40 dark:placeholder:text-[#EAF2FF]/40 focus:outline-none focus:bg-white dark:focus:bg-[#16243F] focus:border-[#397BDB] focus:ring-2 focus:ring-[#397BDB]/20 transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? t('পাসওয়ার্ড লুকান', 'Hide password') : t('পাসওয়ার্ড দেখুন', 'Show password')}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] flex items-center justify-center text-[#101D35]/45 dark:text-[#EAF2FF]/45 hover:text-[#101D35] dark:hover:text-white"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {errorMsg && (
                  <div className="flex items-start gap-2.5 p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs leading-relaxed">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                {needsEmailProviderSetup && (
                  <div className="p-3.5 rounded-xl bg-[#EAF2FF] dark:bg-[#16243F] border border-[#397BDB]/25 text-xs text-[#101D35]/80 dark:text-[#EAF2FF]/85 space-y-1.5 leading-relaxed">
                    <p className="font-semibold text-[#101D35] dark:text-white">
                      {t('Firebase Console-এ ইমেইল সাইন-ইন চালু করার ধাপ:', 'Steps to enable Email sign-in in Firebase Console:')}
                    </p>
                    <ol className="list-decimal list-inside space-y-1">
                      <li>{t('Firebase Console-এ গিয়ে আপনার প্রজেক্ট খুলুন।', 'Open your project in Firebase Console.')}</li>
                      <li>{t('Authentication > Sign-in method ট্যাবে যান।', 'Go to Authentication > Sign-in method.')}</li>
                      <li>{t('Email/Password প্রোভাইডারটি Enable করে Save করুন।', 'Enable Email/Password and save.')}</li>
                    </ol>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full min-h-[48px] bg-gradient-to-r from-[#397BDB] to-[#2764BF] hover:from-[#2F6EC9] hover:to-[#1F54A8] disabled:opacity-60 text-white font-semibold text-sm rounded-xl transition-all shadow-sm shadow-[#397BDB]/25 active:scale-[0.99]"
                >
                  {loading
                    ? t('অপেক্ষা করুন...', 'Please wait...')
                    : mode === 'signup'
                    ? t('নতুন অ্যাকাউন্ট তৈরি করুন', 'Create Account')
                    : t('লগইন করুন', 'Log In')}
                </button>
              </form>

              <div className="relative my-5">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-[#101D35]/10 dark:border-white/10" />
                </div>
                <div className="relative flex justify-center text-xs">
                  <span className="bg-white dark:bg-[#0F1A2E] px-3 text-[#101D35]/45 dark:text-[#EAF2FF]/45 font-medium">
                    {t('অথবা', 'or')}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={loading}
                className="w-full min-h-[46px] flex items-center justify-center gap-2.5 bg-white dark:bg-[#16243F] hover:bg-[#EAF2FF]/60 dark:hover:bg-[#1E2F52] border border-[#101D35]/12 dark:border-white/12 text-[#101D35] dark:text-white font-semibold text-sm rounded-xl transition-colors"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
                {t('Google দিয়ে চালিয়ে যান', 'Continue with Google')}
              </button>
            </>
          )}
        </motion.div>
      </div>
    </div>
  );
};
