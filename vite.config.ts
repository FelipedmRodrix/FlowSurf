import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(() => {
  return {
    base: './',
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      rollupOptions: {
        output: {
          entryFileNames: 'assets/app.bundle.js',
          chunkFileNames: 'assets/[name].bundle.js',
          assetFileNames: 'assets/[name].[ext]',
        },
      },
    },
    plugins: [
      {
        name: 'dev-and-build-tsx-entry',
        transformIndexHtml: {
          order: 'pre',
          handler(html: string): string {
            if (html.includes('./assets/app.bundle.js')) {
              return html
                .replace(
                  /<link[^>]*href=["']\.\/assets\/index\.css["'][^>]*>\s*/g,
                  ''
                )
                .replace(
                  /<link[^>]*href=["']\.\/manifest\.json["'][^>]*>\s*/g,
                  ''
                )
                .replace(
                  /<script[^>]*src=["']\.\/assets\/app\.bundle\.js["'][^>]*><\/script>\s*/g,
                  ''
                )
                .replace(
                  '<div id="root"></div>',
                  '<div id="root"></div>\n    <script type="module" src="./src/main.tsx"></script>'
                );
            }
            return html;
          },
        },
      },
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        manifestFilename: 'manifest.json',
        manifest: {
          id: './',
          name: 'FortalSurf — Previsão de Surf Fortaleza',
          short_name: 'FortalSurf',
          description:
            'Previsão de surf e oceanografia exclusiva para as praias de Fortaleza/CE com resumo diário inteligente e modo offline.',
          theme_color: '#061a2e',
          background_color: '#061a2e',
          display: 'standalone',
          orientation: 'portrait-primary',
          start_url: './',
          scope: './',
          lang: 'pt-BR',
          categories: ['weather', 'sports', 'navigation'],
          icons: [
            {
              src: 'pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,jpg,woff,woff2}'],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/.*open-meteo\.com\/.*/i,
              handler: 'NetworkFirst',
              options: {
                cacheName: 'fortalsurf-openmeteo-cache',
                networkTimeoutSeconds: 8,
                expiration: {
                  maxEntries: 60,
                  maxAgeSeconds: 60 * 60 * 24 * 3,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /\/api\/.*/i,
              handler: 'NetworkFirst',
              options: {
                cacheName: 'fortalsurf-api-cache',
                networkTimeoutSeconds: 6,
                expiration: {
                  maxEntries: 30,
                  maxAgeSeconds: 60 * 60 * 24 * 7,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
        },
      }),
      {
        name: 'sync-static-github-pages-bundles',
        apply: 'build',
        enforce: 'post',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const rootDir = __dirname;
          const distDir = path.resolve(rootDir, 'dist');
          const docsDir = path.resolve(rootDir, 'docs');
          const srcAssets = path.resolve(rootDir, 'src/assets');
          const distSrcAssets = path.resolve(distDir, 'src/assets');

          if (!fs.existsSync(distDir)) return;

          // 1. Copy src/assets images into dist/src/assets
          if (fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distSrcAssets, {recursive: true, force: true});
          }

          // 2. Sync dist/assets into root ./assets so GitHub Pages "main / (root)" mode finds ./assets/app.bundle.js & ./assets/index.css
          const distAssetsDir = path.resolve(distDir, 'assets');
          const rootAssetsDir = path.resolve(rootDir, 'assets');
          if (fs.existsSync(distAssetsDir)) {
            fs.cpSync(distAssetsDir, rootAssetsDir, {
              recursive: true,
              force: true,
            });
          }

          // 3. Copy static PWA files and .nojekyll from dist/ to root ./ so root index.html has all icons, manifest, and sw.js
          const rootFilesToSync = [
            'index.html',
            'manifest.json',
            'icon.svg',
            'apple-touch-icon.png',
            'pwa-192x192.png',
            'pwa-512x512.png',
            'pwa-maskable-512x512.png',
            '.nojekyll',
            'sw.js',
          ];
          for (const file of rootFilesToSync) {
            const srcFile = path.resolve(distDir, file);
            const destFile = path.resolve(rootDir, file);
            if (fs.existsSync(srcFile)) {
              fs.cpSync(srcFile, destFile, {force: true});
            }
          }

          // Also copy any workbox-*.js runtime file from dist/ to root ./
          for (const entry of fs.readdirSync(distDir)) {
            if (entry.startsWith('workbox-') && entry.endsWith('.js')) {
              fs.cpSync(
                path.resolve(distDir, entry),
                path.resolve(rootDir, entry),
                {force: true}
              );
            }
          }

          // 4. Sync full dist/ into ./docs so GitHub Pages "main /docs" mode also works out of the box
          fs.cpSync(distDir, docsDir, {recursive: true, force: true});
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      hmr: false,
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
