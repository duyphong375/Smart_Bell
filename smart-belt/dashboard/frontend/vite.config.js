import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, 'src') },
  },
  build: {
    rollupOptions: {
      output: {
        // Thư viện ít thay đổi tách chunk riêng để trình duyệt cache lâu
        manualChunks: {
          react: ['react', 'react-dom', 'react-router-dom'],
          map: ['leaflet', 'react-leaflet'],
          ui: ['@phosphor-icons/react', 'sonner', 'class-variance-authority', 'clsx', 'tailwind-merge'],
          radix: [
            '@radix-ui/react-dialog', '@radix-ui/react-alert-dialog', '@radix-ui/react-dropdown-menu',
            '@radix-ui/react-tooltip', '@radix-ui/react-tabs', '@radix-ui/react-switch',
            '@radix-ui/react-label', '@radix-ui/react-slot', '@radix-ui/react-separator',
          ],
          realtime: ['socket.io-client', 'axios'],
        },
      },
    },
  },
  server: { port: 5173 },
});
