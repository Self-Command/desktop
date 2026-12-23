// Generate a BILIMIND_PASSWORD_HASH value (the same scrypt format the web host writes to auth.json).
// Usage: printf '%s\n' 'your password' | node deploy/scripts/hash-password.mjs
// Reads the password from stdin so it never lands in shell history or process arguments.
import { randomBytes, scryptSync } from 'node:crypto'

const input = await new Promise((resolve) => {
  if (process.stdin.isTTY) { resolve(''); return }
  let data = ''
  process.stdin.setEncoding('utf8')
  process.stdin.on('data', (chunk) => { data += chunk })
  process.stdin.on('end', () => resolve(data))
})
const password = input.replace(/\r?\n$/, '')
if (!password) {
  console.error("usage: printf '%s\\n' 'your password' | node deploy/scripts/hash-password.mjs")
  process.exit(2)
}
if (password.length < 12) {
  console.error('password must be at least 12 characters')
  process.exit(2)
}
const N = 32768
const r = 8
const p = 1
const salt = randomBytes(16)
const hash = scryptSync(password, salt, 32, { N, r, p, maxmem: 128 * N * r * 2 + 1024 * 1024 })
console.log(`scrypt$${N}$${r}$${p}$${salt.toString('base64url')}$${hash.toString('base64url')}`)
