import { defineConfig } from 'astro/config';

// Static output: every page is prerendered, so the site is plain files on Amplify's CDN.
export default defineConfig({
  output: 'static',
  trailingSlash: 'always',
  build: { format: 'directory' },
});
