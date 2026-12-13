import type { NativeStackManager } from './native-stack-manager.js'
import { prepareRuntime, saveDesktopConfig } from './runtime-config.js'
import type { DesktopConfig, RuntimePaths, StartupProgress } from './types.js'

type ProgressHandler = (progress: StartupProgress) => void

export class ServiceManager {
  private shouldStopStack = false

  constructor(
    private readonly stack: NativeStackManager,
    private readonly paths: RuntimePaths,
    private readonly appVersion: string,
    private readonly onProgress: ProgressHandler
  ) {}

  async start(
    config: DesktopConfig,
    operatorPassword?: string,
    options?: { persistConfig?: boolean }
  ): Promise<void> {
    try {
      this.progress('configuration', '正在準備 Nyxia 執行環境…')
      await prepareRuntime(this.paths, config, this.appVersion)
      this.complete('configuration', '執行環境已準備完成')

      this.progress('runtime', '正在檢查內嵌執行環境…')
      await this.stack.assertRuntimeReady()
      this.complete('runtime', '內嵌執行環境已就緒')

      this.progress('port', '正在檢查本機服務連接埠…')
      await this.stack.assertPortsAvailable()
      await this.stack.validateConfiguration()
      this.complete('port', '服務設定與連接埠可用')

      this.progress('build', '正在啟動 Redis、Byparr、API 與 Workers…')
      this.shouldStopStack = true
      await this.stack.start(config)
      this.complete('build', '原生背景服務已啟動')

      this.progress('health', '正在等待 API、Redis 與 Workers 就緒…')
      await this.stack.waitUntilReady(config.frontendPort)
      this.complete('health', '所有必要服務已就緒')

      if (operatorPassword) {
        this.progress('operator', '正在建立管理員帳號…')
        await this.stack.bootstrapOperator(config.operatorUsername, operatorPassword)
        this.complete('operator', '管理員帳號已建立')
      } else if (config.dataRoot) {
        this.complete('operator', '沿用既有資料庫帳號')
      } else {
        this.complete('operator', '將於首次開啟軟體時設定管理員帳號')
      }

      if (options?.persistConfig) {
        await saveDesktopConfig(this.paths.settingsFile, config)
      }

      this.complete('ready', '正在開啟 Nyxia…')
    } catch (error) {
      this.onProgress({
        stage: 'services',
        message: error instanceof Error ? error.message : String(error),
        state: 'error',
      })
      throw error
    }
  }

  async stop(): Promise<void> {
    if (!this.shouldStopStack) {
      return
    }
    await this.stack.stop()
    this.shouldStopStack = false
  }

  private progress(stage: StartupProgress['stage'], message: string): void {
    this.onProgress({ stage, message, state: 'running' })
  }

  private complete(stage: StartupProgress['stage'], message: string): void {
    this.onProgress({ stage, message, state: 'complete' })
  }
}
