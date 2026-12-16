import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

/**
 * SpendSense v2 - Offline Security & CSP Plugin
 * Injects a strict Content-Security-Policy meta tag into index.html
 * to guarantee that no external network requests (CDNs, tracking, telemetry, external fonts)
 * can ever be initiated from the WebView/browser.
 */
function offlineCspPlugin(): Plugin {
  return {
    name: 'vite-plugin-offline-csp',
    transformIndexHtml(html: string) {
      // If CSP meta tag already exists, don't re-inject
      if (html.includes('http-equiv="Content-Security-Policy"')) {
        return html;
      }
      const csp = [
        "default-src 'self' blob: data: capacitor:",
        "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "connect-src 'self' blob: data: capacitor: http://localhost:* ws://localhost:*",
        "font-src 'self' data:",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join('; ');

      return html.replace(
        '<meta charset="UTF-8" />',
        `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`
      );
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const isDebug = mode === 'development' || process.env.DEV_BUILD === '1' || process.env.NODE_ENV === 'development';
  return {
    plugins: [react(), offlineCspPlugin()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    define: isDebug
      ? {
          'import.meta.env.DEV': true,
        }
      : {},
    esbuild: {
      // Drop console and debugger in production builds to prevent sensitive data leakage
      drop: (!isDebug && process.env.NODE_ENV === 'production') ? ['console', 'debugger'] : [],
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/framer-motion')) return 'vendor-motion';
            if (id.includes('src/ui/icons')) return 'vendor-icons';
            if (id.includes('node_modules/sql.js') || id.includes('@capacitor-community/sqlite')) return 'vendor-db';
          },
        },
      },
    },
    server: {
      port: 3000,
    },
  };
});

