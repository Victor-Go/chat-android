import assert from 'node:assert/strict'
import { test } from 'node:test'
import { codeProblem, pairProblem } from '../src/app/codes.ts'

test('a code is six digits and not easy to guess', () => {
  for (const bad of ['', '12345', '1234567', '12a456']) assert.equal(codeProblem(bad), 'format', bad)
  for (const easy of ['000000', '123456', '654321', '012345', '121212', '123123', '112233', '111222', '147258', '123321']) {
    assert.equal(codeProblem(easy), 'easy', easy)
  }
  for (const good of ['482915', '730164', '904172', '358270']) assert.equal(codeProblem(good), null, good)
})

test('the duress code cannot be mistaken for the unlock code', () => {
  assert.equal(pairProblem('482915', '482915'), 'alike')
  assert.equal(pairProblem('482915', '482916'), 'alike')
  assert.equal(pairProblem('482915', '519284'), 'reversed')
  assert.equal(pairProblem('482919', '482920'), 'next')
  assert.equal(pairProblem('482915', '730164'), null)
})
