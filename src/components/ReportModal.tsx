import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Flag, Loader2, X } from 'lucide-react';
import { submitSafetyReport } from '../services/brothersApi';
import type { UserPublic } from '../types';
import { useAppPreferences } from '../utils/i18n';

interface ReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: UserPublic;
  targetType: 'post' | 'video' | 'user';
  targetId: string;
  targetAuthorId?: string;
  targetLabel?: string;
}

const REPORT_REASONS = [
  { id: 'spam', bn: 'স্প্যাম বা ভুয়া তথ্য', en: 'Spam or misleading' },
  { id: 'harassment', bn: 'হয়রানি বা গালিগালাজ', en: 'Harassment or abuse' },
  { id: 'violence', bn: 'সহিংসতা বা ঘৃণামূলক কনটেন্ট', en: 'Violence or hate speech' },
  { id: 'inappropriate', bn: 'অনুপযুক্ত বা অশ্লীল কনটেন্ট', en: 'Inappropriate content' },
  { id: 'other', bn: 'অন্যান্য সমস্যা', en: 'Other issue' },
];

export const ReportModal: React.FC<ReportModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  targetType,
  targetId,
  targetAuthorId,
  targetLabel,
}) => {
  const { t, lang } = useAppPreferences();
  const [selectedReason, setSelectedReason] = useState(REPORT_REASONS[0].id);
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const targetTitle =
    targetType === 'video'
      ? t('ভিডিও রিপোর্ট করুন', 'Report Video')
      : targetType === 'user'
      ? t('প্রোফাইল রিপোর্ট করুন', 'Report Profile')
      : t('পোস্ট রিপোর্ট করুন', 'Report Post');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError('');
    setSubmitting(true);
    try {
      const reasonObj =
        REPORT_REASONS.find((r) => r.id === selectedReason) || REPORT_REASONS[0];
      const reasonText = lang === 'en' ? reasonObj.en : reasonObj.bn;
      await submitSafetyReport({
        reporter: currentUser,
        targetType,
        targetId,
        targetAuthorId,
        reason: reasonText,
        details: details.trim(),
      });
      setSubmitted(true);
      setDetails('');
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : t('রিপোর্ট পাঠানো যায়নি। আবার চেষ্টা করুন।', 'Could not submit report. Please try again.')
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleClose = () => {
    setSubmitted(false);
    setError('');
    setDetails('');
    onClose();
  };

  return (
    <div
      onClick={handleClose}
      className="fixed inset-0 z-50 bg-[#081020]/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-white dark:bg-[#0F1A2E] border border-[#D5E3F9] dark:border-[#1E3156] rounded-t-3xl sm:rounded-3xl pb-[env(safe-area-inset-bottom,0px)] max-h-[90dvh] overflow-y-auto shadow-2xl"
      >
        <div className="px-5 py-4 border-b border-[#E3ECFA] dark:border-[#1E3156] flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Flag className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h3 className="font-display font-bold text-base text-[#101D35] dark:text-slate-100 truncate">
                {targetTitle}
              </h3>
              {targetLabel && (
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {targetLabel}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label={t('বন্ধ করুন', 'Close')}
            className="min-w-[44px] min-h-[44px] rounded-xl text-slate-500 dark:text-slate-400 hover:bg-[#EAF2FF] dark:hover:bg-[#16243F] flex items-center justify-center transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {submitted ? (
          <div className="p-6 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <div>
              <h4 className="font-display font-bold text-base text-[#101D35] dark:text-slate-100">
                {t('আপনার রিপোর্ট জমা হয়েছে', 'Report Submitted')}
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                {t(
                  'BROTHERS কমিউনিটি সেফটি টিম দ্রুত এটি পর্যালোচনা করবে।',
                  'The BROTHERS safety moderation team will review this shortly.'
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={handleClose}
              className="w-full min-h-[44px] rounded-xl bg-gradient-to-r from-[#101D35] to-[#397BDB] hover:from-[#16243F] hover:to-[#4B8CE6] text-white text-sm font-semibold transition-all shadow-xs"
            >
              {t('ঠিক আছে', 'Done')}
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-5 space-y-4">
            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                {t('সমস্যার ধরন নির্বাচন করুন', 'Select a reason')}
              </p>
              <div className="space-y-1.5">
                {REPORT_REASONS.map((reason) => {
                  const active = selectedReason === reason.id;
                  return (
                    <label
                      key={reason.id}
                      className={`flex items-center gap-3 px-3.5 min-h-[46px] rounded-xl border cursor-pointer transition-all ${
                        active
                          ? 'bg-[#EAF2FF] dark:bg-[#1E3156] border-[#397BDB] text-[#101D35] dark:text-white'
                          : 'bg-[#F7FAFF] dark:bg-[#081020] border-[#D5E3F9] dark:border-[#1E3156] text-slate-700 dark:text-slate-200 hover:bg-[#EAF2FF]/60 dark:hover:bg-[#16243F]'
                      }`}
                    >
                      <input
                        type="radio"
                        name="report-reason"
                        value={reason.id}
                        checked={active}
                        onChange={() => setSelectedReason(reason.id)}
                        className="accent-[#397BDB]"
                      />
                      <span className="text-xs sm:text-sm font-medium">
                        {lang === 'en' ? reason.en : reason.bn}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {t('বিস্তারিত তথ্য (ঐচ্ছিক)', 'Additional details (optional)')}
              </label>
              <textarea
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                rows={3}
                maxLength={500}
                placeholder={t(
                  'সমস্যা সম্পর্কে সংক্ষেপে লিখুন...',
                  'Share any extra context for reviewers...'
                )}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#D5E3F9] dark:border-[#1E3156] bg-[#F7FAFF] dark:bg-[#081020] text-sm text-[#101D35] dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-[#081020] focus:border-[#397BDB] focus:ring-2 focus:ring-[#397BDB]/20"
              />
            </div>

            {error && (
              <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleClose}
                className="flex-1 min-h-[44px] rounded-xl border border-[#D5E3F9] dark:border-[#1E3156] text-[#101D35] dark:text-slate-200 text-sm font-semibold hover:bg-[#EAF2FF]/60 dark:hover:bg-[#16243F] transition-colors"
              >
                {t('বাতিল', 'Cancel')}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 min-h-[44px] rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{t('রিপোর্ট পাঠান', 'Submit Report')}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
