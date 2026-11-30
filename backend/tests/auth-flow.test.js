import test,{describe,before,after,beforeEach} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import pg from 'pg'
import bcrypt from 'bcryptjs'
import request from 'supertest'
import '../src/config/env.js'
import {createApp} from '../src/app.js'
import {createMockAdapter} from '../src/modules/analysis/adapters/mock.adapter.js'

const testDatabaseUrl=process.env.TEST_DATABASE_URL
if (testDatabaseUrl) {
  const databaseName=new URL(testDatabaseUrl).pathname.replace(/^\//,'')
  if (databaseName!=='onboardiq_test') throw new Error('Refusing API tests: TEST_DATABASE_URL must point to the dedicated onboardiq_test database.')
  if (!['localhost','127.0.0.1','::1'].includes(new URL(testDatabaseUrl).hostname)) throw new Error('Refusing API tests: onboardiq_test must run on a local PostgreSQL server.')
  if (process.env.DATABASE_URL && new URL(process.env.DATABASE_URL).pathname===new URL(testDatabaseUrl).pathname) throw new Error('The test database must be separate from DATABASE_URL.')
}

describe('PostgreSQL registration and review integration',{skip:!testDatabaseUrl?'Set TEST_DATABASE_URL to a dedicated onboardiq_test database.':false},()=>{
  const {Pool}=pg
  const jwtSecret='test-only-signing-secret-with-at-least-32-characters'
  let pool,app,reviewer
  const sample='Name: Asha Mehta\nDOB: 1994-08-17\nAddress: 24 Lake View Road, Pune'

  before(async()=>{
    pool=new Pool({connectionString:testDatabaseUrl,max:4})
    const migration=await readFile(fileURLToPath(new URL('../db/migrations/001_onboarding.sql',import.meta.url)),'utf8')
    await pool.query(migration)
    app=createApp({pool,jwtSecret,issuer:'onboardiq-test',audience:'onboardiq-test-users',analysisAdapter:createMockAdapter()})
    const hash=await bcrypt.hash('ReviewerTest!234',4)
    const seeded=await pool.query(`INSERT INTO users(username,email,password_hash,role,active)
      VALUES('test.reviewer','test.reviewer@example.test',$1,'REVIEWER',TRUE)
      ON CONFLICT (lower(username)) WHERE username IS NOT NULL DO UPDATE SET password_hash=EXCLUDED.password_hash,active=TRUE
      RETURNING id,username,email,role`,[hash])
    reviewer=seeded.rows[0]
  })

  after(async()=>{if(pool) await pool.end()})

  beforeEach(async()=>{
    await pool.query('TRUNCATE review_decisions,audit_events,analysis_runs,documents,applications,users RESTART IDENTITY CASCADE')
    const hash=await bcrypt.hash('ReviewerTest!234',4)
    const seeded=await pool.query(`INSERT INTO users(username,email,password_hash,role,active)
      VALUES('test.reviewer','test.reviewer@example.test',$1,'REVIEWER',TRUE) RETURNING id,username,email,role`,[hash])
    reviewer=seeded.rows[0]
  })

  async function registerOn(target,{username='asha.mehta',dateOfBirth='1994-08-17',document=sample}={}){
    return request(target).post('/api/v1/auth/register')
      .field('username',username).field('password','Passphrase!234').field('fullName','Asha Mehta')
      .field('dateOfBirth',dateOfBirth).field('address','24 Lake View Road, Pune')
      .attach('file',Buffer.from(document),'supporting.txt')
  }
  const register=(options)=>registerOn(app,options)
  async function login(username,password='Passphrase!234'){
    return request(app).post('/api/v1/auth/login').send({username,password})
  }
  async function reviewerToken(){
    const response=await request(app).post('/api/v1/auth/login').send({email:'test.reviewer@example.test',password:'ReviewerTest!234'})
    assert.equal(response.status,200)
    return response.body.accessToken
  }

  test('signup commits one user, application, evidence, audit event and returns CUSTOMER token',async()=>{
    const response=await register()
    assert.equal(response.status,201)
    assert.ok(response.body.accessToken)
    assert.equal(response.body.user.role,'CUSTOMER')
    assert.equal(response.body.user.username,'asha.mehta')
    assert.equal(response.body.application.status,'DRAFT')
    assert.equal(Number(response.body.application.version),1)
    assert.equal(await pool.query('SELECT count(*)::int AS count FROM documents').then((r)=>r.rows[0].count),1)
    assert.equal(await pool.query('SELECT count(*)::int AS count FROM audit_events').then((r)=>r.rows[0].count),1)
  })

  test('duplicate normalized username returns inline conflict and bad file is rejected before any insert',async()=>{
    assert.equal((await register()).status,201)
    const duplicate=await register({username:' ASHA.MEHTA '})
    assert.equal(duplicate.status,409)
    assert.equal(duplicate.body.error.code,'DUPLICATE_USERNAME')
    const before=await pool.query('SELECT count(*)::int AS count FROM users').then((r)=>r.rows[0].count)
    const badFile=await request(app).post('/api/v1/auth/register').field('username','wrong.file').field('password','Passphrase!234')
      .field('fullName','Asha Mehta').field('dateOfBirth','1994-08-17').field('address','24 Lake View Road, Pune')
      .attach('file',Buffer.from('%PDF'),'evidence.pdf')
    assert.equal(badFile.status,415)
    assert.equal(await pool.query('SELECT count(*)::int AS count FROM users').then((r)=>r.rows[0].count),before)
  })

  test('signup rolls back every write when submission audit insert fails',async()=>{
    await pool.query(`CREATE OR REPLACE FUNCTION fail_signup_audit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.action='APPLICATION_SUBMITTED' THEN RAISE EXCEPTION 'forced test failure'; END IF; RETURN NEW; END $$`)
    await pool.query('CREATE TRIGGER fail_signup_audit_trigger BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION fail_signup_audit()')
    try {
      const response=await register({username:'rollback.user'})
      assert.equal(response.status,500)
      assert.equal(await pool.query("SELECT count(*)::int AS count FROM users WHERE username='rollback.user'").then((r)=>r.rows[0].count),0)
      assert.equal(await pool.query('SELECT count(*)::int AS count FROM applications').then((r)=>r.rows[0].count),0)
      assert.equal(await pool.query('SELECT count(*)::int AS count FROM documents').then((r)=>r.rows[0].count),0)
    } finally {
      await pool.query('DROP TRIGGER IF EXISTS fail_signup_audit_trigger ON audit_events')
      await pool.query('DROP FUNCTION IF EXISTS fail_signup_audit()')
    }
  })

  test('login, correction request, resubmission, employee approval and login show persisted success',async()=>{
    const signup=await register({dateOfBirth:'1995-08-17'})
    assert.equal(signup.status,201)
    assert.equal(signup.body.application.status,'DRAFT')
    const token=signup.body.accessToken
    const analysis=await request(app).post(`/api/v1/applications/${signup.body.application.id}/analyze`).set('Authorization',`Bearer ${token}`).send({version:1})
    assert.equal(analysis.status,200)
    assert.equal(analysis.body.application.status,'CORRECTION_REQUIRED')

    const employee=await reviewerToken()
    const requested=await request(app).post(`/api/v1/review/applications/${signup.body.application.id}/decision`).set('Authorization',`Bearer ${employee}`)
      .send({version:analysis.body.application.version,action:'REQUEST_CORRECTION',field:'dateOfBirth',reason:'Please update your date of birth to match the supporting document.'})
    assert.equal(requested.status,200)
    assert.equal(requested.body.application.status,'CORRECTION_REQUIRED')

    const corrected=await request(app).patch(`/api/v1/applications/${signup.body.application.id}`).set('Authorization',`Bearer ${token}`)
      .field('version',String(requested.body.application.version)).field('fullName','Asha Mehta').field('dateOfBirth','1994-08-17').field('address','24 Lake View Road, Pune')
    assert.equal(corrected.status,200)
    assert.equal(corrected.body.application.revision,2)
    const rerun=await request(app).post(`/api/v1/applications/${signup.body.application.id}/analyze`).set('Authorization',`Bearer ${token}`).send({version:corrected.body.application.version})
    assert.equal(rerun.status,200)
    assert.equal(rerun.body.application.status,'READY_FOR_REVIEW')

    const approval=await request(app).post(`/api/v1/review/applications/${signup.body.application.id}/decision`).set('Authorization',`Bearer ${employee}`)
      .send({version:rerun.body.application.version,action:'APPROVE',reason:'All current evidence matches the submitted application.'})
    assert.equal(approval.status,200)
    assert.equal(approval.body.application.status,'APPROVED')
    const stale=await request(app).post(`/api/v1/review/applications/${signup.body.application.id}/decision`).set('Authorization',`Bearer ${employee}`)
      .send({version:rerun.body.application.version,action:'APPROVE',reason:'Stale approval attempt with old version.'})
    assert.equal(stale.status,409)

    const customerLogin=await login('ASHA.MEHTA')
    assert.equal(customerLogin.status,200)
    const persisted=await request(app).get('/api/v1/applications').set('Authorization',`Bearer ${customerLogin.body.accessToken}`)
    assert.equal(persisted.status,200)
    assert.equal(persisted.body.items[0].status,'APPROVED')
  })

  test('customer cannot read another customer case or approve their own case',async()=>{
    const first=await register({username:'first.customer'})
    const second=await register({username:'second.customer'})
    const token=first.body.accessToken
    const read=await request(app).get(`/api/v1/applications/${second.body.application.id}`).set('Authorization',`Bearer ${token}`)
    assert.equal(read.status,404)
    const selfApprove=await request(app).post(`/api/v1/review/applications/${first.body.application.id}/decision`).set('Authorization',`Bearer ${token}`)
      .send({version:1,action:'APPROVE',reason:'Customer tries to approve this case.'})
    assert.equal(selfApprove.status,403)
    assert.notEqual(first.body.application.status,'APPROVED')
  })

  test('analysis failure after signup retains the customer case and supports technical retry',async()=>{
    const failingAdapter={mode:'live',modelId:'synthetic-failure-test',extract:async()=>{throw Object.assign(new Error('provider detail hidden'),{code:'AI_TIMEOUT'})}}
    const failingApp=createApp({pool,jwtSecret,issuer:'onboardiq-test',audience:'onboardiq-test-users',analysisAdapter:failingAdapter})
    const signup=await registerOn(failingApp,{username:'retry.customer'})
    assert.equal(signup.status,201)
    const failed=await request(failingApp).post(`/api/v1/applications/${signup.body.application.id}/analyze`)
      .set('Authorization',`Bearer ${signup.body.accessToken}`).send({version:1})
    assert.equal(failed.status,200)
    assert.equal(failed.body.application.status,'MANUAL_REVIEW')
    assert.equal(failed.body.application.issues[0].code,'AI_TIMEOUT')
    const saved=await request(failingApp).get('/api/v1/applications').set('Authorization',`Bearer ${signup.body.accessToken}`)
    assert.equal(saved.body.items[0].status,'MANUAL_REVIEW')

    const recoveryApp=createApp({pool,jwtSecret,issuer:'onboardiq-test',audience:'onboardiq-test-users',analysisAdapter:createMockAdapter()})
    const retried=await request(recoveryApp).post(`/api/v1/applications/${signup.body.application.id}/analyze`)
      .set('Authorization',`Bearer ${signup.body.accessToken}`).send({version:failed.body.application.version})
    assert.equal(retried.status,200)
    assert.equal(retried.body.application.status,'READY_FOR_REVIEW')
  })
})
