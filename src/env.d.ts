/// <reference types="vite/client" />

// Every env var the app reads. Keep in sync with .env.example.
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string
  readonly VITE_SUPABASE_PUBLISHABLE_KEY: string
  readonly VITE_SENTRY_DSN?: string
  readonly VITE_APP_ENV?: string
  readonly VITE_PRIVATE_AI?: string
  readonly VITE_VAPID_PUBLIC_KEY?: string
}

// Set by vite.config.ts from package.json
declare const __APP_VERSION__: string

interface ImportMeta {
  readonly env: ImportMetaEnv
}
