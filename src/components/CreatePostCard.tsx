import React, { useRef, useState } from 'react';
import { ImagePlus, Send, X } from 'lucide-react';
import { createPost } from '../services/brothersApi';
import type { UserPublic } from '../types';
import { compressImageFile, SAMPLE_POST_IMAGES } from '../utils/image';
import { Avatar } from './Avatar';

interface CreatePostCardProps {
  currentUser: UserPublic;
  onProfileClick: () => void;
}

export const CreatePostCard: React.FC<CreatePostCardProps> = ({
  currentUser,
  onProfileClick,
}) => {
  const [text, setText] = useState('');
  const [imageURL, setImageURL] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [showSamplePicker, setShowSamplePicker] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const compressed = await compressImageFile(file, 960, 320000);
      setImageURL(compressed);
      setShowSamplePicker(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ছবি যুক্ত করা যায়নি।');
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() && !imageURL) {
      setError('কিছু লিখুন অথবা একটি ছবি যোগ করুন।');
      return;
    }

    setError('');
    setIsSubmitting(true);
    try {
      await createPost(currentUser, text, imageURL);
      setText('');
      setImageURL('');
      setShowSamplePicker(false);
    } catch {
      setError('পোস্ট প্রকাশ করা যায়নি। আবার চেষ্টা করুন।');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-xs"
    >
      <div className="flex items-start gap-3">
        <button
          type="button"
          onClick={onProfileClick}
          className="shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          aria-label="আপনার প্রোফাইল দেখুন"
        >
          <Avatar src={currentUser.photoURL} name={currentUser.displayName} size="md" />
        </button>
        <div className="flex-1 min-w-0">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={2}
            maxLength={2000}
            placeholder={`আজ আপনার মনে কী চলছে, ${currentUser.displayName}?`}
            className="w-full resize-none bg-slate-50 border border-slate-200/80 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 transition-colors"
          />
        </div>
      </div>

      {imageURL && (
        <div className="relative mt-3 rounded-xl overflow-hidden border border-slate-200 bg-slate-50">
          <img
            src={imageURL}
            alt="পোস্টের প্রিভিউ ছবি"
            referrerPolicy="no-referrer"
            className="w-full max-h-72 object-cover"
          />
          <button
            type="button"
            onClick={() => setImageURL('')}
            aria-label="ছবি সরান"
            className="absolute top-2.5 right-2.5 min-w-[36px] min-h-[36px] rounded-full bg-slate-900/75 text-white flex items-center justify-center hover:bg-slate-900 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {showSamplePicker && !imageURL && (
        <div className="mt-3 p-3 bg-blue-50/70 border border-blue-100 rounded-xl">
          <p className="text-xs font-medium text-slate-700 mb-2">অথবা নমুনা ছবি বেছে নিন:</p>
          <div className="grid grid-cols-2 gap-2.5">
            {SAMPLE_POST_IMAGES.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setImageURL(item.url);
                  setShowSamplePicker(false);
                }}
                className="group relative rounded-lg overflow-hidden border border-blue-200 text-left bg-white hover:border-blue-500 transition-colors"
              >
                <img
                  src={item.url}
                  alt={item.label}
                  referrerPolicy="no-referrer"
                  className="w-full h-20 object-cover"
                />
                <span className="block px-2 py-1 text-xs font-medium text-slate-700 truncate">
                  {item.label}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {error && <p className="mt-2.5 text-xs text-red-600 font-medium">{error}</p>}

      <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-3 min-h-[44px] rounded-xl text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 transition-colors whitespace-nowrap"
          >
            <ImagePlus className="w-4 h-4" />
            ছবি যোগ করুন
          </button>
          <button
            type="button"
            onClick={() => setShowSamplePicker((prev) => !prev)}
            className="px-3 min-h-[44px] rounded-xl text-xs font-medium text-slate-600 hover:bg-slate-100 transition-colors whitespace-nowrap"
          >
            গ্যালারি
          </button>
        </div>

        <button
          type="submit"
          disabled={isSubmitting || (!text.trim() && !imageURL)}
          className="inline-flex items-center gap-2 px-5 min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
        >
          <Send className="w-4 h-4" />
          {isSubmitting ? 'পোস্ট হচ্ছে...' : 'পোস্ট করুন'}
        </button>
      </div>
    </form>
  );
};
