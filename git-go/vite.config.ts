import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 3000,
    strictPort: true,
    // Host preview diberikan lewat env saat menjalankan dev server, bukan ditulis ke file.
    allowedHosts: process.env.VITE_ALLOWED_HOST
      ? process.env.VITE_ALLOWED_HOST.split(',').map((host) => host.trim())
      : undefined,
  },
});
