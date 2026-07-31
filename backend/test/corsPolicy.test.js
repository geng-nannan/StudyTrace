const test = require('node:test')
const assert = require('node:assert/strict')

const {
  createAllowedOrigins,
  createCorsOriginValidator,
} = require('../src/utils/corsPolicy.js')

function validateOrigin(validator, origin) {
  return new Promise((resolve) => {
    validator(origin, (error, allowed) => resolve({ error, allowed }))
  })
}

test('CORS policy allows development and lightweight production origins', async () => {
  const validator = createCorsOriginValidator(
    createAllowedOrigins({ port: 3001 })
  )

  for (const origin of [
    undefined,
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:3001',
    'http://127.0.0.1:3001',
  ]) {
    const result = await validateOrigin(validator, origin)
    assert.equal(result.error, null)
    assert.equal(result.allowed, true)
  }
})

test('CORS policy normalizes configured frontend URL and rejects strangers', async () => {
  const validator = createCorsOriginValidator(
    createAllowedOrigins({
      port: 4321,
      frontendUrl: 'https://studytrace.example.com/',
    })
  )

  const configured = await validateOrigin(
    validator,
    'https://studytrace.example.com'
  )
  assert.equal(configured.error, null)
  assert.equal(configured.allowed, true)

  const rejected = await validateOrigin(validator, 'https://evil.example.com')
  assert.match(rejected.error?.message || '', /CORS/)
  assert.equal(rejected.allowed, undefined)
})
