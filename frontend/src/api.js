export class ApiError extends Error {
  constructor(status,payload) {
    super(payload?.error?.message || `Request failed (${status})`)
    this.status=status
    this.code=payload?.error?.code
    this.fields=payload?.error?.fields || {}
  }
}

export async function api(path,{token,body,formData,signal}={}) {
  const headers={Accept:'application/json'}
  if (token) headers.Authorization=`Bearer ${token}`
  if (formData) body=formData
  else if (body !== undefined) {
    headers['Content-Type']='application/json'
    body=JSON.stringify(body)
  }
  const response=await fetch(`/api/v1${path}`,{method:body === undefined ? 'GET' : 'POST',headers,body,signal})
  const contentType=response.headers.get('content-type') || ''
  if (!contentType.includes('application/json')) throw new ApiError(response.status,{error:{message:'The server did not return JSON. Check the Vite API proxy and Express port.'}})
  const payload=await response.json()
  if (!response.ok) throw new ApiError(response.status,payload)
  return payload
}

export async function send(path,{method='POST',token,body,formData}={}) {
  const headers={Accept:'application/json'}
  if (token) headers.Authorization=`Bearer ${token}`
  if (!formData && body !== undefined) headers['Content-Type']='application/json'
  const response=await fetch(`/api/v1${path}`,{
    method,headers,body:formData || (body === undefined ? undefined:JSON.stringify(body)),
  })
  const contentType=response.headers.get('content-type') || ''
  if (!contentType.includes('application/json')) throw new ApiError(response.status,{error:{message:'The server did not return JSON. Check the Vite API proxy and Express port.'}})
  const payload=await response.json()
  if (!response.ok) throw new ApiError(response.status,payload)
  return payload
}
