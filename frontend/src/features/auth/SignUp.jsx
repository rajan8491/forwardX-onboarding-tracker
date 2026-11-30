import { useRef, useState } from 'react'
import { Message, PageTitle } from '../../shared/ui'

export default function SignUp({ api, onSignUp, onShowSignIn, role }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const submitting = useRef(false)
  const employer = role === 'REVIEWER'

  async function submit(event) {
    event.preventDefault()
    if (submitting.current) return

    const fields = new FormData(event.currentTarget)
    const password = fields.get('password')
    if (password !== fields.get('confirmPassword')) {
      setError(new Error('Passwords do not match.'))
      return
    }
    if (Array.from(password).length < 10 || new TextEncoder().encode(password).length > 72) {
      setError(new Error('Use at least 10 characters and at most 72 UTF-8 bytes.'))
      return
    }

    submitting.current = true
    setBusy(true)
    setError(null)
    try {
      const credentials = { email: fields.get('email').trim(), password }
      const session = employer
        ? await api.registerEmployer(credentials)
        : await api.register(credentials)
      if (typeof session.accessToken !== 'string' || !session.accessToken ||
          !session.user?.email || session.user.role !== role) {
        throw new Error('This account could not open an onboarding workspace.')
      }
      onSignUp(session)
    } catch (failure) {
      setError(failure)
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }

  return (
    <section className="panel sign-in stack" aria-labelledby="sign-up-title">
      <div id="sign-up-title"><PageTitle>{employer ? 'Create an employer account' : 'Create a customer account'}</PageTitle></div>
      {error && <Message error requestId={error.requestId}>{error.message}</Message>}
      <form className="stack" onSubmit={submit}>
        <div className="field">
          <label htmlFor="sign-up-email">Email address</label>
          <input id="sign-up-email" name="email" type="email" autoComplete="username" maxLength={254} required />
        </div>
        <div className="field">
          <label htmlFor="sign-up-password">Password</label>
          <input id="sign-up-password" name="password" type="password" autoComplete="new-password"
            aria-describedby="sign-up-password-help" required />
          <small id="sign-up-password-help" className="muted">Use at least 10 characters.</small>
        </div>
        <div className="field">
          <label htmlFor="sign-up-confirm">Confirm password</label>
          <input id="sign-up-confirm" name="confirmPassword" type="password" autoComplete="new-password" required />
        </div>
        <button type="submit" className="button button-primary" disabled={busy}>{busy ? 'Creating account…' : 'Create account'}</button>
      </form>
      <button type="button" className="button button-secondary" disabled={busy} onClick={onShowSignIn}>Back to sign in</button>
    </section>
  )
}
