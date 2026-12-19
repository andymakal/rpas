/**
 * Prepared email: the copy rule and the mailto link every screen uses.
 * Runs on node:test via jiti (npm run test:dd).
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanCopies, customerEmail, preparedEmailHref } from './prepared-email'

test('copies are trimmed, lowercased, deduplicated and never the recipient', () => {
  assert.deepEqual(
    cleanCopies('Jane@X.com', [' Agency@Y.com ', 'agency@y.com', 'jane@x.com', null, '', 'lsp@z.com']),
    ['agency@y.com', 'lsp@z.com'],
  )
})

test('a customer email with no copies on file has no CC', () => {
  const href = preparedEmailHref(customerEmail({ to: 'jane@x.com', copies: [], subject: 'Hi', body: 'Body' }))
  assert.equal(href.includes('cc='), false)
  assert.ok(href.startsWith('mailto:jane@x.com?'))
})

test('a customer email copies the LSP and agency, comma separated', () => {
  const href = preparedEmailHref(
    customerEmail({ to: 'jane@x.com', copies: ['lsp@z.com', 'agency@y.com'], subject: 'Hi there', body: 'Body' }),
  )
  assert.ok(href.includes('cc=lsp%40z.com,agency%40y.com'))
  assert.ok(href.includes('subject=Hi%20there'))
})
