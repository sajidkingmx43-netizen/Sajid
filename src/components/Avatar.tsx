import React, { useEffect, useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import { useAppPreferences } from '../utils/i18n';

interface AvatarProps {
  src?: string;
  name: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  showOnline?: boolean;
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  sm: 'w-8 h-8 text-xs',
  md: 'w-10 h-10 text-sm',
  lg: 'w-12 h-12 text-base',
  xl: 'w-24 h-24 text-2xl',
};

const ONLINE_DOT_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  sm: 'w-2.5 h-2.5 border-[1.5px]',
  md: 'w-3 h-3 border-2',
  lg: 'w-3.5 h-3.5 border-2',
  xl: 'w-4 h-4 border-2',
};

export const Avatar: React.FC<AvatarProps> = ({
  src,
  name,
  size = 'md',
  className = '',
  showOnline = false,
}) => {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [src]);

  const initial = (name?.trim()?.[0] || 'B').toUpperCase();
  const showImage = Boolean(src && !imgError);

  return (
    <div className={`relative shrink-0 ${SIZE_CLASSES[size]} ${className}`}>
      <div
        className="w-full h-full rounded-full overflow-hidden bg-gradient-to-br from-[#397BDB] to-[#101D35] text-white font-display font-bold flex items-center justify-center select-none ring-1 ring-[#101D35]/10 dark:ring-white/10"
      >
        {showImage ? (
          <img
            src={src}
            alt={name}
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <span>{initial}</span>
        )}
      </div>
      {showOnline && (
        <span
          aria-hidden="true"
          className={`absolute bottom-0 right-0 rounded-full bg-emerald-500 border-white dark:border-[#101D35] shadow-xs ${ONLINE_DOT_CLASSES[size]}`}
        />
      )}
    </div>
  );
};

interface ResilientImageProps {
  src: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
}

export const ResilientImage: React.FC<ResilientImageProps> = ({
  src,
  alt,
  className = '',
  fallbackLabel,
}) => {
  const { t } = useAppPreferences();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className={`w-full flex flex-col items-center justify-center bg-gradient-to-br from-[#EAF2FF] via-white to-[#DCEAFF] dark:from-[#0F1A2E] dark:via-[#101D35] dark:to-[#16243F] text-[#397BDB] dark:text-[#7BB2FF] p-6 ${className}`}
      >
        <ImageIcon className="w-7 h-7 mb-1.5 opacity-75" />
        <span className="text-xs font-medium text-[#101D35]/70 dark:text-[#EAF2FF]/70">
          {fallbackLabel || t('ছবি লোড করা যায়নি', 'Failed to load image')}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
};
