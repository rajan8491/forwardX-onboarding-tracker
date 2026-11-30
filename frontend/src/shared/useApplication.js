import { useCallback, useEffect, useRef, useState } from 'react'

const POLL_INTERVAL = 2500

export function useApplication(api, id) {
  const [snapshot, setSnapshot] = useState({ application: null, error: null })
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState(null)
  const writing = useRef(false)

  const reload = useCallback(async (signal) => {
    try {
      const application = await api.getApplication(id, signal)
      if (!signal?.aborted) setSnapshot({ application, error: null })
      return application
    } catch (error) {
      if (!signal?.aborted) setSnapshot((current) => ({ ...current, error }))
      return null
    }
  }, [api, id])

  useEffect(() => {
    const controller = new AbortController()
    void reload(controller.signal)
    return () => controller.abort()
  }, [reload])

  const { application, error } = snapshot

  useEffect(() => {
    if (application?.status !== 'ANALYZING' || busy || error) return

    const controller = new AbortController()
    let timer = setTimeout(poll, POLL_INTERVAL)

    async function poll() {
      const updated = await reload(controller.signal)
      if (!controller.signal.aborted && updated?.status === 'ANALYZING') {
        timer = setTimeout(poll, POLL_INTERVAL)
      }
    }

    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [application?.status, busy, error, reload])

  async function mutate(operation, successMessage) {
    if (writing.current || error || !Number.isInteger(application?.version)) return false

    writing.current = true
    setBusy(true)
    setNotice(null)
    try {
      await operation(application.version)
      const latest = await reload()
      setNotice({
        text: latest ? successMessage : 'The change was accepted. Refresh to load the latest application.',
      })
      return true
    } catch (failure) {
      if (failure.status === 409) {
        const latest = await reload()
        setNotice({
          error: true,
          text: latest
            ? 'This application changed. Review the refreshed details before trying again.'
            : 'This application changed. Refresh it before trying again.',
        })
      } else {
        setNotice({ error: true, text: failure.message, requestId: failure.requestId })
      }
      return false
    } finally {
      writing.current = false
      setBusy(false)
    }
  }

  return { application, error, busy, notice, reload, mutate }
}
