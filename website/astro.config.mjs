import { defineConfig } from 'astro/config';
import react from '@astrojs/react';

export default defineConfig({
  site: 'https://william-lebert.github.io',
  base: process.env.SITE_BASE || '/piezocatalysis-LCA-modeling-skill',
  output: 'static',
  prefetch: false,
  trailingSlash: 'always',
  devToolbar: { enabled: false },
  integrations: [react()],
});
