import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clapperboard,
  FileText,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  User as UserIcon,
  XCircle,
} from 'lucide-react';
import {
  deletePost,
  subscribeAdminReports,
  updateSafetyReportStatus,
} from '../services/brothersApi';
import type { Post, SafetyReport, UserPublic } from '../types';
import { useAppPreferences } from '../utils/i18n';
import { Avatar } from './Avatar';

interface AdminModerationViewProps {
  currentUser: UserPublic;
  isAdmin: boolean;
  posts: Post[];
  allUsers: UserPublic[];
  allUsersMap: Map<string, UserPublic>;
  onBack: () => void;
  onSelectUser: (uid: string) => void;
  onPostDeleted?: (postId: string) => void;
}

type ReportFilter = 'all' | 'open' | 'resolved' | 'dismissed';

export const AdminModerationView: React.FC<AdminModerationViewProps> = ({
  currentUser,
  isAdmin,
  posts,
  allUsers,
  allUsersMap,
  onBack,
  onSelectUser,
  onPostDeleted,
}) => {
  const { t, num, relTime } = useAppPreferences();
  const [reports, setReports] = useState<SafetyReport[]>([]);
  const [filter, setFilter] = useState<ReportFilter>('open');
  const [busyReportId, setBusyReportId] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');
  const [actionNotice, setActionNotice] = useState('');

  useEffect(() => {
    if (!isAdmin) {
      setReports([]);
      return;
    }
    const unsub = subscribeAdminReports(setReports);
    return () => unsub();
  }, [isAdmin]);

  const postsMap = useMemo(() => {
    const map = new Map<string, Post>();
    for (const p of posts) {
      map.set(p.id, p);
    }
    return map;
  }, [posts]);

  const stats = useMemo(() => {
    const openCount = reports.filter((r) => r.status === 'open').length;
    const resolvedCount = reports.filter((r) => r.status === 'resolved').length;
    const videoPostsCount = posts.filter((p) => Boolean(p.videoURL)).length;
    return {
      openCount,
      resolvedCount,
      totalPosts: posts.length,
      videoPostsCount,
      membersCount: allUsers.length,
    };
  }, [reports, posts, allUsers]);

  const filteredReports = useMemo(() => {
    if (filter === 'all') return reports;
    return reports.filter((r) => r.status === filter);
  }, [reports, filter]);

  const handleRemoveContentAndResolve = async (report: SafetyReport, targetPost: Post) => {
    if (busyReportId) return;
    setBusyReportId(report.id);
    setActionError('');
    setActionNotice('');
    try {
      await deletePost(targetPost);
      onPostDeleted?.(targetPost.id);
      await updateSafetyReportStatus(report.id, 'resolved', currentUser.uid);
      setActionNotice(
        t('রিপোর্টকৃত কনটেন্ট মুছে ফেলা হয়েছে এবং সমাধান চিহ্নিত হয়েছে।', 'Reported content removed and report resolved.')
      );
    } catch (err) {
      setActionError(
        err instanceof Error && err.message
          ? err.message
          : t('কনটেন্ট মুছতে সমস্যা হয়েছে।', 'Could not remove content.')
      );
    } finally {
      setBusyReportId(null);
    }
  };

  const handleStatusUpdate = async (
    reportId: string,
    nextStatus: 'resolved' | 'dismissed' | 'open'
  ) => {
    if (busyReportId) return;
    setBusyReportId(reportId);
    setActionError('');
    setActionNotice('');
    try {
      await updateSafetyReportStatus(reportId, nextStatus, currentUser.uid);
      setActionNotice(t('রিপোর্ট স্ট্যাটাস আপডেট হয়েছে।', 'Report status updated.'));
    } catch (err) {
      setActionError(
        err instanceof Error && err.message
          ? err.message
          : t('স্ট্যাটাস আপডেট করা যায়নি।', 'Failed to update status.')
      );
    } finally {
      setBusyReportId(null);
    }
  };

  if (!isAdmin) {
    return (
      <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl p-6 text-center space-y-3">
        <div className="w-12 h-12 rounded-2xl bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400 mx-auto flex items-center justify-center">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <h1 className="text-base font-bold text-[#101D35] dark:text-slate-100">
          {t('অ্যাডমিন অনুমোদন প্রয়োজন', 'Admin Access Required')}
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed max-w-sm mx-auto">
          {t(
            'এই মডারেশন প্যানেল শুধুমাত্র অনুমোদিত BROTHERS অ্যাডমিনদের জন্য সংরক্ষিত।',
            'This moderation panel is restricted to authorized BROTHERS administrators.'
          )}
        </p>
        <button
          type="button"
          onClick={onBack}
          className="px-4 min-h-[44px] rounded-xl bg-gradient-to-r from-[#101D35] to-[#397BDB] text-white text-xs font-semibold transition-all shadow-xs"
        >
          {t('ফিরে যান', 'Go Back')}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2.5 sm:space-y-4">
      {/* Header */}
      <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl p-3.5 sm:p-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <button
            type="button"
            onClick={onBack}
            aria-label={t('ফিরে যান', 'Go back')}
            className="min-w-[44px] min-h-[44px] rounded-xl bg-[#EAF2FF] dark:bg-[#16243F] hover:bg-[#DBE9FE] dark:hover:bg-[#1E3156] text-[#101D35] dark:text-[#8AB9FF] flex items-center justify-center transition-colors shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="text-base sm:text-lg font-extrabold text-[#101D35] dark:text-slate-100 flex items-center gap-2 min-w-0">
              <ShieldCheck className="w-5 h-5 text-[#397BDB] dark:text-[#8AB9FF] shrink-0" />
              <span className="truncate">{t('অ্যাডমিন মডারেশন প্যানেল', 'Admin Moderation Panel')}</span>
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {t('কমিউনিটি রিপোর্ট ও নিরাপদ কনটেন্ট পরিচালনা', 'Review community reports & enforce safety')}
            </p>
          </div>
        </div>
      </div>

      {/* Summary Stats */}
      <div className="px-3 sm:px-0 grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5">
        <div className="brothers-surface rounded-2xl p-3.5">
          <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            {t('খোলা রিপোর্ট', 'Open Reports')}
          </p>
          <p className="text-xl font-extrabold text-amber-600 dark:text-amber-400 mt-1 tabular-nums">
            {num(stats.openCount)}
          </p>
        </div>
        <div className="brothers-surface rounded-2xl p-3.5">
          <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            {t('সমাধান হয়েছে', 'Resolved')}
          </p>
          <p className="text-xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">
            {num(stats.resolvedCount)}
          </p>
        </div>
        <div className="brothers-surface rounded-2xl p-3.5">
          <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            {t('পোস্ট / রিলস', 'Posts / Reels')}
          </p>
          <p className="text-xl font-extrabold text-[#397BDB] dark:text-[#8AB9FF] mt-1 tabular-nums">
            {num(stats.totalPosts)} / {num(stats.videoPostsCount)}
          </p>
        </div>
        <div className="brothers-surface rounded-2xl p-3.5">
          <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            {t('মোট সদস্য', 'Members')}
          </p>
          <p className="text-xl font-extrabold text-[#101D35] dark:text-slate-100 mt-1 tabular-nums">
            {num(stats.membersCount)}
          </p>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-2xl p-1.5 grid grid-cols-4 gap-1">
        {(
          [
            { id: 'open', label: t('খোলা', 'Open') },
            { id: 'resolved', label: t('সমাধান', 'Resolved') },
            { id: 'dismissed', label: t('বাতিল', 'Dismissed') },
            { id: 'all', label: t('সব', 'All') },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`min-h-[40px] rounded-xl text-xs font-semibold transition-all ${
              filter === tab.id
                ? 'bg-gradient-to-r from-[#101D35] to-[#397BDB] text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:bg-[#EAF2FF] dark:hover:bg-[#16243F]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {actionNotice && (
        <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300 text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{actionNotice}</span>
        </div>
      )}

      {actionError && (
        <div className="p-3 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Report List */}
      {filteredReports.length === 0 ? (
        <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl p-8 text-center">
          <ShieldCheck className="w-9 h-9 text-emerald-500 mx-auto mb-2" />
          <p className="text-sm font-bold text-[#101D35] dark:text-slate-100">
            {t('এই বিভাগে কোনো রিপোর্ট নেই', 'No reports in this filter')}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {t('সকল রিপোর্ট পর্যালোচনা সম্পন্ন হলে তালিকা পরিষ্কার দেখাবে।', 'Queue is clear for this status.')}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredReports.map((report) => {
            const targetPost =
              report.targetType === 'post' || report.targetType === 'video'
                ? postsMap.get(report.targetId)
                : undefined;
            const targetUser =
              report.targetType === 'user'
                ? allUsersMap.get(report.targetId)
                : report.targetAuthorId
                ? allUsersMap.get(report.targetAuthorId)
                : undefined;
            const isBusy = busyReportId === report.id;

            const statusBadge =
              report.status === 'open'
                ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                : report.status === 'resolved'
                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                : 'bg-[#F0F5FF] dark:bg-[#16243F] text-slate-600 dark:text-slate-300 border-[#D5E3F9] dark:border-[#1E3156]';

            const statusText =
              report.status === 'open'
                ? t('অপেক্ষমাণ', 'Open')
                : report.status === 'resolved'
                ? t('সমাধান হয়েছে', 'Resolved')
                : t('বাতিলকৃত', 'Dismissed');

            return (
              <div
                key={report.id}
                className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl p-3.5 sm:p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-[#EAF2FF] dark:bg-[#16243F] text-[#397BDB] dark:text-[#8AB9FF] text-[11px] font-bold">
                      {report.targetType === 'video' ? (
                        <Clapperboard className="w-3 h-3" />
                      ) : report.targetType === 'user' ? (
                        <UserIcon className="w-3 h-3" />
                      ) : (
                        <FileText className="w-3 h-3" />
                      )}
                      {report.targetType === 'video'
                        ? t('ভিডিও / রিলস', 'Video / Reel')
                        : report.targetType === 'user'
                        ? t('ব্যবহারকারী', 'User')
                        : t('পোস্ট', 'Post')}
                    </span>
                    <span
                      className={`px-2.5 py-0.5 rounded-lg border text-[11px] font-bold ${statusBadge}`}
                    >
                      {statusText}
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-400 shrink-0">
                    {relTime(report.createdAt)}
                  </span>
                </div>

                <div className="space-y-1">
                  <p className="text-sm font-bold text-[#101D35] dark:text-slate-100">
                    {t('কারণ:', 'Reason:')} {report.reason}
                  </p>
                  {report.details && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {report.details}
                    </p>
                  )}
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {t('রিপোর্ট করেছেন:', 'Reported by:')}{' '}
                    <span className="font-semibold text-[#101D35] dark:text-slate-200">
                      {report.reporterName}
                    </span>
                  </p>
                </div>

                {/* Target Preview */}
                <div className="rounded-2xl bg-[#F7FAFF] dark:bg-[#081020] border border-[#D5E3F9] dark:border-[#1E3156] p-3 space-y-2">
                  {targetPost ? (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onSelectUser(targetPost.authorId)}
                          className="flex items-center gap-2 text-left min-w-0 hover:underline"
                        >
                          <Avatar
                            src={targetPost.authorPhoto}
                            name={targetPost.authorName}
                            size="sm"
                          />
                          <span className="text-xs font-bold text-[#101D35] dark:text-slate-100 truncate">
                            {targetPost.authorName}
                          </span>
                        </button>
                        <span className="text-[11px] text-slate-400">
                          {relTime(targetPost.createdAt)}
                        </span>
                      </div>
                      {targetPost.text && (
                        <p className="text-xs text-slate-700 dark:text-slate-200 line-clamp-3">
                          {targetPost.text}
                        </p>
                      )}
                      {targetPost.imageURL && (
                        <img
                          src={targetPost.imageURL}
                          alt=""
                          className="max-h-36 rounded-lg object-cover border border-[#D5E3F9] dark:border-[#1E3156]"
                        />
                      )}
                      {targetPost.videoURL && (
                        <video
                          src={targetPost.videoURL}
                          poster={targetPost.videoThumbURL || undefined}
                          controls
                          playsInline
                          preload="metadata"
                          className="max-h-44 w-full rounded-lg bg-black"
                        />
                      )}
                    </>
                  ) : targetUser ? (
                    <button
                      type="button"
                      onClick={() => onSelectUser(targetUser.uid)}
                      className="w-full flex items-center gap-2.5 text-left"
                    >
                      <Avatar src={targetUser.photoURL} name={targetUser.displayName} size="sm" />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#101D35] dark:text-slate-100 truncate">
                          {targetUser.displayName}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {targetUser.bio || t('প্রোফাইল দেখতে চাপুন', 'Tap to open profile')}
                        </p>
                      </div>
                    </button>
                  ) : (
                    <p className="text-xs text-slate-500 dark:text-slate-400 italic">
                      {t(
                        'এই কনটেন্টটি ইতিমধ্যে মুছে ফেলা হয়েছে বা পাওয়া যাচ্ছে না।',
                        'This target content has already been removed or is unavailable.'
                      )}
                    </p>
                  )}
                </div>

                {/* Moderation Actions */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {targetPost && report.status !== 'resolved' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleRemoveContentAndResolve(report, targetPost)}
                      className="inline-flex items-center gap-1.5 px-3 min-h-[40px] rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-semibold transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {t('কনটেন্ট মুছুন ও সমাধান করুন', 'Remove Content & Resolve')}
                    </button>
                  )}

                  {report.status === 'open' ? (
                    <>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleStatusUpdate(report.id, 'resolved')}
                        className="inline-flex items-center gap-1.5 px-3 min-h-[40px] rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold transition-colors"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {t('সমাধান চিহ্নিত করুন', 'Mark Resolved')}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleStatusUpdate(report.id, 'dismissed')}
                        className="inline-flex items-center gap-1.5 px-3 min-h-[40px] rounded-xl bg-[#EAF2FF] dark:bg-[#16243F] hover:bg-[#DBE9FE] dark:hover:bg-[#1E3156] disabled:opacity-50 text-[#101D35] dark:text-slate-200 text-xs font-semibold transition-colors"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        {t('বাতিল করুন', 'Dismiss')}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleStatusUpdate(report.id, 'open')}
                      className="inline-flex items-center gap-1.5 px-3 min-h-[40px] rounded-xl bg-[#EAF2FF] dark:bg-[#16243F] hover:bg-[#DBE9FE] dark:hover:bg-[#1E3156] disabled:opacity-50 text-[#101D35] dark:text-slate-200 text-xs font-semibold transition-colors"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      {t('পুনরায় খুলুন', 'Reopen')}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
