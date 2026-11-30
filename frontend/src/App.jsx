import { useMemo, useState } from 'react'
import SignIn from './features/auth/SignIn'
import SignUp from './features/auth/SignUp'
import CustomerWorkspace from './features/customer/CustomerWorkspace'
import ReviewerWorkspace from './features/reviewer/ReviewerWorkspace'
import { createApi } from './shared/api'
import { PageTitle } from './shared/ui'

const publicApi = createApi()

export default function App() {
  const [account, setAccount] = useState({ session: null, expired: false })
  const [portal, setPortal] = useState(null)
  const [showSignup, setShowSignup] = useState(false)
  const { session, expired } = account
  function choosePortal(role) {
    setPortal(role)
    setShowSignup(false)
    setAccount({ session: null, expired: false })
  }

  function openSession(next) {
    setShowSignup(false)
    setAccount({ session: next, expired: false })
  }
  const token = session?.accessToken
  const api = useMemo(() => createApi(token, () => {
    setAccount((current) => current.session?.accessToken === token
      ? { session: null, expired: true }
      : current)
  }), [token])

  return (
    <div className="app-shell">
      <a className="skip-link" href="#workspace">Skip to workspace</a>
      <header className="site-header">
        <div className="site-header-inner">
          <div className="brand">
            <span className="brand-mark" aria-hidden="true">O</span>
            <div>
              <strong>OnboardIQ</strong>
              <span>ForwardX</span>
            </div>
          </div>
          {session && (
            <div className="account">
              <div className="account-details">
                <strong>{session.user.role === 'REVIEWER' ? 'Employer reviewer' : 'Customer'}</strong>
                <span>{session.user.email}</span>
              </div>
              <button className="button button-secondary" onClick={() => choosePortal(null)}>Sign out</button>
            </div>
          )}
        </div>
      </header>
      <main id="workspace" tabIndex={-1} className={session ? 'workspace' : 'workspace login-workspace'}>
        {!session && !portal && (
          <section className="panel sign-in stack" aria-labelledby="portal-title">
            <div id="portal-title"><PageTitle>Welcome to OnboardIQ</PageTitle></div>
            <p className="muted">Choose how you want to continue.</p>
            <button type="button" className="button button-primary" onClick={() => choosePortal('CUSTOMER')}>Customer</button>
            <button type="button" className="button button-secondary" onClick={() => choosePortal('REVIEWER')}>Employer</button>
          </section>
        )}
        {!session && portal && (showSignup
          ? <SignUp role={portal} api={publicApi} onSignUp={openSession} onShowSignIn={() => setShowSignup(false)} />
          : <SignIn key={portal} role={portal} api={publicApi} sessionExpired={expired} onSignIn={openSession}
              onShowSignup={() => setShowSignup(true)}
              onBack={() => choosePortal(null)} />)}
        {session?.user.role === 'CUSTOMER' && <CustomerWorkspace api={api} />}
        {session?.user.role === 'REVIEWER' && <ReviewerWorkspace api={api} />}
      </main>
    </div>
  )
}
