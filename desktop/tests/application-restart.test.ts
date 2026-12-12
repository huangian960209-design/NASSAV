import assert from 'node:assert/strict'
import test from 'node:test'
import { createShutdownController } from '../src/main/application-restart.js'

test('quit waits for services to stop and does not relaunch', async () => {
  const events: string[] = []
  let finishStop: () => void = () => undefined
  const controller = createShutdownController({
    relaunch() {
      events.push('relaunch')
    },
    releaseSingleInstanceLock() {
      events.push('release')
    },
    exit() {
      events.push('exit')
    },
  })

  controller.requestQuit(
    () =>
      new Promise<void>((resolve) => {
        finishStop = () => {
          events.push('stop')
          resolve()
        }
      })
  )
  await Promise.resolve()
  assert.deepEqual(events, [])
  assert.equal(controller.started, true)

  finishStop()
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(events, ['stop', 'exit'])
})

test('restart stops services before releasing the instance lock and exiting', async () => {
  const events: string[] = []
  let finishStop: () => void = () => undefined
  const controller = createShutdownController({
    relaunch() {
      events.push('relaunch')
    },
    releaseSingleInstanceLock() {
      events.push('release')
    },
    exit() {
      events.push('exit')
    },
  })

  controller.requestRestart(
    () =>
      new Promise<void>((resolve) => {
        finishStop = () => {
          events.push('stop')
          resolve()
        }
      })
  )
  controller.requestRestart(() => {
    events.push('second-stop')
    return Promise.resolve()
  })
  await Promise.resolve()
  assert.deepEqual(events, ['relaunch'])

  finishStop()
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(events, ['relaunch', 'stop', 'release', 'exit'])
})

test('restart still exits when stopping services fails', async () => {
  const events: string[] = []
  const controller = createShutdownController({
    relaunch() {
      events.push('relaunch')
    },
    releaseSingleInstanceLock() {
      events.push('release')
    },
    exit() {
      events.push('exit')
    },
  })

  controller.requestRestart(() => Promise.reject(new Error('stop failed')))
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(events, ['relaunch', 'release', 'exit'])
})
