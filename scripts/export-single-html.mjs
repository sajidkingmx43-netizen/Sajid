import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import * as acorn from 'acorn';
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

process.env.NODE_ENV = 'production';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const tmpOutDir = path.resolve(rootDir, '.singlefile-tmp');

function escapeJsForInlineScript(code) {
  return code
    .replace(/<\/script/gi, '<\\/script')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, (ch) => {
      const hex = ch.charCodeAt(0).toString(16).padStart(2, '0');
      return `\\x${hex}`;
    });
}

function escapeCssForInlineStyle(code) {
  return code
    .replace(/<\/style/gi, '<\\/style')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, '');
}

function wrapJsWithAcorn(code, targetLineLength = 300) {
  const breakPositions = [];
  let lastBreak = 0;
  for (const tok of acorn.tokenizer(code, { ecmaVersion: 2020 })) {
    if (tok.end - lastBreak >= targetLineLength) {
      if (tok.type.label === ';' || tok.type.label === ',') {
        breakPositions.push(tok.end);
        lastBreak = tok.end;
      }
    }
  }
  let out = '';
  let prev = 0;
  for (const pos of breakPositions) {
    out += code.slice(prev, pos) + '\n';
    prev = pos;
  }
  out += code.slice(prev);
  // Prove the wrapped output parses cleanly as valid ES2020 JavaScript
  acorn.parse(out, { ecmaVersion: 2020 });
  return out;
}

function wrapCssSafely(code, targetLineLength = 300) {
  let out = '';
  let lineLen = 0;
  let inQuote = '';
  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    out += ch;
    lineLen++;
    if (inQuote) {
      if (ch === '\\') {
        if (i + 1 < code.length) {
          out += code[++i];
          lineLen++;
        }
      } else if (ch === inQuote) {
        inQuote = '';
      }
    } else if (ch === '"' || ch === "'") {
      inQuote = ch;
    } else if (ch === '}' && lineLen >= targetLineLength) {
      out += '\n';
      lineLen = 0;
    }
  }
  return out;
}

async function exportSingleHtml() {
  fs.rmSync(tmpOutDir, { recursive: true, force: true });

  await build({
    configFile: false,
    mode: 'production',
    root: rootDir,
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': rootDir,
      },
    },
    build: {
      outDir: tmpOutDir,
      emptyOutDir: true,
      target: 'es2020',
      minify: 'esbuild',
      cssMinify: 'esbuild',
      cssCodeSplit: false,
      assetsInlineLimit: 1024 * 1024,
      rollupOptions: {
        input: path.resolve(rootDir, 'src/main.tsx'),
        output: {
          format: 'iife',
          name: 'BrothersAppBundle',
          inlineDynamicImports: true,
          entryFileNames: 'bundle.js',
          assetFileNames: 'bundle[extname]',
        },
      },
    },
  });

  const jsPath = path.resolve(tmpOutDir, 'bundle.js');
  const cssPath = path.resolve(tmpOutDir, 'bundle.css');

  const rawJs = fs.readFileSync(jsPath, 'utf8');
  const minJsResult = await esbuild.transform(rawJs, {
    loader: 'js',
    minify: true,
    target: 'es2019',
    legalComments: 'none',
  });
  const jsCode = wrapJsWithAcorn(escapeJsForInlineScript(minJsResult.code), 300);

  let cssCode = '';
  if (fs.existsSync(cssPath)) {
    const rawCss = fs.readFileSync(cssPath, 'utf8');
    const minCssResult = await esbuild.transform(rawCss, {
      loader: 'css',
      minify: true,
    });
    cssCode = wrapCssSafely(escapeCssForInlineStyle(minCssResult.code), 300);
  }

  let inlineEmblemSrc = '';
  try {
    const inlineAssetsText = fs.readFileSync(
      path.resolve(rootDir, 'src/utils/inlineAssets.ts'),
      'utf8'
    );
    const match = inlineAssetsText.match(
      /export const INLINE_BRAND_EMBLEM = joinAssetChunks\(\[([\s\S]*?)\]\);/
    );
    if (match) {
      const parts = Array.from(match[1].matchAll(/"([^"]*)"/g)).map((m) => m[1]);
      inlineEmblemSrc = parts.join('');
    }
  } catch {
    inlineEmblemSrc = '';
  }

  const splashLogoImgTag = inlineEmblemSrc
    ? `<img class="bs-logo-img" src="${inlineEmblemSrc}" alt="BROTHERS logo" referrerpolicy="no-referrer" decoding="sync" onerror="this.style.display='none'" />`
    : '';

  const html = `<!doctype html>
<html lang="bn">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <title>brothers</title>
    <meta name="description" content="brothers — বন্ধুদের সাথে যুক্ত থাকার আধুনিক, পরিষ্কার নীল-সাদা সোশ্যাল মিডিয়া অ্যাপ।" />
    <meta property="og:title" content="brothers" />
    <meta property="og:description" content="brothers — বন্ধুদের সাথে যুক্ত থাকার আধুনিক, পরিষ্কার নীল-সাদা সোশ্যাল মিডিয়া অ্যাপ।" />
    <meta property="og:type" content="website" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="theme-color" content="#020617" />
    <script>
      window.__brothersSplashStartedAt = Date.now();
      try {
        if (localStorage.getItem('brothers_theme') === 'dark') {
          document.documentElement.classList.add('dark');
        }
      } catch {}
    </script>
    <style id="brothers-boot-splash-style">
      @keyframes bs-distant { 0% { opacity: 0; transform: scale(0.16); } 55% { opacity: 1; transform: scale(1.12); } 100% { opacity: 0.88; transform: scale(1); } }
      @keyframes bs-horizon { 0% { opacity: 0; transform: scaleX(0.06); } 38% { opacity: 0.95; transform: scaleX(1.06); } 100% { opacity: 0; transform: scaleX(1.35); } }
      @keyframes bs-core { 0% { opacity: 0; transform: scale(0.35); } 50% { opacity: 0.95; transform: scale(1.08); } 100% { opacity: 0.78; transform: scale(1); } }
      @keyframes bs-logo-3d { 0% { opacity: 0; transform: translate3d(0, 28px, -240px) rotateX(22deg) rotateY(-10deg) scale(0.54); } 68% { opacity: 1; transform: translate3d(0, -4px, 18px) rotateX(-2.5deg) rotateY(2deg) scale(1.035); } 100% { opacity: 1; transform: translate3d(0, 0, 0) rotateX(0deg) rotateY(0deg) scale(1); } }
      @keyframes bs-ring { 0% { opacity: 0; transform: scale(0.72); } 32% { opacity: 0.72; transform: scale(1.02); } 100% { opacity: 0; transform: scale(1.56); } }
      @keyframes bs-sweep { 0% { opacity: 0; transform: translate3d(-175%, 0, 0) skewX(-22deg); } 20% { opacity: 1; } 80% { opacity: 1; } 100% { opacity: 0; transform: translate3d(215%, 0, 0) skewX(-22deg); } }
      @keyframes bs-particle { 0% { opacity: 0; transform: translate3d(0, 0, 0) scale(0.3); } 24% { opacity: 0.95; } 80% { opacity: 0.65; } 100% { opacity: 0; transform: translate3d(var(--tx, 0px), var(--ty, -60px), 0) scale(var(--s, 1)); } }
      @keyframes bs-letter { 0% { opacity: 0; transform: translate3d(0, 16px, -40px) scale(0.88); } 100% { opacity: 1; transform: translate3d(0, 0, 0) scale(1); } }
      @keyframes bs-divider { 0% { opacity: 0; transform: scaleX(0); } 100% { opacity: 0.9; transform: scaleX(1); } }
      @keyframes bs-tagline { 0% { opacity: 0; transform: translate3d(0, 10px, 0); } 100% { opacity: 0.88; transform: translate3d(0, 0, 0); } }
      #brothers-boot-splash {
        position: fixed; inset: 0; z-index: 9999; display: flex; flex-direction: column;
        align-items: center; justify-content: center; padding: 24px; overflow: hidden;
        user-select: none; -webkit-user-select: none;
        background: radial-gradient(ellipse at 50% 44%, #06132d 0%, #020817 50%, #01030b 100%);
        font-family: 'Plus Jakarta Sans', 'Hind Siliguri', system-ui, -apple-system, sans-serif;
        transition: opacity 520ms cubic-bezier(0.22, 1, 0.36, 1), transform 520ms cubic-bezier(0.22, 1, 0.36, 1);
      }
      #brothers-boot-splash.is-exiting { opacity: 0; transform: scale(1.045); pointer-events: none; }
      #brothers-boot-splash .bs-distant-glow { position: absolute; left: 50%; top: 46%; width: 520px; height: 520px; margin-left: -260px; margin-top: -260px; border-radius: 9999px; pointer-events: none; will-change: transform, opacity; background: radial-gradient(circle, rgba(56, 189, 248, 0.34) 0%, rgba(37, 99, 235, 0.38) 32%, rgba(29, 78, 216, 0.14) 60%, transparent 78%); animation: bs-distant 1450ms cubic-bezier(0.16, 1, 0.3, 1) both; }
      #brothers-boot-splash .bs-horizon { position: absolute; left: 50%; top: 46%; width: 340px; max-width: 82vw; height: 2px; transform-origin: center; margin-left: -170px; pointer-events: none; will-change: transform, opacity; background: linear-gradient(90deg, transparent 0%, rgba(56, 189, 248, 0.85) 32%, rgba(255, 255, 255, 0.95) 50%, rgba(56, 189, 248, 0.85) 68%, transparent 100%); animation: bs-horizon 1100ms cubic-bezier(0.16, 1, 0.3, 1) 120ms both; }
      #brothers-boot-splash .bs-particles { position: absolute; inset: 0; overflow: hidden; pointer-events: none; }
      #brothers-boot-splash .bs-particle { position: absolute; border-radius: 9999px; background: radial-gradient(circle, #ffffff 0%, #60a5fa 48%, rgba(37, 99, 235, 0) 76%); will-change: transform, opacity; animation-name: bs-particle; animation-timing-function: cubic-bezier(0.16, 1, 0.3, 1); animation-fill-mode: both; }
      #brothers-boot-splash .bs-center { position: relative; display: flex; flex-direction: column; align-items: center; text-align: center; }
      #brothers-boot-splash .bs-logo-stage { position: relative; display: flex; align-items: center; justify-content: center; perspective: 1100px; transform-style: preserve-3d; }
      #brothers-boot-splash .bs-core-glow { position: absolute; inset: -34px; border-radius: 9999px; pointer-events: none; will-change: transform, opacity; background: radial-gradient(circle, rgba(59, 130, 246, 0.56) 0%, rgba(37, 99, 235, 0.22) 48%, transparent 72%); animation: bs-core 1600ms cubic-bezier(0.16, 1, 0.3, 1) 140ms both; }
      #brothers-boot-splash .bs-ring-1 { position: absolute; inset: -14px; border-radius: 34px; border: 1.5px solid rgba(96, 165, 250, 0.65); pointer-events: none; will-change: transform, opacity; animation: bs-ring 1550ms cubic-bezier(0.16, 1, 0.3, 1) 340ms both; }
      #brothers-boot-splash .bs-ring-2 { position: absolute; inset: -24px; border-radius: 42px; border: 1px solid rgba(56, 189, 248, 0.42); pointer-events: none; will-change: transform, opacity; animation: bs-ring 1750ms cubic-bezier(0.16, 1, 0.3, 1) 560ms both; }
      #brothers-boot-splash .bs-logo-card { position: relative; width: 96px; height: 96px; padding: 5px; border-radius: 28px; background: linear-gradient(145deg, rgba(96, 165, 250, 0.58) 0%, rgba(15, 23, 42, 0.96) 55%, rgba(56, 189, 248, 0.48) 100%); box-shadow: 0 24px 60px -12px rgba(37, 99, 235, 0.68), 0 0 32px rgba(56, 189, 248, 0.26), inset 0 1px 1px rgba(255, 255, 255, 0.35); display: flex; align-items: center; justify-content: center; will-change: transform, opacity; animation: bs-logo-3d 980ms cubic-bezier(0.16, 1, 0.3, 1) 200ms both; }
      @media (min-width: 640px) { #brothers-boot-splash .bs-logo-card { width: 112px; height: 112px; } }
      #brothers-boot-splash .bs-logo-inner { position: relative; width: 100%; height: 100%; border-radius: 23px; overflow: hidden; background: linear-gradient(135deg, #2563eb, #1e40af); display: flex; align-items: center; justify-content: center; }
      #brothers-boot-splash .bs-logo-fallback { font-size: 36px; font-weight: 800; color: #ffffff; line-height: 1; }
      #brothers-boot-splash .bs-logo-img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; display: block; }
      #brothers-boot-splash .bs-light-sweep { position: absolute; inset: -20% 0; width: 65%; pointer-events: none; background: linear-gradient(105deg, transparent 0%, rgba(147, 197, 253, 0.14) 34%, rgba(255, 255, 255, 0.72) 50%, rgba(56, 189, 248, 0.24) 66%, transparent 100%); will-change: transform, opacity; animation: bs-sweep 840ms cubic-bezier(0.22, 1, 0.36, 1) 660ms both; }
      #brothers-boot-splash .bs-title { margin: 32px 0 0; padding-left: 0.22em; font-size: 30px; line-height: 1.15; font-weight: 800; letter-spacing: 0.22em; color: #f8fafc; text-shadow: 0 0 26px rgba(59, 130, 246, 0.68), 0 2px 12px rgba(29, 78, 216, 0.48); }
      @media (min-width: 640px) { #brothers-boot-splash .bs-title { font-size: 36px; } }
      #brothers-boot-splash .bs-letter { display: inline-block; will-change: transform, opacity; animation: bs-letter 520ms cubic-bezier(0.16, 1, 0.3, 1) both; }
      #brothers-boot-splash .bs-divider { width: 118px; height: 2px; margin-top: 14px; border-radius: 9999px; background: linear-gradient(90deg, transparent 0%, #38bdf8 35%, #60a5fa 65%, transparent 100%); will-change: transform, opacity; animation: bs-divider 560ms cubic-bezier(0.16, 1, 0.3, 1) 1140ms both; }
      #brothers-boot-splash .bs-tagline { margin: 12px 0 0; font-size: 12px; line-height: 1.4; font-weight: 600; letter-spacing: 0.14em; text-transform: uppercase; color: rgba(191, 219, 254, 0.88); will-change: transform, opacity; animation: bs-tagline 560ms cubic-bezier(0.16, 1, 0.3, 1) 1280ms both; }
      @media (min-width: 640px) { #brothers-boot-splash .bs-tagline { font-size: 13px; } }
      @media (prefers-reduced-motion: reduce) {
        #brothers-boot-splash, #brothers-boot-splash * { animation-duration: 0.01ms !important; animation-delay: 0ms !important; transition-duration: 0.01ms !important; }
      }
    </style>
    <style>
${cssCode}
    </style>
  </head>
  <body class="bg-[#F4F7FB] dark:bg-slate-950 text-slate-900 antialiased selection:bg-blue-100 selection:text-blue-900">
    <div id="brothers-boot-splash" role="status" aria-label="BROTHERS" style="background:#020617;">
      <div class="bs-distant-glow" aria-hidden="true"></div>
      <div class="bs-horizon" aria-hidden="true"></div>
      <div class="bs-particles" aria-hidden="true">
        <span class="bs-particle" style="left:46%;top:46%;width:5px;height:5px;animation-delay:180ms;animation-duration:1750ms;--tx:-54px;--ty:-72px;--s:1.15;"></span>
        <span class="bs-particle" style="left:54%;top:46%;width:4px;height:4px;animation-delay:240ms;animation-duration:1650ms;--tx:62px;--ty:-68px;--s:1;"></span>
        <span class="bs-particle" style="left:43%;top:50%;width:6px;height:6px;animation-delay:300ms;animation-duration:1850ms;--tx:-88px;--ty:-24px;--s:1.25;"></span>
        <span class="bs-particle" style="left:57%;top:50%;width:5px;height:5px;animation-delay:220ms;animation-duration:1700ms;--tx:86px;--ty:-18px;--s:1.1;"></span>
        <span class="bs-particle" style="left:45%;top:55%;width:4px;height:4px;animation-delay:360ms;animation-duration:1800ms;--tx:-64px;--ty:64px;--s:0.95;"></span>
        <span class="bs-particle" style="left:55%;top:54%;width:6px;height:6px;animation-delay:280ms;animation-duration:1750ms;--tx:68px;--ty:58px;--s:1.2;"></span>
        <span class="bs-particle" style="left:50%;top:42%;width:6px;height:6px;animation-delay:160ms;animation-duration:1900ms;--tx:0px;--ty:-94px;--s:1.3;"></span>
        <span class="bs-particle" style="left:42%;top:52%;width:4px;height:4px;animation-delay:420ms;animation-duration:1650ms;--tx:-104px;--ty:22px;--s:0.9;"></span>
        <span class="bs-particle" style="left:58%;top:52%;width:5px;height:5px;animation-delay:380ms;animation-duration:1700ms;--tx:102px;--ty:26px;--s:1.05;"></span>
        <span class="bs-particle" style="left:48%;top:44%;width:3px;height:3px;animation-delay:460ms;animation-duration:1600ms;--tx:-34px;--ty:-92px;--s:0.85;"></span>
        <span class="bs-particle" style="left:52%;top:44%;width:4px;height:4px;animation-delay:500ms;animation-duration:1650ms;--tx:38px;--ty:-90px;--s:0.95;"></span>
        <span class="bs-particle" style="left:48%;top:57%;width:4px;height:4px;animation-delay:440ms;animation-duration:1700ms;--tx:-26px;--ty:84px;--s:0.9;"></span>
        <span class="bs-particle" style="left:52%;top:57%;width:4px;height:4px;animation-delay:340ms;animation-duration:1750ms;--tx:30px;--ty:82px;--s:1;"></span>
        <span class="bs-particle" style="left:50%;top:58%;width:5px;height:5px;animation-delay:260ms;animation-duration:1800ms;--tx:0px;--ty:96px;--s:1.1;"></span>
      </div>
      <div class="bs-center">
        <div class="bs-logo-stage">
          <div class="bs-core-glow" aria-hidden="true"></div>
          <div class="bs-ring-1" aria-hidden="true"></div>
          <div class="bs-ring-2" aria-hidden="true"></div>
          <div class="bs-logo-card">
            <div class="bs-logo-inner">
              <span class="bs-logo-fallback" aria-hidden="true">B</span>
              ${splashLogoImgTag}
              <div class="bs-light-sweep" aria-hidden="true"></div>
            </div>
          </div>
        </div>
        <h1 class="bs-title" aria-label="BROTHERS">
          <span class="bs-letter" style="animation-delay:820ms">B</span><span class="bs-letter" style="animation-delay:875ms">R</span><span class="bs-letter" style="animation-delay:930ms">O</span><span class="bs-letter" style="animation-delay:985ms">T</span><span class="bs-letter" style="animation-delay:1040ms">H</span><span class="bs-letter" style="animation-delay:1095ms">E</span><span class="bs-letter" style="animation-delay:1150ms">R</span><span class="bs-letter" style="animation-delay:1205ms">S</span>
        </h1>
        <div class="bs-divider" aria-hidden="true"></div>
        <p class="bs-tagline">Connect. Share. Stay Together.</p>
      </div>
    </div>
    <script>
      window.setTimeout(function () {
        var el = document.getElementById('brothers-boot-splash');
        if (el && el.parentNode && !window.__brothersSplashHandledByApp) {
          window.__brothersStartupDone = true;
          el.classList.add('is-exiting');
          window.setTimeout(function () {
            if (el && el.parentNode) el.parentNode.removeChild(el);
          }, 540);
        }
      }, 3600);
    </script>
    <div id="root">
      <div id="brothers-boot-error-wrap" style="display:none;min-height:100vh;align-items:center;justify-content:center;padding:24px;background:#F4F7FB;font-family:system-ui,sans-serif;text-align:center;">
        <div>
          <p style="margin:0;font-size:24px;font-weight:800;color:#2563EB;letter-spacing:-0.02em;">brothers</p>
          <p id="brothers-boot-status" style="margin:8px 0 0;font-size:13px;color:#dc2626;"></p>
          <noscript>
            <p style="margin:12px 0 0;font-size:13px;color:#dc2626;">অ্যাপটি চালাতে ব্রাউজারে JavaScript চালু করুন।</p>
          </noscript>
        </div>
      </div>
    </div>
    <script>
window.__brothersPreBootErr = '';
window.addEventListener('error', function (ev) {
  if (!window.__brothersAppMounted && !window.__brothersPreBootErr) {
    window.__brothersPreBootErr = (ev && (ev.message || (ev.error && ev.error.message))) || 'Script error';
  }
});
window.addEventListener('unhandledrejection', function (ev) {
  if (!window.__brothersAppMounted && !window.__brothersPreBootErr) {
    var r = ev && ev.reason;
    window.__brothersPreBootErr = (r && r.message) ? r.message : String(r || 'Promise error');
  }
});
    </script>
    <script>
${jsCode}
    </script>
    <script>
(function () {
  function showBootFailure(reason) {
    var splash = document.getElementById('brothers-boot-splash');
    if (splash && splash.parentNode) {
      splash.parentNode.removeChild(splash);
    }
    var wrap = document.getElementById('brothers-boot-error-wrap');
    if (wrap) wrap.style.display = 'flex';
    var el = document.getElementById('brothers-boot-status');
    if (!el) return;
    el.style.color = '#dc2626';
    el.textContent = reason;
  }
  if (!window.__brothersBundleExecuted) {
    showBootFailure(
      window.__brothersPreBootErr
        ? 'ত্রুটি: ' + window.__brothersPreBootErr
        : 'অ্যাপের সম্পূর্ণ কোড লোড হয়নি (পেস্ট অসম্পূর্ণ হতে পারে)।'
    );
    return;
  }
  window.setTimeout(function () {
    if (!window.__brothersAppMounted) {
      showBootFailure(
        window.__brothersPreBootErr
          ? 'ত্রুটি: ' + window.__brothersPreBootErr
          : 'অ্যাপ চালু হতে সময় লাগছে। পেজটি রিলোড করুন।'
      );
    }
  }, 5000);
})();
    </script>
  </body>
</html>
`;

  const controlMatches = html.match(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g);
  if (controlMatches) {
    throw new Error(`Found ${controlMatches.length} forbidden control characters in generated HTML.`);
  }

  fs.mkdirSync(path.resolve(rootDir, 'dist'), { recursive: true });
  const outHtmlPath = path.resolve(rootDir, 'dist', 'brothers-standalone.html');
  fs.writeFileSync(outHtmlPath, html, 'utf8');
  fs.rmSync(tmpOutDir, { recursive: true, force: true });

  const stats = fs.statSync(outHtmlPath);
  const lines = html.split('\n');
  const maxLineLen = lines.reduce((m, l) => Math.max(m, l.length), 0);
  console.log(
    `Generated standalone index.html (${Math.round(stats.size / 1024)} KB, ${lines.length} lines, max line ${maxLineLen} chars)`
  );
}

exportSingleHtml().catch((err) => {
  console.error('Failed to export single index.html:', err);
  process.exit(1);
});
