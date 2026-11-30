import { useEffect, useState } from 'react'

export default function App() {
  const [customers, setCustomers] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()

    async function loadCustomers() {
      try {
        const response = await fetch('/api/customers', {
          signal: controller.signal,
        })

        if (!response.ok) {
          throw new Error(`Request failed (${response.status})`)
        }

        setCustomers(await response.json())
      } catch (error) {
        if (error.name !== 'AbortError') {
          setError(`Could not load customers. ${error.message}`)
        }
      }
    }

    loadCustomers()
    return () => controller.abort()
  }, [])

  return (
    <main className="min-h-screen bg-slate-950 px-6 py-12 text-white">
      <section className="mx-auto max-w-2xl">
        <h1 className="text-3xl font-bold">ForwardX Onboarding Tracker</h1>

        {error && <p role="alert" className="mt-4 text-red-300">{error}</p>}
        {!error && customers === null && <p className="mt-4">Loading customers…</p>}
        {customers?.length === 0 && <p className="mt-4">No customers yet.</p>}

        <ul className="mt-6 space-y-3">
          {customers?.map((customer) => (
            <li
              key={customer.id}
              className="flex flex-wrap justify-between gap-2 rounded-lg bg-slate-800 p-4"
            >
              <span>{customer.name}</span>
              <span className="text-cyan-300">{customer.status}</span>
            </li>
          ))}
        </ul>
      </section>
    </main>
  )
}