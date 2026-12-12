const base = '/nassav/api/photos'

async function request(path = '', { method = 'GET', body, signal } = {}) {
  const headers = {}
  if (method !== 'GET') {
    const token = document.cookie.match(/(?:^|; )csrftoken=([^;]*)/)
    if (token) headers['X-CSRFToken'] = decodeURIComponent(token[1])
  }
  if (body && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(body)
  }
  const response = await fetch(base + path, {
    method,
    body,
    headers,
    signal,
    credentials: 'same-origin',
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.message || data.detail || `請求失敗 (${response.status})`)
  return data
}

export const photoApi = {
  list: (params, signal) => request(`?${new URLSearchParams(params)}`, { signal }),
  upload: (file) => {
    const body = new FormData()
    body.append('file', file)
    return request('', { method: 'POST', body })
  },
  update: (id, body) => request(`/${id}`, { method: 'PATCH', body }),
  remove: (id, deleteSource = false) =>
    request(`/${id}${deleteSource ? '?delete_source=true' : ''}`, { method: 'DELETE' }),
  viewed: (id) => request(`/${id}/viewed`, { method: 'POST' }),
  scan: () => request('/scan', { method: 'POST' }),
}
