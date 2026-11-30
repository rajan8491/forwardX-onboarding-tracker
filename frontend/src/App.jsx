import { useMemo, useState } from 'react'
import SignIn from './features/auth/SignIn'
import SignUp from './features/auth/SignUp'
import CustomerWorkspace from './features/customer/CustomerWorkspace'
import ReviewerWorkspace from './features/reviewer/ReviewerWorkspace'
import { createApi } from './shared/api'

const publicApi = createApi()

export default function App() {
  const [account, setAccount] = useState({ session: null, expired: false })
  const [showSignup, setShowSignup] = useState(false)
  const { session, expired } = account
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
                <strong>{session.user.role === 'REVIEWER' ? 'Reviewer' : 'Customer'}</strong>
                <span>{session.user.email}</span>
              </div>
              <button className="button button-secondary" onClick={() => setAccount({ session: null, expired: false })}>Sign out</button>
            </div>
          )}
        </div>
      </header>
      <main id="workspace" tabIndex={-1} className={session ? 'workspace' : 'workspace login-workspace'}>
        {!session && (showSignup
          ? <SignUp api={publicApi} onSignUp={openSession} onShowSignIn={() => setShowSignup(false)} />
          : <SignIn api={publicApi} sessionExpired={expired} onSignIn={openSession} onShowSignup={() => setShowSignup(true)} />)}
        {session?.user.role === 'CUSTOMER' && <CustomerWorkspace api={api} />}
        {session?.user.role === 'REVIEWER' && <ReviewerWorkspace api={api} />}
      </main>
    </div>
  )
}
