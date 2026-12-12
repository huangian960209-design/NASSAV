import { init, setUser } from './sentry'
import {
  captureConsoleIntegration,
  init as sentryInit,
  setUser as sentrySetUser,
} from '@sentry/browser'

jest.mock('@sentry/browser', () => ({
  init: jest.fn(),
  captureConsoleIntegration: jest.fn(),
  consoleLoggingIntegration: jest.fn(),
  defaultStackParser: jest.fn(),
  makeFetchTransport: jest.fn(),
  setUser: jest.fn(),
}))

const originalDsn = process.env.SENTRY_DSN
afterEach(() => {
  if (originalDsn === undefined)
    Reflect.deleteProperty(process.env, 'SENTRY_DSN')
  else process.env.SENTRY_DSN = originalDsn
  jest.clearAllMocks()
})

it.each([
  undefined,
  '',
  'undefined',
  'sentry-dsn-url',
  'https://example.com/123',
])('does not start monitoring for unconfigured DSN %s', async dsn => {
  if (dsn === undefined) Reflect.deleteProperty(process.env, 'SENTRY_DSN')
  else process.env.SENTRY_DSN = dsn
  const provider = jest.fn()
  init({ providers: { user: provider } })
  setUser({ clientId: 'local' })
  expect(sentryInit).not.toHaveBeenCalled()
  expect(captureConsoleIntegration).not.toHaveBeenCalled()
  expect(provider).not.toHaveBeenCalled()
  expect(sentrySetUser).not.toHaveBeenCalled()
})

it('keeps monitoring available when an upstream DSN is configured', () => {
  process.env.SENTRY_DSN = 'https://public@example.com/123'
  init()
  expect(sentryInit).toHaveBeenCalledWith(
    expect.objectContaining({ dsn: process.env.SENTRY_DSN })
  )
})
