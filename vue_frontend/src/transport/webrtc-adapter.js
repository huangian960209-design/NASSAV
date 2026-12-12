import axios from 'axios'

export function createWebRtcAdapter(getPeer) {
  return {
    name: 'webrtc',
    async request(config) {
      const controller = new AbortController()
      let timedOut = false
      const cancel = () => controller.abort()
      const timeout = config.timeout || 30000
      const timer = setTimeout(() => {
        timedOut = true
        cancel()
      }, timeout)
      config.signal?.addEventListener('abort', cancel, { once: true })
      config.cancelToken?.subscribe(cancel)
      if (config.signal?.aborted || config.cancelToken?.reason) cancel()
      try {
        if (controller.signal.aborted) throw new axios.CanceledError()
        const path = axios.getUri(config)
        if (!path.startsWith('/nassav/api/') || path.startsWith('//'))
          throw new Error('Only relative library API requests are supported')
        if (config.data != null && typeof config.data !== 'string')
          throw new Error('Remote uploads require a dedicated file transport')
        const headers = {}
        for (const name of ['Accept', 'Content-Type', 'Range', 'If-Range']) {
          const value = config.headers.get(name)
          if (value != null && value !== false) headers[name] = String(value)
        }
        const peer = await new Promise((resolve, reject) => {
          const abort = () => reject(new axios.CanceledError())
          controller.signal.addEventListener('abort', abort, { once: true })
          Promise.resolve()
            .then(() => getPeer(controller.signal))
            .then(resolve, reject)
            .finally(() => controller.signal.removeEventListener('abort', abort))
          if (controller.signal.aborted) abort()
        })
        if (controller.signal.aborted) throw new axios.CanceledError()
        const result = await peer.request(
          {
            path,
            method: (config.method || 'get').toUpperCase(),
            headers,
            body: config.data,
            timeout,
          },
          { signal: controller.signal, timeout }
        )
        const bytes = Uint8Array.from(atob(result.body), (c) => c.charCodeAt(0))
        let data
        if (config.responseType === 'blob')
          data = new Blob([bytes], { type: result.headers['content-type'] || '' })
        else if (config.responseType === 'arraybuffer') data = bytes.buffer
        else data = new TextDecoder().decode(bytes)
        config.onDownloadProgress?.({
          loaded: bytes.length,
          total: bytes.length,
          progress: 1,
          lengthComputable: true,
          bytes: bytes.length,
          download: true,
        })
        return {
          data,
          status: result.status,
          statusText: result.statusText,
          headers: result.headers,
          config,
        }
      } catch (error) {
        if (timedOut)
          throw new axios.AxiosError(`timeout of ${timeout}ms exceeded`, 'ECONNABORTED', config)
        if (controller.signal.aborted) throw new axios.CanceledError('Request cancelled', config)
        throw axios.AxiosError.from(error, 'ERR_NETWORK', config)
      } finally {
        clearTimeout(timer)
        config.signal?.removeEventListener('abort', cancel)
        config.cancelToken?.unsubscribe(cancel)
      }
    },
  }
}
