import pg from 'pg'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

// Exporta las tablas públicas de PostgreSQL a INSERTs compatibles con SQLite/D1.
// Uso: DATABASE_URL="postgresql://..." node scripts/export-d1.mjs
//
// Las fechas (DATE) se conservan como YYYY-MM-DD y los timestamps como ISO 8601,
// que es el formato que compara y ordena correctamente SQLite.
pg.types.setTypeParser(1082, (value) => value)

// Ordenadas para que las claves foráneas siempre apunten a filas ya insertadas.
const TABLES = [
  'gyms',
  'users',
  'admin_sessions',
  'members',
  'exercises',
  'muscle_groups',
  'training_plans',
  'training_weeks',
  'training_days',
  'workout_exercises',
  'food_groups',
  'foods',
  'diets',
  'diet_weeks',
  'diet_days',
  'diet_meals',
  'diet_items',
]

function literal(value) {
  if (value === null || value === undefined) return 'NULL'
  if (typeof value === 'boolean') return value ? '1' : '0'
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'NULL'
  if (value instanceof Date) return `'${value.toISOString()}'`
  if (Buffer.isBuffer(value)) return `X'${value.toString('hex')}'`
  return `'${String(value).replace(/'/g, "''")}'`
}

const connectionString = process.env.DATABASE_URL
if (!connectionString) {
  console.error('Falta DATABASE_URL')
  process.exit(1)
}

const client = new pg.Client({ connectionString })
await client.connect()

const lines = [
  '-- Datos reales de Legado Gym exportados desde PostgreSQL para Cloudflare D1.',
  '-- Aplicar después de server/schema.sqlite.sql:',
  '--   wrangler d1 execute legado-gym --remote --file=backups/d1-data.sql',
  '',
  'PRAGMA foreign_keys = ON;',
  '',
]

let total = 0
const summary = []
for (const table of TABLES) {
  const result = await client.query(`SELECT * FROM public.${table}`)
  const columns = result.fields.map((field) => field.name)
  lines.push(`-- ${table}: ${result.rowCount} filas`)
  if (result.rowCount === 0) {
    lines.push('')
    summary.push(`${table}=0`)
    continue
  }
  for (const row of result.rows) {
    const values = columns.map((column) => literal(row[column])).join(', ')
    lines.push(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${values});`)
    total += 1
  }
  lines.push('')
  summary.push(`${table}=${result.rowCount}`)
}

await client.end()

const outputDir = join(process.cwd(), 'backups')
await mkdir(outputDir, { recursive: true })
const output = join(outputDir, 'd1-data.sql')
await writeFile(output, lines.join('\n'), 'utf8')
console.log(`Exportadas ${total} filas en ${output}`)
console.log(summary.join(' '))
