import { useRef, useState } from 'react'
import { Message, PageTitle } from '../../shared/ui'

export default function SignIn({ api, onSignIn, onShowSignup, sessionExpired }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const signingIn = useRef(false)

  async function submit(event) {
    event.preventDefault()
    if (signingIn.current) return

    const fields = new FormData(event.currentTarget)
    signingIn.current = true
    setBusy(true)
    setError(null)
    try {
      const session = await api.login({
        email: fields.get('email').trim(),
        password: fields.get('password'),
      })
      if (typeof session.accessToken !== 'string' || !session.accessToken || !session.user?.email ||
          !['CUSTOMER', 'REVIEWER'].includes(session.user.role)) {
        throw new Error('This account could not open an onboarding workspace.')
      }
      onSignIn(session)
    } catch (failure) {
      setError(failure)
    } finally {
      signingIn.current = false
      setBusy(false)
    }
  }

  return (
    <section className="panel sign-in stack" aria-labelledby="sign-in-title">
      <div className="stack compact" id="sign-in-title">
        <PageTitle>Sign in to OnboardIQ</PageTitle>
      </div>
      {sessionExpired && <Message error>Your session expired. Sign in again to continue.</Message>}
      {error && <Message error requestId={error.requestId}>{error.message}</Message>}
      <form className="stack" onSubmit={submit}>
        <div className="field">
          <label htmlFor="sign-in-email">Email address</label>
          <input id="sign-in-email" name="email" type="email" autoComplete="username" required />
        </div>
        <div className="field">
          <label htmlFor="sign-in-password">Password</label>
          <input id="sign-in-password" name="password" type="password" autoComplete="current-password" required />
        </div>
        <button type="submit" className="button button-primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
      <button type="button" className="button button-secondary" disabled={busy} onClick={onShowSignup}>Create an account</button>
    </section>
  )
}
