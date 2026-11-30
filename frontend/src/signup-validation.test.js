import test from 'node:test'
import assert from 'node:assert/strict'
import { validateFirstStep,validateDetails } from './signup-validation.js'

test('signup first step rejects mismatched password before advancing',()=>{
  const errors=validateFirstStep({username:'asha.mehta',password:'Passphrase!234',confirmPassword:'Passphrase!432'})
  assert.equal(errors.confirmPassword,'Passwords do not match.')
})

test('signup first step accepts a valid username and matching password',()=>{
  assert.deepEqual(validateFirstStep({username:'asha.mehta',password:'Passphrase!234',confirmPassword:'Passphrase!234'}),{})
})

test('signup details rejects impossible dates and non-TXT documents',()=>{
  const errors=validateDetails({fullName:'Asha Mehta',dateOfBirth:'2001-02-29',address:'24 Lake View Road',file:new File(['x'],'proof.pdf')})
  assert.ok(errors.dateOfBirth)
  assert.ok(errors.file)
})
