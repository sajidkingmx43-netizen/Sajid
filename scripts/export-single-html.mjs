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
    <meta name="theme-color" content="#2563EB" />
    <style>
${cssCode}
    </style>
  </head>
  <body class="bg-[#F4F7FB] text-slate-900 antialiased selection:bg-blue-100 selection:text-blue-900">
    <div id="root">
      <div style="min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:#F4F7FB;font-family:system-ui,sans-serif;text-align:center;">
        <div>
          <p style="margin:0;font-size:24px;font-weight:800;color:#2563EB;letter-spacing:-0.02em;">brothers</p>
          <p id="brothers-boot-status" style="margin:8px 0 0;font-size:13px;color:#64748b;">অ্যাপ লোড হচ্ছে...</p>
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

  const outHtmlPath = path.resolve(rootDir, 'index.html');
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
