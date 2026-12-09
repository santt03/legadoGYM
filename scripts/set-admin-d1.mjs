import 'dotenv/config'
import { randomBytes, randomUUID, scryptSync } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Crea o actualiza el administrador en Cloudflare D1.
// Uso:
//   ADMIN_USERNAME=admin ADMIN_PASSWORD="..." node scripts/set-admin-d1.mjs
//   ADMIN_USERNAME=admin ADMIN_PASSWORD="..." node scripts/set-admin-d1.mjs --local

const GYM_ID = '00000000-0000-4000-8000-000000000001'
const username = (process.env.ADMIN_USERNAME || 'admin').trim()
const password = process.env.ADMIN_PASSWORD || ''
const local = process.argv.includes('--local')

if (!/^[a-zA-Z0-9._-]{3,80}$/.test(username)) {
  console.error('ADMIN_USERNAME debe tener entre 3 y 80 caracteres: letras, números, punto, guion o guion bajo.')
  process.exit(1)
}
if (password.length < 12) {
  console.error('ADMIN_PASSWORD debe tener al menos 12 caracteres.')
  process.exit(1)
}

const salt = randomBytes(16).toString('hex')
const digest = scryptSync(password, salt, 64).toString('hex')
const hash = `scrypt:${salt}:${digest}`
const id = randomUUID()

// El nombre de usuario se compara en minúsculas, igual que en el login.
const sql = [
  `DELETE FROM admin_sessions WHERE user_id IN (SELECT id FROM users WHERE lower(username)=lower('${username}') AND gym_id='${GYM_ID}');`,
  `UPDATE users SET password_hash='${hash}', name='Administrador', role='ADMIN' WHERE lower(username)=lower('${username}') AND gym_id='${GYM_ID}';`,
  `INSERT INTO users (id, gym_id, username, password_hash, name, role) SELECT '${id}', '${GYM_ID}', '${username}', '${hash}', 'Administrador', 'ADMIN' WHERE NOT EXISTS (SELECT 1 FROM users WHERE lower(username)=lower('${username}'));`,
  '',
].join('\n')

const workdir = mkdtempSync(join(tmpdir(), 'legado-admin-'))
const file = join(workdir, 'admin.sql')
writeFileSync(file, sql, 'utf8')

try {
  // Se invoca el binario local de Wrangler con Node para evitar problemas de
  // comillas y el warning de `shell` en Windows.
  const wranglerBin = fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url))
  const args = [wranglerBin, 'd1', 'execute', 'legado-gym', local ? '--local' : '--remote', `--file=${file}`]
  const result = spawnSync(process.execPath, args, { stdio: 'inherit' })
  if (result.status !== 0) process.exit(result.status || 1)
  console.log(`Administrador "${username}" actualizado en D1 ${local ? 'local' : 'remoto'}. Las sesiones anteriores fueron cerradas.`)
} finally {
  rmSync(workdir, { recursive: true, force: true })
}
