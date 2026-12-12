/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { isProduction } from '#helpers/env'
import type { InitializationOptions, MontiorUser } from '#monitor'
import {
  init as SentryInit,
  captureConsoleIntegration,
  consoleLoggingIntegration,
  defaultStackParser,
  makeFetchTransport,
  setUser as setSentryUser,
} from '@sentry/browser'

const configuredDsn = (): string | undefined => {
  const dsn = process.env.SENTRY_DSN
  if (!dsn) return undefined
  try {
    const url = new URL(dsn)
    return ['https:', 'http:'].includes(url.protocol) &&
      url.username &&
      url.hostname &&
      url.pathname !== '/'
      ? dsn
      : undefined
  } catch {
    return undefined
  }
}

export const init = (options?: InitializationOptions) => {
  const dsn = configuredDsn()
  // Standalone builds do not have an upstream Sentry destination. Do not
  // install console capture or start a transport without a valid DSN.
  if (!dsn) return
  const integrations = [
    captureConsoleIntegration({ levels: ['error'], handled: true }),
  ]

  if (__LOGGING__)
    integrations.push(consoleLoggingIntegration({ levels: ['error'] }))

  SentryInit({
    dsn,
    skipBrowserExtensionCheck: true,
    debug: !isProduction,
    tracesSampleRate: isProduction ? 0.3 : 0.8,
    environment: process.env.NODE_ENV,
    release: __RELEASE_NAME__,
    ignoreErrors: [
      'Failed to fetch',
      'network error',
      'Download canceled by the user',
      'intermediate value',
    ],
    integrations: integrations,
    transport: makeFetchTransport,
    stackParser: defaultStackParser,
    attachStacktrace: true,
    sendClientReports: true,
    enableLogs: __LOGGING__,
    enableMetrics: __METRICS__,
  })

  const userProvider = options?.providers?.user
  if (userProvider) {
    userProvider().then(user => {
      if (user) setSentryUser(user)
    })
  }
}

export const setUser = (user: MontiorUser) => {
  if (configuredDsn()) setSentryUser({ client_id: user.clientId })
}
