import * as Sentry from '@sentry/react'
import type { ExhaustiveDataCollection } from '@sentry/react'

// Error reporting only: no performance tracing, no session replay, nothing that identifies the user.
// Off when VITE_SENTRY_DSN is empty (local development).
export function initMonitoring(): void {
  const dsn = import.meta.env.VITE_SENTRY_DSN
  if (!dsn) return

  Sentry.init({
    dsn,
    environment: import.meta.env.VITE_APP_ENV || import.meta.env.MODE,
    // Collect nothing about the person or their requests. `satisfies` makes the build fail if a
    // Sentry update adds a new data category, so each one is a deliberate decision.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false, // Supabase query strings can contain ids and filter values
      graphQL: { document: false, variables: false },
      genAI: { inputs: false, outputs: false },
      mcp: { inputs: false, outputs: false },
      databaseQueryData: false,
      queues: false,
      stackFrameVariables: false, // local variables could hold health data
      frameContextLines: 5,
    } satisfies ExhaustiveDataCollection,
    beforeSend(event) {
      // Belt and braces: never send who the user is, or request headers/cookies
      delete event.user
      if (event.request) {
        delete event.request.cookies
        delete event.request.headers
      }
      return event
    },
    beforeBreadcrumb(crumb) {
      // Console output and typed input can contain personal or health data; keep clicks and navigation only
      if (crumb.category === 'console' || crumb.category === 'ui.input') return null
      return crumb
    },
  })

  // For the Step 0 check: open the app with ?sentry-test to send one test error
  if (new URLSearchParams(window.location.search).has('sentry-test')) {
    setTimeout(() => {
      throw new Error('Sentry test error from TwentyKilo (safe to ignore)')
    }, 0)
  }
}

// Links a problem report to the error behind it
export const lastErrorId = (): string | undefined => Sentry.lastEventId()

export const ErrorBoundary = Sentry.ErrorBoundary
