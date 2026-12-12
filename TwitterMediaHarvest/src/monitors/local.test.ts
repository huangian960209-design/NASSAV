import { init, setUser } from './local'
import { metrics } from './localTelemetry'
/* eslint-disable no-console */

it('does not intercept or suppress normal errors in the local build', () => {
  const original = console.error
  const provider = jest.fn()
  init({ providers: { user: provider } })
  setUser({ clientId: 'local' })
  if (__METRICS__) {
    metrics.count('download.success', 1)
    metrics.distribution('download.size', 100)
  }
  expect(console.error).toBe(original)
  expect(provider).not.toHaveBeenCalled()
})
