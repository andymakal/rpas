/**
 * Unit tests for the screen visit log's path normalizer (src/lib/usage/screen-path.ts).
 * Run with: npm run test:dd
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { screenFromPath } from './screen-path'

const UUID = '60a87011-6053-4ea8-819c-cd3a77d9f923'

test('record ids become :id so no customer or project id is logged', () => {
  assert.equal(
    screenFromPath(`/projects/${UUID}/contact-review`),
    '/projects/:id/contact-review',
  )
  assert.equal(screenFromPath('/customers/12345'), '/customers/:id')
})

test('query strings and hashes are dropped', () => {
  assert.equal(
    screenFromPath(`/projects/${UUID}/contact-review?customer_id=${UUID}&v=b#top`),
    '/projects/:id/contact-review',
  )
})

test('plain screens are kept as they are, lowercased', () => {
  assert.equal(screenFromPath('/my-work'), '/my-work')
  assert.equal(screenFromPath('/Stewardship/unable-to-call/'), '/stewardship/unable-to-call')
  assert.equal(screenFromPath('/'), '/')
})

test('short numbers are not treated as ids', () => {
  assert.equal(screenFromPath('/reviews/1035'), '/reviews/:id')
  assert.equal(screenFromPath('/page/2'), '/page/2')
})

test('login, api paths, and non-paths are not logged', () => {
  assert.equal(screenFromPath('/login'), null)
  assert.equal(screenFromPath('/api/anything'), null)
  assert.equal(screenFromPath('my-work'), null)
  assert.equal(screenFromPath(42), null)
  assert.equal(screenFromPath(undefined), null)
})

test('an over-long path is capped', () => {
  const long = '/' + 'a'.repeat(500)
  assert.equal(screenFromPath(long)?.length, 200)
})
