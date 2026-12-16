import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, Pause, Play, RotateCcw, Volume2, VolumeX, X } from 'lucide-react';
import { useAppPreferences } from '../utils/i18n';

interface VideoPlayerProps {
  src: string;
  poster?: string;
  variant?: 'feed' | 'chat';
  className?: string;
}

export const VideoPlayer: React.FC<VideoPlayerProps> = ({
  src,
  poster,
  variant = 'feed',
  className = '',
}) => {
  const { t } = useAppPreferences();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(variant === 'feed');
  const [fullscreenOpen, setFullscreenOpen] = useState(false);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
    setIsPlaying(false);
  }, [src]);

  const togglePlay = async (e?: React.MouseEvent) => {
    e?.stopPropagation();
    const video = videoRef.current;
    if (!video || hasError) return;
    if (video.paused || video.ended) {
      try {
        await video.play();
      } catch {
        // Browser autoplay/codec restriction handled gracefully by native controls
      }
    } else {
      video.pause();
    }
  };

  const toggleMute = (e: React.MouseEvent) => {
    e.stopPropagation();
    const video = videoRef.current;
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    if (video) {
      video.muted = nextMuted;
    }
  };

  const openFullscreen = (e: React.MouseEvent) => {
    e.stopPropagation();
    const video = videoRef.current;
    if (video && !video.paused) {
      video.pause();
    }
    setFullscreenOpen(true);
  };

  if (hasError) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-slate-900 text-slate-200 text-xs p-6 text-center ${
          variant === 'chat' ? 'w-[min(240px,62vw)] max-w-full h-[160px]' : 'w-full h-56'
        } ${className}`}
      >
        <p className="font-semibold">{t('ভিডিওটি লোড করা যায়নি', 'Failed to load video')}</p>
        <p className="text-[11px] text-slate-400 mt-1">
          {t('নেটওয়ার্ক সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।', 'Check your connection and retry.')}
        </p>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setHasError(false);
          }}
          className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-semibold transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          {t('আবার চেষ্টা', 'Retry')}
        </button>
      </div>
    );
  }

  return (
    <>
      <div
        className={`relative bg-slate-950 overflow-hidden group ${
          variant === 'chat' ? 'w-[min(250px,64vw)] sm:w-[270px] max-w-full' : 'w-full'
        } ${className}`}
      >
        <video
          ref={videoRef}
          src={src}
          poster={poster || undefined}
          playsInline
          preload="metadata"
          muted={isMuted}
          controls={isPlaying}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onEnded={() => setIsPlaying(false)}
          onError={() => setHasError(true)}
          className={`w-full block bg-slate-950 ${
            variant === 'chat' ? 'max-h-64 object-contain' : 'max-h-[440px] object-contain'
          }`}
        />

        {!isPlaying && (
          <button
            type="button"
            onClick={togglePlay}
            aria-label={t('ভিডিও চালান', 'Play video')}
            className="absolute inset-0 flex items-center justify-center bg-gradient-to-t from-black/60 via-black/15 to-transparent transition-opacity"
          >
            <span className="w-14 h-14 rounded-full bg-blue-600/95 hover:bg-blue-600 text-white shadow-lg flex items-center justify-center transition-transform active:scale-95">
              <Play className="w-6 h-6 fill-white ml-0.5" />
            </span>
          </button>
        )}

        <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5 z-10">
          <button
            type="button"
            onClick={togglePlay}
            aria-label={isPlaying ? t('ভিডিও থামান', 'Pause video') : t('ভিডিও চালান', 'Play video')}
            className="w-9 h-9 rounded-full bg-slate-900/70 hover:bg-slate-900 text-white flex items-center justify-center backdrop-blur-xs transition-colors"
          >
            {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
          </button>
          <button
            type="button"
            onClick={toggleMute}
            aria-label={isMuted ? t('শব্দ চালু করুন', 'Unmute') : t('শব্দ বন্ধ করুন', 'Mute')}
            className="w-9 h-9 rounded-full bg-slate-900/70 hover:bg-slate-900 text-white flex items-center justify-center backdrop-blur-xs transition-colors"
          >
            {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={openFullscreen}
            aria-label={t('বড় স্ক্রিনে দেখুন', 'Fullscreen')}
            className="w-9 h-9 rounded-full bg-slate-900/70 hover:bg-slate-900 text-white flex items-center justify-center backdrop-blur-xs transition-colors"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {fullscreenOpen && (
        <div
          onClick={() => setFullscreenOpen(false)}
          className="fixed inset-0 z-50 bg-slate-950/95 flex items-center justify-center p-3 sm:p-6"
        >
          <button
            type="button"
            onClick={() => setFullscreenOpen(false)}
            aria-label={t('ভিডিও প্লেয়ার বন্ধ করুন', 'Close video player')}
            className="absolute top-4 right-4 z-10 min-w-[44px] min-h-[44px] rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl max-h-[88vh] flex items-center justify-center"
          >
            <video
              src={src}
              poster={poster || undefined}
              controls
              autoPlay
              playsInline
              className="w-full max-h-[86vh] rounded-2xl bg-black"
            />
          </div>
        </div>
      )}
    </>
  );
};
