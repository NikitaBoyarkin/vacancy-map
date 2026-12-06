/// <reference types="astro/client" />

/**
 * Переменные, которые Astro инлайнит в клиентский бандл. Токен PostHog —
 * публичный project token, но в исходниках его нет: он приходит из `.env`
 * (см. README, раздел «Аналитика»). Без переменных сайт собирается и работает,
 * просто без аналитики.
 */
interface ImportMetaEnv {
  readonly PUBLIC_POSTHOG_KEY?: string;
  readonly PUBLIC_POSTHOG_HOST?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
