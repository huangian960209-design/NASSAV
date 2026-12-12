export interface ShutdownApplication {
  relaunch(): void
  releaseSingleInstanceLock(): void
  exit(code: number): void
}

export interface ShutdownController {
  readonly started: boolean
  requestQuit(stopServices: () => Promise<void>): void
  requestRestart(stopServices: () => Promise<void>): void
}

export function createShutdownController(application: ShutdownApplication): ShutdownController {
  let started = false
  let relaunchOnExit = false

  return {
    get started() {
      return started
    },
    requestQuit(stopServices: () => Promise<void>): void {
      if (started) {
        return
      }
      started = true
      void stopServices()
        .catch(() => undefined)
        .finally(() => {
          if (relaunchOnExit) {
            application.releaseSingleInstanceLock()
          }
          application.exit(0)
        })
    },
    requestRestart(stopServices: () => Promise<void>): void {
      if (started) {
        return
      }
      relaunchOnExit = true
      application.relaunch()
      this.requestQuit(stopServices)
    },
  }
}
