const API_BASE = '/api/v1'

export class ApiError extends Error {
  constructor(status, details) {
    super(details?.message || 'The API request failed (' + status + ').')
    this.status = status
    this.code = details?.code
    this.requestId = details?.requestId
  }
}

export function createApi(accessToken, onUnauthorized) {
  async function request(path, { method = 'GET', body, signal } = {}) {
    const headers = { Accept: 'application/json' }
    if (accessToken) headers.Authorization = 'Bearer ' + accessToken

    const isMultipart = body instanceof FormData
    if (body !== undefined && !isMultipart) headers['Content-Type'] = 'application/json'

    let response
    try {
      response = await fetch(API_BASE + path, {
        method,
        headers,
        body: isMultipart || body === undefined ? body : JSON.stringify(body),
        signal,
        cache: 'no-store',
      })
    } catch (error) {
      if (error.name === 'AbortError') throw error
      throw new Error('The onboarding service could not be reached. Try again.', { cause: error })
    }

    const isJson = response.headers.get('content-type')?.includes('application/json')
    const data = isJson ? await response.json().catch(() => null) : null
    if (!response.ok) {
      if (response.status === 401 && accessToken) onUnauthorized?.()
      throw new ApiError(response.status, data?.error)
    }

    if (data === null) throw new Error('The onboarding service returned an invalid response.')
    return data
  }

  const applicationPath = (id) => '/applications/' + encodeURIComponent(id)
  const reviewPath = '/review/applications'

  function list(path, { status, limit, offset, signal }) {
    const query = new URLSearchParams({ limit, offset })
    if (status) query.set('status', status)
    return request(path + '?' + query, { signal })
  }

  return {
    registerEmployer: (body) => request('/auth/register/employer', { method: 'POST', body }),
    register: (body) => request('/auth/register', { method: 'POST', body }),
    login: (body) => request('/auth/login', { method: 'POST', body }),
    listApplications: (options) => list('/applications', options),
    createApplication: (body) => request('/applications', { method: 'POST', body }),
    getApplication: (id, signal) => request(applicationPath(id), { signal }),
    editApplication: (id, body) => request(applicationPath(id), { method: 'PATCH', body }),
    uploadDocument: (id, version, file) => {
      const body = new FormData()
      body.append('file', file)
      body.append('version', String(version))
      return request(applicationPath(id) + '/document', { method: 'POST', body })
    },
    analyzeApplication: (id, version) => request(applicationPath(id) + '/analyze', {
      method: 'POST',
      body: { version },
    }),
    listReviewApplications: (options) => list(reviewPath, options),
    decideApplication: (id, body) => request(reviewPath + '/' + encodeURIComponent(id) + '/decision', {
      method: 'POST',
      body,
    }),
  }
}
