import path from 'node:path';
import babel from '@rolldown/plugin-babel';
import tailwindcss from '@tailwindcss/vite';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { loadVercelPreviewHeaders } from './scripts/vercel-headers.ts';

const REACT_VENDOR_PATTERN =
  /[/\\]node_modules[/\\](?:react|react-dom|react-router|scheduler|zustand)[/\\]/;

const UI_VENDOR_PATTERN =
  /[/\\]node_modules[/\\](?:@radix-ui|lucide-react|qrcode\.react|clsx|tailwind-merge)[/\\]/;

export default defineConfig({
  preview: {
    headers: loadVercelPreviewHeaders(),
  },
  plugins: [
    react(),
    babel({
      presets: [reactCompilerPreset()],
    }),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeManifestIcons: false,
      manifest: {
        name: 'Rally Draw',
        short_name: 'RallyDraw',
        description:
          'バドミントン・ラケットスポーツ向け公平対戦表＆コート進行管理アプリ',
        lang: 'ja',
        display: 'standalone',
        theme_color: '#0f5132',
        background_color: '#f6f8f6',
        icons: [
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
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
                maxEntries: 200,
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
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'vendor-react',
              test: REACT_VENDOR_PATTERN,
              priority: 20,
            },
            {
              name: 'vendor-ui',
              test: UI_VENDOR_PATTERN,
              priority: 10,
            },
          ],
        },
      },
    },
  },
});
