import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://landscape.huxulm.dev',
  i18n: {
    defaultLocale: 'en',
    locales: ['en', 'zh'],
  },
});
