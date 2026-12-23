import { defineConfig } from 'vite';

// The example data (~850 kB of JSON) is bundled into the page, which trips Vite's size warning.
export default defineConfig({ build: { chunkSizeWarningLimit: 2000 } });
