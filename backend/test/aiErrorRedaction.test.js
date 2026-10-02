const test = require('node:test')
const assert = require('node:assert/strict')

const { safeErrorSummary } = require('../src/utils/errorResponse.js')

test('safeErrorSummary keeps stable error metadata and drops Axios secrets and bodies', () => {
  const error = Object.assign(new Error('private prompt in error message'), {
    code: 'ECONNRESET',
    status: 503,
    config: {
      headers: { Authorization: 'Bearer secret-token' },
      data: 'private request body',
    },
    response: {
      status: 503,
      data: { message: 'private provider response' },
    },
  })

  const summary = safeErrorSummary(error)
  assert.deepEqual(summary, { name: 'Error', code: 'ECONNRESET', status: 503 })
  assert.doesNotMatch(JSON.stringify(summary), /private|secret-token/)
})
