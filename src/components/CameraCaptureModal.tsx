import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  RefreshCw,
  RotateCcw,
  Settings,
  SwitchCamera,
  X,
} from 'lucide-react';
import { useAppPreferences } from '../utils/i18n';
import {
  canOpenNativeAppSettings,
  classifyGetUserMediaError,
  ensureNativeMediaPermission,
  getMediaPermissionStatus,
  getMediaRuntimeEnvironment,
  openAppSettingsForMedia,
  type MediaPermissionState,
} from '../utils/mediaPermissions';

interface CameraCaptureModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCaptureFile: (file: File) => void;
}

export const CameraCaptureModal: React.FC<CameraCaptureModalProps> = ({
  isOpen,
  onClose,
  onCaptureFile,
}) => {
  const { t } = useAppPreferences();
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [phase, setPhase] = useState<'loading' | 'live' | 'preview' | 'error'>('loading');
  const [permissionProblem, setPermissionProblem] = useState<
    | 'denied'
    | 'permanently_denied'
    | 'webview_no_bridge'
    | 'no_device'
    | 'in_use'
    | 'unsupported'
    | 'unknown'
    | null
  >(null);
  const [capturedUrl, setCapturedUrl] = useState('');
  const [capturedFile, setCapturedFile] = useState<File | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopCameraStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const clearCaptured = useCallback(() => {
    if (capturedUrl) {
      URL.revokeObjectURL(capturedUrl);
    }
    setCapturedUrl('');
    setCapturedFile(null);
  }, [capturedUrl]);

  const startCamera = useCallback(
    async (mode: 'environment' | 'user') => {
      stopCameraStream();
      setPhase('loading');
      setPermissionProblem(null);

      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        setPermissionProblem('unsupported');
        setPhase('error');
        return;
      }

      let nativeState: MediaPermissionState = 'default';
      try {
        nativeState = await ensureNativeMediaPermission('camera');
        if (nativeState === 'denied' || nativeState === 'permanently_denied') {
          setPermissionProblem(nativeState);
          setPhase('error');
          return;
        }
        if (nativeState === 'unsupported') {
          setPermissionProblem('unsupported');
          setPhase('error');
          return;
        }
      } catch {
        // Proceed to genuine getUserMedia call which triggers browser prompt
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: mode },
            width: { ideal: 1280 },
            height: { ideal: 960 },
          },
          audio: false,
        });

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setPhase('live');
      } catch (err) {
        stopCameraStream();
        const latestState = await getMediaPermissionStatus('camera');
        const kind = classifyGetUserMediaError(
          err,
          latestState === 'permanently_denied' || nativeState === 'permanently_denied'
            ? 'permanently_denied'
            : latestState
        );
        if (kind === 'insecure_context' || kind === 'unsupported') {
          setPermissionProblem('unsupported');
        } else {
          setPermissionProblem(kind);
        }
        setPhase('error');
      }
    },
    [stopCameraStream]
  );

  useEffect(() => {
    if (!isOpen) {
      stopCameraStream();
      clearCaptured();
      return;
    }
    void startCamera(facingMode);

    return () => {
      stopCameraStream();
    };
  }, [isOpen, facingMode, startCamera, stopCameraStream, clearCaptured]);

  // Re-check real OS permission automatically when user returns from App Settings
  useEffect(() => {
    if (!isOpen || phase !== 'error') return;
    const handleResumeCheck = async () => {
      const st = await getMediaPermissionStatus('camera');
      if (st === 'granted') {
        void startCamera(facingMode);
      }
    };
    const onResumePerm = () => {
      void handleResumeCheck();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void handleResumeCheck();
      }
    };
    window.addEventListener('brothers:app-resume-permissions', onResumePerm);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('brothers:app-resume-permissions', onResumePerm);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [isOpen, phase, facingMode, startCamera]);

  if (!isOpen) return null;

  const handleCapturePhoto = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || video.videoWidth <= 0 || video.videoHeight <= 0) return;

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (facingMode === 'user') {
      ctx.save();
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      ctx.restore();
    } else {
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    }

    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `brothers_cam_${Date.now()}.jpg`, {
          type: 'image/jpeg',
        });
        clearCaptured();
        setCapturedFile(file);
        setCapturedUrl(URL.createObjectURL(blob));
        stopCameraStream();
        setPhase('preview');
      },
      'image/jpeg',
      0.92
    );
  };

  const handleRetake = () => {
    clearCaptured();
    void startCamera(facingMode);
  };

  const handleUsePhoto = () => {
    if (!capturedFile) return;
    const chosen = capturedFile;
    stopCameraStream();
    clearCaptured();
    onCaptureFile(chosen);
    onClose();
  };

  const handleOpenSettings = () => {
    openAppSettingsForMedia();
  };

  const canOpenNativeSettings = canOpenNativeAppSettings();
  const runtimeEnv = getMediaRuntimeEnvironment();

  const renderErrorExplanation = () => {
    if (permissionProblem === 'no_device') {
      return {
        title: t('কোনো ক্যামেরা পাওয়া যায়নি', 'No Camera Found'),
        body: t(
          'এই ডিভাইসে সক্রিয় ক্যামেরা হার্ডওয়্যার শনাক্ত করা যায়নি।',
          'No active camera device was detected on this device.'
        ),
      };
    }
    if (permissionProblem === 'in_use') {
      return {
        title: t('ক্যামেরা বর্তমানে অন্য অ্যাপে ব্যবহৃত হচ্ছে', 'Camera Is Busy'),
        body: t(
          'ক্যামেরা ব্যবহারকারী অন্য অ্যাপ বন্ধ করে আবার চেষ্টা করুন।',
          'Close other apps using the camera and tap Retry.'
        ),
      };
    }
    if (permissionProblem === 'webview_no_bridge') {
      return {
        title: t('অ্যান্ড্রয়েড অ্যাপ ক্যামেরা অনুমতি সাপোর্ট নেই', 'Android APK Camera Bridge Missing'),
        body: t(
          'এই APK WebView-তে নেটিভ CAMERA এবং WebChromeClient অনুমতি হ্যান্ডলার যুক্ত নেই। অফিসিয়াল BROTHERS Android Wrapper দিয়ে APK বিল্ড করুন অথবা Chrome ব্রাউজারে ব্যবহার করুন।',
          'This APK WebView wrapper lacks native CAMERA & WebChromeClient permission handling. Build with the official BROTHERS Android Wrapper or open in Chrome.'
        ),
      };
    }
    if (permissionProblem === 'unsupported') {
      return {
        title: t('ক্যামেরা সমর্থিত নয়', 'Camera Unavailable'),
        body: t(
          'ক্যামেরা ব্যবহারের জন্য নিরাপদ HTTPS ব্রাউজার অথবা BROTHERS Android অ্যাপ ব্যবহার করুন।',
          'Camera capture requires a secure HTTPS browser or the BROTHERS Android app.'
        ),
      };
    }
    if (permissionProblem === 'permanently_denied') {
      return {
        title: t('ক্যামেরা অনুমতি বন্ধ করা আছে', 'Camera Permission Blocked'),
        body:
          runtimeEnv === 'android-native-bridge'
            ? t(
                'আপনি স্থায়ীভাবে ক্যামেরা অনুমতি বন্ধ করেছেন। অ্যাপ সেটিংস থেকে Camera অনুমতি চালু করে Retry চাপুন।',
                'Camera permission was permanently denied. Enable Camera in App Settings, then tap Retry.'
              )
            : t(
                'আপনার ব্রাউজারে ক্যামেরা অনুমতি ব্লক করা আছে। অ্যাড্রেস বারের লক/ক্যামেরা আইকন থেকে Camera Allow করে Retry চাপুন।',
                'Camera access is blocked in your browser. Allow Camera in site settings, then tap Retry.'
              ),
      };
    }
    return {
      title: t('ক্যামেরা ব্যবহারের অনুমতি প্রয়োজন', 'Camera Permission Required'),
      body:
        runtimeEnv === 'android-native-bridge'
          ? t(
              'ছবি তুলতে ডিভাইসের আসল Camera অনুমতি প্রয়োজন। Retry চেপে Allow করুন অথবা অ্যাপ সেটিংস থেকে চালু করুন।',
              'Real device Camera permission is required to take photos. Tap Retry to allow or enable it in App Settings.'
            )
          : t(
              'ছবি তুলতে ব্রাউজারের আসল Camera অনুমতি প্রয়োজন। Retry চেপে Allow করুন।',
              'Your browser denied camera access. Tap Retry and select Allow when prompted.'
            ),
    };
  };

  const errCopy = renderErrorExplanation();

  return (
    <div
      className="fixed inset-0 z-50 bg-[#081020]/90 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label={t('ক্যামেরা', 'Camera')}
    >
      <div className="w-full max-w-md bg-[#0F1A2E] border border-[#1E3156] rounded-3xl overflow-hidden shadow-2xl flex flex-col">
        {/* Top bar */}
        <div className="px-4 py-3 border-b border-[#1E3156] flex items-center justify-between text-white">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-[#8AB9FF]" />
            <span className="text-sm font-bold tracking-tight">
              {t('BROTHERS ক্যামেরা', 'BROTHERS Camera')}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {phase === 'live' && (
              <button
                type="button"
                onClick={() =>
                  setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))
                }
                aria-label={t('ক্যামেরা ঘোরান', 'Switch camera')}
                className="min-w-[40px] min-h-[40px] rounded-xl bg-[#16243F] hover:bg-[#1E3156] text-slate-200 flex items-center justify-center transition-colors"
              >
                <SwitchCamera className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={t('বন্ধ করুন', 'Close')}
              className="min-w-[40px] min-h-[40px] rounded-xl bg-[#16243F] hover:bg-[#1E3156] text-slate-200 flex items-center justify-center transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Viewport */}
        <div className="relative bg-black aspect-[3/4] w-full flex items-center justify-center overflow-hidden">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className={`w-full h-full object-cover ${facingMode === 'user' ? '-scale-x-100' : ''} ${
              phase === 'live' ? 'block' : 'hidden'
            }`}
          />

          {phase === 'loading' && (
            <div className="flex flex-col items-center gap-2.5 text-slate-300 px-6 text-center">
              <div className="w-9 h-9 rounded-full border-2 border-[#397BDB] border-t-transparent animate-spin" />
              <p className="text-xs font-medium">
                {t('ক্যামেরা চালু হচ্ছে...', 'Starting real device camera...')}
              </p>
            </div>
          )}

          {phase === 'preview' && capturedUrl && (
            <img
              src={capturedUrl}
              alt={t('তোলা ছবি', 'Captured photo')}
              className="w-full h-full object-cover"
            />
          )}

          {phase === 'error' && (
            <div className="p-6 text-center space-y-3.5 max-w-xs">
              <div className="w-12 h-12 rounded-2xl bg-red-500/15 border border-red-500/30 text-red-400 flex items-center justify-center mx-auto">
                <Camera className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-sm font-bold text-white">{errCopy.title}</h3>
                <p className="text-xs text-slate-300 leading-relaxed">{errCopy.body}</p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {canOpenNativeSettings &&
                  (permissionProblem === 'denied' ||
                    permissionProblem === 'permanently_denied') && (
                    <button
                      type="button"
                      onClick={handleOpenSettings}
                      className="inline-flex items-center gap-1.5 px-3.5 min-h-[44px] rounded-xl bg-[#16243F] hover:bg-[#1E3156] border border-[#243758] text-white text-xs font-semibold transition-colors"
                    >
                      <Settings className="w-3.5 h-3.5" />
                      {t('অ্যাপ সেটিংস খুলুন', 'Open App Settings')}
                    </button>
                  )}
                <button
                  type="button"
                  onClick={() => void startCamera(facingMode)}
                  className="inline-flex items-center gap-1.5 px-4 min-h-[44px] rounded-xl bg-gradient-to-r from-[#101D35] to-[#397BDB] hover:from-[#16243F] hover:to-[#4B8CE6] text-white text-xs font-semibold transition-all"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  {t('আবার চেষ্টা করুন', 'Retry')}
                </button>
              </div>
            </div>
          )}

          <canvas ref={canvasRef} className="hidden" />
        </div>

        {/* Bottom Controls */}
        <div className="px-4 py-4 bg-[#0F1A2E] border-t border-[#1E3156] flex items-center justify-center gap-3">
          {phase === 'live' && (
            <button
              type="button"
              onClick={handleCapturePhoto}
              aria-label={t('ছবি তুলুন', 'Take photo')}
              className="w-16 h-16 rounded-full bg-white p-1 ring-4 ring-[#397BDB]/40 active:scale-95 transition-transform flex items-center justify-center"
            >
              <span className="w-full h-full rounded-full bg-gradient-to-br from-[#101D35] to-[#397BDB] flex items-center justify-center text-white">
                <Camera className="w-6 h-6" />
              </span>
            </button>
          )}

          {phase === 'preview' && (
            <>
              <button
                type="button"
                onClick={handleRetake}
                className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[44px] rounded-xl bg-[#16243F] hover:bg-[#1E3156] text-slate-100 text-xs font-semibold transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
                {t('পুনরায় তুলুন', 'Retake')}
              </button>
              <button
                type="button"
                onClick={handleUsePhoto}
                className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[44px] rounded-xl bg-gradient-to-r from-[#101D35] to-[#397BDB] hover:from-[#16243F] hover:to-[#4B8CE6] text-white text-xs font-bold shadow-sm transition-all"
              >
                <Check className="w-4 h-4" />
                {t('ছবি ব্যবহার করুন', 'Use Photo')}
              </button>
            </>
          )}

          {(phase === 'loading' || phase === 'error') && (
            <button
              type="button"
              onClick={onClose}
              className="px-5 min-h-[44px] rounded-xl bg-[#16243F] hover:bg-[#1E3156] text-slate-200 text-xs font-semibold transition-colors"
            >
              {t('বাতিল', 'Cancel')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
