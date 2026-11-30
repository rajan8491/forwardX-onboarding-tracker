import { test } from 'vitest'
import assert from 'node:assert/strict'
import {normalizeUsername,validDob,validateRegistration} from '../src/modules/auth/auth.validation.js'
import {parseTxtUpload} from '../src/modules/documents/text-parser.js'
import {validateEvidence} from '../src/modules/validation/evidence.js'

test('username normalization supports username login without email fabrication',()=>{
  assert.equal(normalizeUsername('  Asha.Mehta '),'asha.mehta')
  const registration=validateRegistration({username:'Asha.Mehta',password:'Passphrase!234',fullName:'Asha Mehta',dateOfBirth:'1994-08-17',address:'24 Lake View Road'})
  assert.equal(registration.errors.username,undefined)
  assert.equal(registration.value.username,'asha.mehta')
})

test('registration rejects an incoming confirmPassword and impossible dates',()=>{
  const result=validateRegistration({username:'asha',password:'Passphrase!234',confirmPassword:'Passphrase!234',fullName:'Asha Mehta',dateOfBirth:'2001-02-29',address:'24 Lake View Road'})
  assert.ok(result.errors.form)
  assert.equal(validDob('2001-02-29'),false)
})

test('TXT parser enforces type, valid UTF-8, and length limits',()=>{
  assert.throws(()=>parseTxtUpload(null),(error)=>error.status===400)
  assert.throws(()=>parseTxtUpload({originalname:'evidence.pdf',mimetype:'application/pdf',buffer:Buffer.from('%PDF')}),(error)=>error.status===415)
  assert.throws(()=>parseTxtUpload({originalname:'bad.txt',mimetype:'text/plain',buffer:Buffer.from([0xff,0xfe])}),(error)=>error.code==='INVALID_DOCUMENT')
  assert.equal(parseTxtUpload({originalname:'evidence.txt',mimetype:'text/plain',buffer:Buffer.from('Name: Asha')}).pages[0].text,'Name: Asha')
})

test('evidence support and comparison route clean and conflicting fields deterministically',()=>{
  const pages=[{page:1,text:'Name: Asha Mehta\nDOB: 1994-08-17\nAddress: 24 Lake View Road'}]
  const extraction={
    fullName:{value:'Asha Mehta',page:1,quote:'Name: Asha Mehta',status:'found'},
    dateOfBirth:{value:'1994-08-17',page:1,quote:'DOB: 1994-08-17',status:'found'},
    address:{value:'24 Lake View Road',page:1,quote:'Address: 24 Lake View Road',status:'found'},
  }
  assert.deepEqual(validateEvidence(extraction,pages,{fullName:'Asha Mehta',dateOfBirth:'1994-08-17',address:'24 Lake View Road'}),[])
  assert.equal(validateEvidence(extraction,pages,{fullName:'Asha Mehta',dateOfBirth:'1995-08-17',address:'24 Lake View Road'})[0].code,'DOB_CONFLICT')
})
