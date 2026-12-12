import axios from 'axios'

/** Axios adapter boundary. Selection affects new requests only; never retries requests. */
export function createApiTransport() {
  let selected = null
  const installed = new WeakSet()

  return {
    get name() {
      return selected?.name || 'http'
    },
    use(transport) {
      if (
        !transport ||
        typeof transport.name !== 'string' ||
        !transport.name.trim() ||
        transport.name === 'http' ||
        typeof transport.request !== 'function'
      ) {
        throw new TypeError(
          'Transport requires a non-http name and an Axios adapter request function'
        )
      }
      selected = { name: transport.name, request: transport.request.bind(transport) }
    },
    useHttp() {
      selected = null
    },
    install(client) {
      if (installed.has(client)) return client
      // Preserve each instance's adapter selection, including injected test adapters.
      const httpAdapter = client.defaults.adapter
      client.defaults.adapter = (config) => {
        const transport = selected
        if (!transport) return axios.getAdapter(httpAdapter)(config)
        // Custom transports implement the Axios adapter contract (timeout/cancellation,
        // progress and raw response). Keep status validation common to all transports.
        return Promise.resolve()
          .then(() => transport.request(config))
          .then((response) => {
            response.config = config
            const validate = config.validateStatus
            if (response.status && validate && !validate(response.status)) {
              throw new axios.AxiosError(
                `Request failed with status code ${response.status}`,
                response.status >= 500
                  ? axios.AxiosError.ERR_BAD_RESPONSE
                  : axios.AxiosError.ERR_BAD_REQUEST,
                config,
                response.request,
                response
              )
            }
            return response
          })
      }
      installed.add(client)
      return client
    },
  }
}

// One controller per module graph. No global browser hooks or persisted remote mode.
export const apiTransport = createApiTransport()
export const installApiTransport = (client) => apiTransport.install(client)
