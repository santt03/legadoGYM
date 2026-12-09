import pg from 'pg'
import type { DatabaseDriver, QueryResult, Statement } from '../db.js'

// PostgreSQL DATE representa un día de calendario, no un instante con zona horaria.
pg.types.setTypeParser(1082, (value) => value)

let sharedPool: pg.Pool | null = null

function buildPool() {
  const connectionString = process.env.DATABASE_URL
  if (!connectionString) {
    throw new Error('Falta DATABASE_URL. Configurá la cadena de conexión de PostgreSQL en .env.')
  }

  const database = new URL(connectionString)
  const isSupabase = database.hostname.endsWith('.supabase.co') || database.hostname.endsWith('.supabase.com')

  if (isSupabase) {
    if (!database.searchParams.has('sslmode')) database.searchParams.set('sslmode', 'require')
    if (!database.searchParams.has('uselibpqcompat')) database.searchParams.set('uselibpqcompat', 'true')
  }

  const instance = new pg.Pool({
    connectionString: database.toString(),
    options: '-c timezone=America/Argentina/Buenos_Aires',
    // Cada instancia serverless conserva su propio pool; una conexión evita agotar Supavisor.
    max: process.env.VERCEL === '1' ? 1 : 10,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 30_000,
    keepAlive: true,
  })

  instance.on('error', (error) => {
    console.error('Se perdió una conexión inactiva con PostgreSQL:', error.message)
  })

  return instance
}

// Pool crudo para scripts de Node (setup, seed, backups, creación de usuarios).
export function nodePool() {
  if (!sharedPool) sharedPool = buildPool()
  return sharedPool
}

export function createPgDriver(): DatabaseDriver {
  const instance = nodePool()
  return {
    async query<T = Record<string, unknown>>(sql: string, params: QueryParamList = []): Promise<QueryResult<T>> {
      const result = params.length ? await instance.query(sql, params) : await instance.query(sql)
      return { rows: result.rows as T[], rowCount: result.rowCount ?? 0 }
    },
    async batch(statements: Statement[]): Promise<QueryResult[]> {
      const client = await instance.connect()
      try {
        await client.query('BEGIN')
        const results: QueryResult[] = []
        for (const statement of statements) {
          const result = await client.query(statement.sql, statement.params ?? [])
          results.push({ rows: result.rows, rowCount: result.rowCount ?? 0 })
        }
        await client.query('COMMIT')
        return results
      } catch (error) {
        await client.query('ROLLBACK')
        throw error
      } finally {
        client.release()
      }
    },
    async end() {
      await instance.end()
      sharedPool = null
    },
  }
}

type QueryParamList = import('../db.js').QueryParam[]
