import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { BRAND_EMBLEM } from './utils/image';

declare global {
  interface Window {
    __brothersAppMounted?: boolean;
    __brothersBundleExecuted?: boolean;
  }
}

function ensureDocumentIconsAndFonts() {
  try {
    if (!document.head) return;
    if (BRAND_EMBLEM && !document.querySelector('link[rel="icon"]')) {
      const icon = document.createElement('link');
      icon.rel = 'icon';
      icon.type = 'image/webp';
      icon.href = BRAND_EMBLEM;
      document.head.appendChild(icon);
    }
    if (BRAND_EMBLEM && !document.querySelector('link[rel="apple-touch-icon"]')) {
      const appleIcon = document.createElement('link');
      appleIcon.rel = 'apple-touch-icon';
      appleIcon.href = BRAND_EMBLEM;
      document.head.appendChild(appleIcon);
    }
    if (!document.querySelector('link[data-brothers-fonts="1"]')) {
      const fontLink = document.createElement('link');
      fontLink.rel = 'stylesheet';
      fontLink.dataset.brothersFonts = '1';
      fontLink.href =
        'https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap';
      document.head.appendChild(fontLink);
    }
  } catch {
    // Ignore icon/font injection errors in restricted environments
  }
}

function showStartupError(container: HTMLElement | null, error: unknown) {
  if (!container) return;
  const message = error instanceof Error ? error.message : String(error || 'Unknown error');
  container.textContent = '';

  const wrapper = document.createElement('div');
  wrapper.style.cssText =
    'min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:#F4F7FB;font-family:system-ui,sans-serif;';

  const card = document.createElement('div');
  card.style.cssText =
    'max-width:420px;width:100%;background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:24px;text-align:center;box-shadow:0 4px 16px rgba(15,23,42,0.06);';

  const title = document.createElement('h2');
  title.style.cssText = 'margin:0 0 8px;font-size:18px;font-weight:700;color:#0f172a;';
  title.textContent = 'brothers অ্যাপ চালু করতে সমস্যা হয়েছে';

  const desc = document.createElement('p');
  desc.style.cssText = 'margin:0 0 12px;font-size:13px;color:#475569;line-height:1.6;';
  desc.textContent = 'পেজটি রিলোড করুন অথবা আধুনিক ব্রাউজারে index.html খুলুন।';

  const detail = document.createElement('p');
  detail.style.cssText =
    'margin:0;font-size:11px;color:#64748b;background:#f8fafc;padding:8px 10px;border-radius:8px;word-break:break-word;';
  detail.textContent = message;

  card.appendChild(title);
  card.appendChild(desc);
  card.appendChild(detail);
  wrapper.appendChild(card);
  container.appendChild(wrapper);
}

let mounted = false;

function startBrothersApp() {
  if (mounted) return;
  let rootEl = document.getElementById('root');
  if (!rootEl && document.body) {
    rootEl = document.createElement('div');
    rootEl.id = 'root';
    document.body.appendChild(rootEl);
  }
  if (!rootEl) return;

  mounted = true;
  ensureDocumentIconsAndFonts();

  try {
    createRoot(rootEl).render(<App />);
    if (typeof window !== 'undefined') {
      window.__brothersAppMounted = true;
    }
  } catch (err) {
    console.error('Failed to mount brothers app:', err);
    if (typeof window !== 'undefined') {
      window.__brothersAppMounted = true;
    }
    showStartupError(rootEl, err);
  }
}

if (typeof window !== 'undefined') {
  window.__brothersBundleExecuted = true;
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startBrothersApp, { once: true });
  } else {
    startBrothersApp();
  }
}

