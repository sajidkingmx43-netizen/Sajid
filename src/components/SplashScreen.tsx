import React, { useEffect, useRef, useState } from 'react';
import { BRAND_EMBLEM } from '../utils/image';

declare global {
  interface Window {
    __brothersSplashStartedAt?: number;
    __brothersSplashHandledByApp?: boolean;
    __brothersStartupDone?: boolean;
  }
}

interface SplashScreenProps {
  authReady: boolean;
  onComplete: () => void;
}

const BRAND_LETTERS = ['B', 'R', 'O', 'T', 'H', 'E', 'R', 'S'] as const;

const PARTICLES: ReadonlyArray<{
  tx: string;
  ty: string;
  s: number;
  size: number;
  delay: string;
  dur: string;
  left: string;
  top: string;
}> = [
  { tx: '-46px', ty: '-54px', s: 1.1, size: 4, delay: '80ms', dur: '1550ms', left: '44%', top: '44%' },
  { tx: '50px', ty: '-50px', s: 1.0, size: 3, delay: '140ms', dur: '1500ms', left: '56%', top: '44%' },
  { tx: '-68px', ty: '-16px', s: 1.15, size: 4, delay: '180ms', dur: '1650ms', left: '40%', top: '50%' },
  { tx: '66px', ty: '-14px', s: 1.05, size: 4, delay: '120ms', dur: '1550ms', left: '60%', top: '50%' },
  { tx: '-48px', ty: '48px', s: 0.95, size: 3, delay: '220ms', dur: '1600ms', left: '45%', top: '56%' },
  { tx: '52px', ty: '44px', s: 1.1, size: 4, delay: '160ms', dur: '1600ms', left: '55%', top: '55%' },
  { tx: '0px', ty: '-68px', s: 1.2, size: 5, delay: '90ms', dur: '1650ms', left: '50%', top: '41%' },
  { tx: '0px', ty: '66px', s: 1.05, size: 4, delay: '200ms', dur: '1650ms', left: '50%', top: '59%' },
];

export const SplashScreen: React.FC<SplashScreenProps> = ({ authReady, onComplete }) => {
  const [hasBootSplash] = useState(() =>
    typeof document !== 'undefined' && Boolean(document.getElementById('brothers-boot-splash'))
  );
  const [isExiting, setIsExiting] = useState(false);
  const [minDurationElapsed, setMinDurationElapsed] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  const exitTriggeredRef = useRef(false);
  const completedRef = useRef(false);
  const exitTimerRef = useRef<number | null>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const finishImmediately = () => {
    if (completedRef.current) return;
    completedRef.current = true;
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
    if (typeof window !== 'undefined') {
      window.__brothersStartupDone = true;
    }
    const bootEl =
      typeof document !== 'undefined' ? document.getElementById('brothers-boot-splash') : null;
    if (bootEl && bootEl.parentNode) {
      bootEl.parentNode.removeChild(bootEl);
    }
    onCompleteRef.current();
  };

  const triggerExitTransition = () => {
    if (exitTriggeredRef.current || completedRef.current) return;
    exitTriggeredRef.current = true;

    const bootEl =
      typeof document !== 'undefined' ? document.getElementById('brothers-boot-splash') : null;
    if (bootEl) {
      bootEl.classList.add('is-exiting');
    } else {
      setIsExiting(true);
    }

    exitTimerRef.current = window.setTimeout(finishImmediately, 460);
  };

  useEffect(() => {
    if (typeof window !== 'undefined' && window.__brothersStartupDone) {
      finishImmediately();
      return;
    }

    let prefersReducedMotion = false;
    try {
      prefersReducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
      prefersReducedMotion = false;
    }

    if (typeof window !== 'undefined') {
      window.__brothersSplashHandledByApp = true;
    }

    const startedAt =
      typeof window !== 'undefined' && typeof window.__brothersSplashStartedAt === 'number'
        ? window.__brothersSplashStartedAt
        : Date.now();
    const elapsed = Math.max(0, Date.now() - startedAt);
    const targetHeroMs = prefersReducedMotion ? 160 : 1950;
    const waitMs = Math.max(0, targetHeroMs - elapsed);
    const hardFailsafeMs = Math.max(450, 2650 - elapsed);

    const minTimer = window.setTimeout(() => {
      setMinDurationElapsed(true);
    }, waitMs);

    const failsafeTimer = window.setTimeout(() => {
      triggerExitTransition();
    }, hardFailsafeMs);

    const forceRemoveTimer = window.setTimeout(() => {
      finishImmediately();
    }, hardFailsafeMs + 480);

    return () => {
      window.clearTimeout(minTimer);
      window.clearTimeout(failsafeTimer);
      window.clearTimeout(forceRemoveTimer);
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (minDurationElapsed && authReady) {
      triggerExitTransition();
    }
  }, [minDurationElapsed, authReady]);

  if (hasBootSplash) {
    return null;
  }

  return (
    <div
      role="status"
      aria-label="BROTHERS"
      className={`brothers-legendary-splash fixed inset-0 z-[9999] flex flex-col items-center justify-center px-6 select-none overflow-hidden transition-[opacity,transform] duration-[460ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
        isExiting ? 'opacity-0 scale-[1.032] pointer-events-none' : 'opacity-100 scale-100'
      }`}
    >
      <div aria-hidden="true" className="brothers-ls-ambient-glow pointer-events-none" />

      <div aria-hidden="true" className="brothers-ls-particles pointer-events-none">
        {PARTICLES.map((p, idx) => (
          <span
            key={idx}
            className="brothers-ls-particle"
            style={
              {
                left: p.left,
                top: p.top,
                width: `${p.size}px`,
                height: `${p.size}px`,
                animationDelay: p.delay,
                animationDuration: p.dur,
                '--tx': p.tx,
                '--ty': p.ty,
                '--s': String(p.s),
              } as React.CSSProperties
            }
          />
        ))}
      </div>

      <div className="relative flex flex-col items-center text-center">
        <div className="brothers-ls-energy-stage">
          <svg
            className="brothers-ls-ring-svg brothers-ls-ring-outer"
            viewBox="0 0 180 180"
            fill="none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="brothers-ls-ring-grad-1" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#EAF2FF" stopOpacity="0.95" />
                <stop offset="50%" stopColor="#397BDB" stopOpacity="0.92" />
                <stop offset="100%" stopColor="#397BDB" stopOpacity="0.18" />
              </linearGradient>
            </defs>
            <circle cx="90" cy="90" r="82" stroke="rgba(57,123,219,0.22)" strokeWidth="1" />
            <circle
              cx="90"
              cy="90"
              r="82"
              stroke="url(#brothers-ls-ring-grad-1)"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeDasharray="155 105 85 170"
            />
            <circle cx="90" cy="8" r="2.8" fill="#EAF2FF" />
            <circle cx="90" cy="172" r="2.4" fill="#397BDB" />
          </svg>

          <svg
            className="brothers-ls-ring-svg brothers-ls-ring-inner"
            viewBox="0 0 180 180"
            fill="none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="brothers-ls-ring-grad-2" x1="100%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#EAF2FF" stopOpacity="0.85" />
                <stop offset="100%" stopColor="#397BDB" stopOpacity="0.12" />
              </linearGradient>
            </defs>
            <circle
              cx="90"
              cy="90"
              r="70"
              stroke="url(#brothers-ls-ring-grad-2)"
              strokeWidth="1.3"
              strokeLinecap="round"
              strokeDasharray="88 125 60 165"
            />
          </svg>

          <div aria-hidden="true" className="brothers-ls-pulse-wave" />
          <div aria-hidden="true" className="brothers-ls-logo-halo" />

          <div className="brothers-ls-logo-card relative w-[92px] h-[92px] sm:w-[106px] sm:h-[106px] rounded-[26px] sm:rounded-[28px] p-[4px] flex items-center justify-center">
            <div className="relative w-full h-full rounded-[22px] sm:rounded-[24px] overflow-hidden bg-gradient-to-br from-[#397BDB] to-[#101D35] flex items-center justify-center">
              {!imgFailed && BRAND_EMBLEM ? (
                <img
                  src={BRAND_EMBLEM}
                  alt="BROTHERS logo"
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="font-display text-4xl font-extrabold text-white tracking-tight">
                  B
                </span>
              )}
              <div aria-hidden="true" className="brothers-ls-light-sweep pointer-events-none" />
            </div>
          </div>
        </div>

        <div className="brothers-ls-brand-wrap">
          <h1
            aria-label="BROTHERS"
            className="brothers-ls-title font-display text-[29px] sm:text-4xl font-extrabold tracking-[0.24em] pl-[0.24em]"
          >
            {BRAND_LETTERS.map((letter, idx) => (
              <span
                key={`${letter}-${idx}`}
                className="brothers-ls-letter"
                style={{ animationDelay: `${980 + idx * 42}ms` }}
              >
                {letter}
              </span>
            ))}
          </h1>
          <div aria-hidden="true" className="brothers-ls-brand-sweep" />
        </div>

        <div aria-hidden="true" className="brothers-ls-divider" />

        <p className="brothers-ls-tagline mt-2.5 text-[11px] sm:text-xs font-semibold tracking-[0.16em] uppercase text-blue-200/85">
          Connect. Share. Stay Together.
        </p>
      </div>
    </div>
  );
};
