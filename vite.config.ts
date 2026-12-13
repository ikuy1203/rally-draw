import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const REACT_VENDOR_PACKAGES = [
  'react/',
  'react-dom/',
  'react-router/',
  'scheduler/',
  'zustand/',
];

const UI_VENDOR_PACKAGES = [
  '@radix-ui/',
  'lucide-react/',
  'qrcode.react/',
  'clsx/',
  'tailwind-merge/',
];

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeManifestIcons: false,
      manifest: {
        id: '/',
        name: 'Rally Draw',
        short_name: 'RallyDraw',
        description:
          'バドミントン・ラケットスポーツ向け公平対戦表＆コート進行管理アプリ',
        lang: 'ja',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        theme_color: '#0f5132',
        background_color: '#f6f8f6',
        icons: [
          {
            src: '/pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: '/pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/pwa-maskable-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg}'],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'google-fonts-stylesheets',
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
              cacheName: 'google-fonts-webfonts',
              expiration: {
                maxEntries: 30,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, '/');

          if (!normalized.includes('/node_modules/')) {
            return undefined;
          }

          const pkgPath = normalized.split('/node_modules/').pop() ?? '';

          if (REACT_VENDOR_PACKAGES.some((pkg) => pkgPath.startsWith(pkg))) {
            return 'vendor-react';
          }

          if (UI_VENDOR_PACKAGES.some((pkg) => pkgPath.startsWith(pkg))) {
            return 'vendor-ui';
          }

          return undefined;
        },
      },
    },
  },
});
