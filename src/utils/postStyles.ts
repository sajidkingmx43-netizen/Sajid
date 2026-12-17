import type { PostBackgroundStyle } from '../types';

export interface PostBackgroundPreset {
  id: PostBackgroundStyle;
  labelBn: string;
  labelEn: string;
  swatchClass: string;
  cardClass: string;
  textClass: string;
}

export const POST_BACKGROUND_PRESETS: PostBackgroundPreset[] = [
  {
    id: 'none',
    labelBn: 'সাধারণ',
    labelEn: 'Default',
    swatchClass: 'bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-600',
    cardClass: '',
    textClass: 'text-[#101D35] dark:text-[#EDF4FF]',
  },
  {
    id: 'navy-royal',
    labelBn: 'রয়্যাল ব্লু',
    labelEn: 'Royal Navy',
    swatchClass: 'bg-gradient-to-br from-[#101D35] via-[#1C3D7A] to-[#397BDB]',
    cardClass: 'bg-gradient-to-br from-[#101D35] via-[#1C3D7A] to-[#397BDB]',
    textClass: 'text-white',
  },
  {
    id: 'ocean-ice',
    labelBn: 'ওশান স্কাই',
    labelEn: 'Ocean Sky',
    swatchClass: 'bg-gradient-to-br from-[#0284C7] via-[#2563EB] to-[#38BDF8]',
    cardClass: 'bg-gradient-to-br from-[#0284C7] via-[#2563EB] to-[#38BDF8]',
    textClass: 'text-white',
  },
  {
    id: 'sunset-glow',
    labelBn: 'সানসেট',
    labelEn: 'Sunset',
    swatchClass: 'bg-gradient-to-br from-[#F97316] via-[#EC4899] to-[#7C3AED]',
    cardClass: 'bg-gradient-to-br from-[#F97316] via-[#EC4899] to-[#7C3AED]',
    textClass: 'text-white',
  },
  {
    id: 'emerald-teal',
    labelBn: 'এমেরাল্ড',
    labelEn: 'Emerald',
    swatchClass: 'bg-gradient-to-br from-[#065F46] via-[#059669] to-[#14B8A6]',
    cardClass: 'bg-gradient-to-br from-[#065F46] via-[#059669] to-[#14B8A6]',
    textClass: 'text-white',
  },
  {
    id: 'crimson-rose',
    labelBn: 'রুবি রোজ',
    labelEn: 'Crimson',
    swatchClass: 'bg-gradient-to-br from-[#9F1239] via-[#E11D48] to-[#FB7185]',
    cardClass: 'bg-gradient-to-br from-[#9F1239] via-[#E11D48] to-[#FB7185]',
    textClass: 'text-white',
  },
  {
    id: 'royal-gold',
    labelBn: 'গোল্ডেন',
    labelEn: 'Golden',
    swatchClass: 'bg-gradient-to-br from-[#1E293B] via-[#B45309] to-[#F59E0B]',
    cardClass: 'bg-gradient-to-br from-[#1E293B] via-[#B45309] to-[#F59E0B]',
    textClass: 'text-white',
  },
];

export function getPostBackgroundPreset(style?: PostBackgroundStyle | null): PostBackgroundPreset {
  return (
    POST_BACKGROUND_PRESETS.find((preset) => preset.id === (style || 'none')) ||
    POST_BACKGROUND_PRESETS[0]
  );
}

export const SOCIAL_EMOJIS: string[] = [
  '❤️', '🔥', '👏', '🙌', '😍', '😂', '🥰', '😎',
  '🤩', '🥳', '✨', '💙', '🚀', '💯', '🎉', '🙏',
  '😊', '😁', '😉', '🤝', '💪', '🌟', '⚡', '🌈',
  '📸', '🎬', '🎵', '☕', '🌙', '☀️', '🌸', '🏆',
];

export const STORY_REACTIONS: string[] = ['❤️', '😂', '😮', '👏', '🔥', '💙'];
