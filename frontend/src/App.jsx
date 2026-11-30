import { useEffect,useState } from 'react'
import { send } from './api.js'
import { validateDetails,validateFirstStep } from './signup-validation.js'

const EMPTY_DETAILS={fullName:'',dateOfBirth:'',address:''}
const statusLabels={
  DRAFT:'Submitted',ANALYZING:'Checking your details',READY_FOR_REVIEW:'Ready for employee review',
  CORRECTION_REQUIRED:'Correction requested',MANUAL_REVIEW:'Under manual review',APPROVED:'Approved',REJECTED:'Declined',
}

export default function App() {
  const [screen,setScreen]=useState('entry')
  const [mode,setMode]=useState('register')
  const [step,setStep]=useState(1)
  const [username,setUsername]=useState('')
  const [password,setPassword]=useState('')
  const [confirmPassword,setConfirmPassword]=useState('')
  const [details,setDetails]=useState(EMPTY_DETAILS)
  const [file,setFile]=useState(null)
  const [errors,setErrors]=useState({})
  const [notice,setNotice]=useState('')
  const [busy,setBusy]=useState(false)
  const [loginRole,setLoginRole]=useState('CUSTOMER')
  const [session,setSession]=useState(null)
  const [application,setApplication]=useState(null)
  const [analysisError,setAnalysisError]=useState('')
  const [reviewItems,setReviewItems]=useState([])
  const [selectedReview,setSelectedReview]=useState(null)
  const [correction,setCorrection]=useState({field:'dateOfBirth',reason:''})

  function clearErrors() { setErrors({});setNotice('') }
  function enterRegister() { setMode('register');setScreen('entry');setStep(1);clearErrors() }
  function enterLogin(role='CUSTOMER') { setMode('login');setLoginRole(role);setScreen('entry');clearErrors() }

  async function runAnalysis(token,app) {
    setAnalysisError('')
    try {
      const result=await send(`/applications/${app.id}/analyze`,{token,body:{version:app.version}})
      setApplication(result.application)
      return result.application
    } catch (error) {
      setApplication(app)
      setAnalysisError(error.message || 'Verification could not start. Retry when the service is available.')
      return null
    }
  }

  async function openCustomer(token,user,preferredApplication) {
    setSession({token,user})
    try {
      let current=preferredApplication
      if (!current) {
        const result=await send('/applications',{token})
        current=result.items?.[0] || null
      }
      setApplication(current)
      if (current) setDetails({fullName:current.full_name,dateOfBirth:current.date_of_birth,address:current.address})
      setScreen('customer')
      setMode('register')
      setPassword('');setConfirmPassword('')
      if (current && ['DRAFT','CORRECTION_REQUIRED'].includes(current.status)) {
        void runAnalysis(token,current)
      }
    } catch (error) {
      setScreen('customer')
      setNotice(`Signed in, but the application could not be loaded: ${error.message}`)
    }
  }

  async function continueSignup(event) {
    event.preventDefault();clearErrors()
    const found=validateFirstStep({username,password,confirmPassword})
    if (Object.keys(found).length) { setErrors(found);return }
    setStep(2)
  }

  async function register(event) {
    event.preventDefault();clearErrors()
    const found=validateDetails({...details,file})
    if (Object.keys(found).length) { setErrors(found);return }
    setBusy(true)
    const form=new FormData()
    form.append('username',username.trim())
    form.append('password',password)
    form.append('fullName',details.fullName.trim())
    form.append('dateOfBirth',details.dateOfBirth)
    form.append('address',details.address.trim())
    form.append('file',file)
    try {
      const result=await send('/auth/register',{formData:form})
      setPassword('');setConfirmPassword('');setNotice('Application submitted')
      setSession({token:result.accessToken,user:result.user})
      setApplication(result.application)
      setScreen('customer')
      void runAnalysis(result.accessToken,result.application)
    } catch (error) {
      if (error.fields && Object.keys(error.fields).length) setErrors(error.fields)
      else setNotice(error.message)
    } finally { setBusy(false) }
  }

  async function login(event) {
    event.preventDefault();clearErrors();setBusy(true)
    try {
      const result=await send('/auth/login',{body:{username:username.trim(),password}})
      if (result.user.role!==loginRole) {
        setNotice(loginRole==='CUSTOMER'?'That account is not a customer login.':'That account is not an employee login.')
        setBusy(false);return
      }
      setPassword('')
      if (result.user.role==='REVIEWER') {
        setSession({token:result.accessToken,user:result.user})
        setScreen('review')
        await loadReview(result.accessToken)
      } else await openCustomer(result.accessToken,result.user)
    } catch (error) { setNotice(error.message) }
    finally { setBusy(false) }
  }

  async function loadReview(token=session?.token) {
    if (!token) return
    try {
      const result=await send('/review/applications',{token})
      setReviewItems(result.items)
      if (selectedReview) {
        const latest=await send(`/review/applications/${selectedReview.id}`,{token})
        setSelectedReview(latest.application)
      }
    } catch (error) { setNotice(error.message) }
  }

  useEffect(()=>{
    if (screen!=='customer'||!session?.token||!application?.id) return undefined
    let active=true
    const refresh=async()=>{
      try {
        const current=await send(`/applications/${application.id}`,{token:session.token})
        if (active) setApplication(current.application)
      } catch { /* Keep the current view available during brief network outages. */ }
    }
    const timer=window.setInterval(refresh,5000)
    return ()=>{active=false;window.clearInterval(timer)}
  },[screen,session?.token,application?.id])

  async function selectReview(id) {
    setNotice('')
    try {
      const result=await send(`/review/applications/${id}`,{token:session.token})
      setSelectedReview(result.application)
      setCorrection({field:'dateOfBirth',reason:''})
    } catch (error) { setNotice(error.message) }
  }

  async function reviewDecision(action) {
    if (!selectedReview) return
    clearErrors();setBusy(true)
    try {
      await send(`/review/applications/${selectedReview.id}/decision`,{
        token:session.token,body:{version:selectedReview.version,action,reason:correction.reason.trim(),field:correction.field},
      })
      setNotice(action==='APPROVE'?'Application approved.':'Correction request sent to the customer.')
      await loadReview(session.token)
    } catch (error) { setNotice(error.message) }
    finally { setBusy(false) }
  }

  async function saveCorrection(event) {
    event.preventDefault();clearErrors()
    const found=validateDetails({...details,file:file || new File(['existing document'],'existing.txt',{type:'text/plain'})})
    if (!file) delete found.file
    if (Object.keys(found).length) { setErrors(found);return }
    if (!application || !session) return
    setBusy(true)
    const form=new FormData()
    form.append('version',String(application.version))
    form.append('fullName',details.fullName)
    form.append('dateOfBirth',details.dateOfBirth)
    form.append('address',details.address)
    if (file) form.append('file',file)
    try {
      const saved=await send(`/applications/${application.id}`,{method:'PATCH',token:session.token,formData:form})
      setApplication(saved.application);setFile(null)
      await runAnalysis(session.token,saved.application)
    } catch (error) {
      if (error.fields) setErrors(error.fields)
      else setNotice(error.message)
    } finally { setBusy(false) }
  }

  function logout() {
    setSession(null);setApplication(null);setSelectedReview(null);setReviewItems([])
    setUsername('');setPassword('');setConfirmPassword('');setDetails(EMPTY_DETAILS);setFile(null)
    setScreen('entry');setMode('login');setLoginRole('CUSTOMER');clearErrors()
  }

  return <div className="app-shell">
    <header className="topbar">
      <a className="brand" href="#home" onClick={(event)=>{event.preventDefault();if(session) logout();else enterRegister()}}>
        <span className="brand-mark">O</span><span>onboard<span className="brand-light">IQ</span></span>
      </a>
      <div className="topbar-right">
        <span className="mode-chip"><i /> Demo mode</span>
        {session ? <><span className="user-chip">{session.user.username || session.user.email}</span><button className="text-button" onClick={logout}>Log out</button></> : <span className="support-note">Secure digital onboarding</span>}
      </div>
    </header>

    {screen==='entry' && <main className="entry-layout">
      <section className="story-panel">
        <div className="eyebrow"><span className="eyebrow-line" /> ONBOARDING, MADE CLEAR</div>
        <h1>Your next step,<br /><em>made simple.</em></h1>
        <p className="story-copy">Create your account and share a supporting document. We’ll keep you updated at every step.</p>
        <div className="story-card">
          <div className="story-icon">↗</div>
          <div><strong>Built around your time</strong><span>Pick up where you left off and track your application in one place.</span></div>
        </div>
        <div className="story-footer"><span>01</span><span className="story-footer-line" /><span>02</span><span>Account</span><span>Details</span></div>
      </section>

      <section className="form-panel">
        <div className="form-heading">
          <span className="section-kicker">{mode==='register'?'GET STARTED':'WELCOME BACK'}</span>
          <h2>{mode==='register'?(step===1?'Create your login':'Personal details'):'Log in'}</h2>
          <p>{mode==='register'?(step===1?'Your login keeps your application safe.':'Tell us a little about yourself.'):'Access your application and the latest update.'}</p>
        </div>
        {mode==='register' && <div className="step-track" aria-label={`Step ${step} of 2`}><div className={step>=1?'step-active':''}><b>1</b><span>Login</span></div><i className={step===2?'step-line-active':''}/><div className={step===2?'step-active':''}><b>2</b><span>Details</span></div></div>}
        {notice && <div className="notice" role="alert">{notice}</div>}
        {mode==='login' ? <form className="form-stack" onSubmit={login}>
          <div className="role-switch" aria-label="Choose sign in type">
            <button type="button" className={loginRole==='CUSTOMER'?'selected':''} onClick={()=>setLoginRole('CUSTOMER')}>Customer</button>
            <button type="button" className={loginRole==='REVIEWER'?'selected':''} onClick={()=>setLoginRole('REVIEWER')}>Employee</button>
          </div>
          <label>Username or email<input autoComplete="username" value={username} onChange={(e)=>setUsername(e.target.value)} placeholder="Your username" required /></label>
          <label>Password<input type="password" autoComplete="current-password" value={password} onChange={(e)=>setPassword(e.target.value)} placeholder="Your password" required /></label>
          <button className="primary-button" disabled={busy}>{busy?'Signing in…':'Log in'} <span>→</span></button>
          <p className="switch-copy">New to OnboardIQ? <button type="button" className="inline-link" onClick={enterRegister}>Create an account</button></p>
          {loginRole==='REVIEWER' && <p className="demo-credential">Demo reviewer: <b>demo.reviewer</b> / <b>ReviewerDemo!234</b></p>}
        </form> : step===1 ? <form className="form-stack" onSubmit={continueSignup}>
          <label>Username<input autoComplete="username" value={username} onChange={(e)=>setUsername(e.target.value)} placeholder="Choose a username" aria-invalid={!!errors.username} />{errors.username&&<small className="field-error">{errors.username}</small>}</label>
          <label>Password<input type="password" autoComplete="new-password" value={password} onChange={(e)=>setPassword(e.target.value)} placeholder="At least 10 characters" aria-invalid={!!errors.password} />{errors.password&&<small className="field-error">{errors.password}</small>}</label>
          <label>Confirm password<input type="password" autoComplete="new-password" value={confirmPassword} onChange={(e)=>setConfirmPassword(e.target.value)} placeholder="Re-enter your password" aria-invalid={!!errors.confirmPassword} />{errors.confirmPassword&&<small className="field-error">{errors.confirmPassword}</small>}</label>
          {errors.form&&<small className="field-error">{errors.form}</small>}
          <button className="primary-button">Continue <span>→</span></button>
          <p className="switch-copy">Already registered? <button type="button" className="inline-link" onClick={()=>enterLogin('CUSTOMER')}>Log in</button></p>
        </form> : <form className="form-stack" onSubmit={register}>
          <label>Full name<input autoComplete="name" value={details.fullName} onChange={(e)=>setDetails({...details,fullName:e.target.value})} placeholder="As shown on your document" aria-invalid={!!errors.fullName} />{errors.fullName&&<small className="field-error">{errors.fullName}</small>}</label>
          <label>Date of birth<input type="date" autoComplete="bday" value={details.dateOfBirth} onChange={(e)=>setDetails({...details,dateOfBirth:e.target.value})} aria-invalid={!!errors.dateOfBirth} />{errors.dateOfBirth&&<small className="field-error">{errors.dateOfBirth}</small>}</label>
          <label>Address<textarea autoComplete="street-address" value={details.address} onChange={(e)=>setDetails({...details,address:e.target.value})} placeholder="House number, street, city" rows="2" aria-invalid={!!errors.address}/>{errors.address&&<small className="field-error">{errors.address}</small>}</label>
          <label className="upload-label">Supporting document <span className="format-pill">TXT only</span>
            <span className={`upload-box ${file?'has-file':''}`}><span className="upload-symbol">{file?'✓':'↑'}</span><span><b>{file?file.name:'Choose a document'}</b><small>UTF-8 .txt · up to 2 MiB · max 20,000 characters</small></span><input type="file" accept=".txt,text/plain" onChange={(e)=>setFile(e.target.files?.[0]||null)} /></span>
            <small className="upload-sample">Synthetic sample: <a href="/sample-supporting-document.txt" download>download example TXT</a></small>
            {errors.file&&<small className="field-error">{errors.file}</small>}
          </label>
          {errors.form&&<small className="field-error">{errors.form}</small>}
          <div className="form-actions"><button type="button" className="secondary-button" disabled={busy} onClick={()=>{setStep(1);clearErrors()}}>← Back</button><button className="primary-button" disabled={busy}>{busy?'Submitting…':'Submit application'} <span>→</span></button></div>
          <p className="privacy-copy">Your password stays in this browser until submission. Confirmation is never sent.</p>
        </form>}
      </section>
    </main>}

    {screen==='customer' && <main className="dashboard-wrap">
      <div className="dashboard-heading"><div><span className="section-kicker">CUSTOMER PORTAL</span><h1>Good to see you, {application?.full_name?.split(' ')[0] || session?.user.username}.</h1><p>Your application, all in one place.</p></div><span className={`status-badge ${application?.status==='APPROVED'?'status-success':''}`}>{statusLabels[application?.status] || 'Application submitted'}</span></div>
      {notice && <div className="notice" role="status">{notice}</div>}
      {!application ? <section className="empty-card"><h2>No application found</h2><p>Start a new registration to submit your details.</p><button className="primary-button" onClick={enterRegister}>Register now →</button></section> : <>
        {application.status!=='APPROVED' && <div className="submitted-banner"><span className="check-mark">✓</span><div><strong>Application submitted</strong><span>We’ll let you know when there’s an update.</span></div><span className="application-number">Application {String(application.id).slice(0,8)}</span></div>}
        {application.status==='APPROVED' && <div className="approved-banner"><span className="check-mark">✓</span><div><strong>Registration successful</strong><span>Your latest application was approved by an employee.</span></div></div>}
        {analysisError && <div className="notice notice-warn" role="alert"><span>{analysisError}</span><button className="inline-link" disabled={busy} onClick={()=>runAnalysis(session.token,application)}>Retry verification</button></div>}
        {application.status==='MANUAL_REVIEW'&&application.issues?.some((issue)=>['AI_UNAVAILABLE','AI_TIMEOUT','AI_MALFORMED_OUTPUT'].includes(issue.code))&&<div className="notice notice-warn" role="alert"><span>Verification had a technical issue. Your application is saved.</span><button className="inline-link" disabled={busy} onClick={()=>runAnalysis(session.token,application)}>Retry verification</button></div>}
        {application.requested_correction && <div className="correction-banner"><div><span className="section-kicker">ACTION NEEDED · {application.requested_correction.field}</span><p>{application.requested_correction.reason}</p></div><span>↗</span></div>}
        <div className="dashboard-grid">
          <section className="detail-card"><div className="card-heading"><div><span className="section-kicker">APPLICATION DETAILS</span><h2>Your information</h2></div><span className="revision-tag">Revision {application.revision}</span></div>
            <div className="detail-row"><span>Full name</span><b>{application.full_name}</b></div><div className="detail-row"><span>Date of birth</span><b>{application.date_of_birth}</b></div><div className="detail-row"><span>Address</span><b>{application.address}</b></div>
            <div className="doc-preview"><div className="doc-icon">TXT</div><div><b>{application.original_name || 'Supporting document'}</b><span>Submitted evidence · preview only</span></div></div>
          </section>
          <section className="detail-card evidence-card"><div className="card-heading"><div><span className="section-kicker">DOCUMENT CHECK</span><h2>What we found</h2></div><span className="mode-label">{application.analysis_mode==='mock'?'Mock check':'Pending'}</span></div>
            {application.extracted_fields ? <div className="extraction-list">{[['fullName','Full name'],['dateOfBirth','Date of birth'],['address','Address']].map(([key,label])=>{const field=application.extracted_fields[key];return <div className="extraction-row" key={key}><span>{label}</span><b>{field?.status==='found'?field.value:`${field?.status || 'pending'}`}</b>{field?.quote&&<small>“{field.quote}” · page {field.page}</small>}</div>})}</div> : <div className="pending-state"><span className="spinner"/><span>{application.status==='ANALYZING'?'Checking your document…':'Your document check will appear here.'}</span></div>}
          </section>
        </div>
        {application.issues?.length>0 && <section className="issues-card"><h3>Next steps</h3>{application.issues.map((issue,index)=><div className="issue-row" key={`${issue.code}-${index}`}><span className="issue-dot"/><div><b>{issue.field || 'Document check'}</b><span>{issue.code.replaceAll('_',' ').toLowerCase()}</span></div></div>)}</section>}
        {['CORRECTION_REQUIRED','MANUAL_REVIEW'].includes(application.status) && <section className="correction-form-card"><div className="card-heading"><div><span className="section-kicker">UPDATE YOUR APPLICATION</span><h2>Make a correction</h2></div></div><form onSubmit={saveCorrection} className="correction-form">
          <div className="details-edit-grid"><label>Full name<input value={details.fullName} onChange={(e)=>setDetails({...details,fullName:e.target.value})}/>{errors.fullName&&<small className="field-error">{errors.fullName}</small>}</label><label>Date of birth<input type="date" value={details.dateOfBirth} onChange={(e)=>setDetails({...details,dateOfBirth:e.target.value})}/>{errors.dateOfBirth&&<small className="field-error">{errors.dateOfBirth}</small>}</label><label className="wide-field">Address<textarea rows="2" value={details.address} onChange={(e)=>setDetails({...details,address:e.target.value})}/>{errors.address&&<small className="field-error">{errors.address}</small>}</label></div>
          <label className="upload-label">Replace TXT document (optional)<span className="upload-box"><span className="upload-symbol">↑</span><span><b>{file?.name || 'Choose a replacement'}</b><small>TXT · up to 2 MiB</small></span><input type="file" accept=".txt,text/plain" onChange={(e)=>setFile(e.target.files?.[0]||null)}/></span>{errors.file&&<small className="field-error">{errors.file}</small>}</label>
          <button className="primary-button" disabled={busy}>{busy?'Saving…':'Save correction & resubmit'} <span>→</span></button>
        </form></section>}
        <p className="dashboard-footnote">A reviewer makes the final decision. No account is activated automatically.</p>
      </>}
    </main>}

    {screen==='review' && <main className="dashboard-wrap reviewer-wrap">
      <div className="dashboard-heading"><div><span className="section-kicker">EMPLOYEE REVIEW</span><h1>Application queue</h1><p>Review evidence and make a reasoned decision.</p></div><button className="secondary-button" onClick={()=>loadReview()}>Refresh queue ↻</button></div>
      {notice&&<div className="notice" role="status">{notice}</div>}
      <div className="review-layout"><aside className="queue-card"><span className="section-kicker">CASES · {reviewItems.length}</span>{reviewItems.length===0?<p className="muted-copy">No applications to review yet.</p>:reviewItems.map((item)=><button className={`queue-item ${selectedReview?.id===item.id?'queue-selected':''}`} key={item.id} onClick={()=>selectReview(item.id)}><span className="queue-avatar">{item.full_name?.slice(0,1)}</span><span><b>{item.full_name}</b><small>{item.username} · rev {item.revision}</small></span><span className="queue-status">{statusLabels[item.status]||item.status}</span></button>)}</aside>
        <section className="review-detail">{!selectedReview?<div className="pending-state">Select a case to inspect its evidence.</div>:<><div className="card-heading"><div><span className="section-kicker">CASE · {String(selectedReview.id).slice(0,8)}</span><h2>{selectedReview.full_name}</h2></div><span className="status-badge">{statusLabels[selectedReview.status]}</span></div>
          <div className="detail-row"><span>Customer username</span><b>{selectedReview.username}</b></div><div className="detail-row"><span>Date of birth</span><b>{selectedReview.date_of_birth}</b></div><div className="detail-row"><span>Address</span><b>{selectedReview.address}</b></div>
          <div className="review-evidence"><h3>Declared and extracted details</h3>{selectedReview.extracted_fields?Object.entries(selectedReview.extracted_fields).map(([field,value])=><div className="review-field" key={field}><b>{field}</b><span>{value.status==='found'?value.value:value.status}</span>{value.quote&&<small>“{value.quote}” · page {value.page}</small>}</div>):<p className="muted-copy">No extraction yet. Current status: {selectedReview.status}.</p>}</div>
          {selectedReview.issues?.length>0&&<div className="review-issues">{selectedReview.issues.map((issue,index)=><p key={index}><b>{issue.code}</b> · {issue.field||'document'}{issue.evidence?.quote&&<> · “{issue.evidence.quote}”</>}</p>)}</div>}
          {selectedReview.page_text?.length>0&&<div className="review-evidence"><h3>Supporting document · {selectedReview.original_name || 'TXT'}</h3>{selectedReview.page_text.map((page)=><pre className="document-text" key={page.page}>{page.text}</pre>)}</div>}
          {selectedReview.status!=='APPROVED'&&selectedReview.status!=='REJECTED'&&<><div className="decision-form"><label>Correction field<select value={correction.field} onChange={(e)=>setCorrection({...correction,field:e.target.value})}><option value="fullName">Full name</option><option value="dateOfBirth">Date of birth</option><option value="address">Address</option></select></label><label>Decision reason / correction request<textarea rows="3" value={correction.reason} onChange={(e)=>setCorrection({...correction,reason:e.target.value})} placeholder="Describe the exact action the customer should take"/></label></div><div className="decision-actions"><button className="secondary-button" disabled={busy||correction.reason.trim().length<5} onClick={()=>reviewDecision('REQUEST_CORRECTION')}>Request correction</button><button className="primary-button" disabled={busy||selectedReview.status!=='READY_FOR_REVIEW'||selectedReview.issues?.some((issue)=>issue.blocking)} onClick={()=>reviewDecision('APPROVE')}>Approve application →</button></div></>}
          {selectedReview.status==='APPROVED'&&<div className="approved-banner"><span className="check-mark">✓</span><div><strong>Registration successful</strong><span>Approved on the current revision.</span></div></div>}
        </>}</section></div>
    </main>}

    <footer className="site-footer"><span>ONBOARDIQ <i>·</i> CUSTOMER ONBOARDING</span><span>Secure, clear, and always in your hands.</span></footer>
  </div>
}
