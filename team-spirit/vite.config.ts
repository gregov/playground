import { defineConfig } from 'vite';

// base './' keeps every asset URL relative, so dist/ can be dropped as-is under any path:
// a GitHub Pages project folder, a Netlify site root, or any plain static server.
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    // Phaser is one large library: keep it in its own long-lived chunk and don't warn about its size.
    chunkSizeWarningLimit: 1600,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [{ name: 'phaser', test: /node_modules[\\/]phaser/ }],
        },
      },
    },
  },
});
