import type { DatabaseDriver, QueryParam, QueryResult, Statement } from '../db.js'

// Tipos mínimos del binding D1 para no depender de @cloudflare/workers-types.
export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike
  all<T = Record<string, unknown>>(): Promise<D1ResultLike<T>>
}

export interface D1ResultLike<T = Record<string, unknown>> {
  results?: T[]
  meta?: { changes?: number }
}

export interface D1DatabaseLike {
  prepare(sql: string): D1PreparedStatementLike
  batch(statements: D1PreparedStatementLike[]): Promise<D1ResultLike[]>
}

// SQLite no tiene funciones equivalentes a now(): la app envía fechas ISO como
// parámetros. Este traductor convierte los marcadores $1..$n de PostgreSQL a ?
// respetando el orden de aparición (y los $n repetidos).
export function translatePlaceholders(sql: string, params: QueryParam[]) {
  const ordered: unknown[] = []
  const text = sql.replace(/\$(\d+)/g, (_match, digits: string) => {
    const index = Number(digits) - 1
    if (index < 0 || index >= params.length) {
      throw new Error(`Parámetro $${digits} fuera de rango`)
    }
    ordered.push(toD1Value(params[index]))
    return '?'
  })
  return { text, params: ordered }
}

function toD1Value(value: QueryParam): unknown {
  if (value instanceof Date) return value.toISOString()
  return value
}

function returnsRows(sql: string) {
  return /^\s*(select|with|pragma|explain)\b/i.test(sql)
}

function mapError(error: unknown): never {
  const message = error instanceof Error ? error.message : String(error)
  if (/UNIQUE constraint failed/i.test(message)) {
    const duplicate = new Error(message) as Error & { code?: string; constraint?: string }
    duplicate.code = '23505'
    const columns = message.match(/UNIQUE constraint failed: (.+)/i)?.[1]?.trim()
    if (columns) duplicate.constraint = columns
    throw duplicate
  }
  throw error
}

export function createD1Driver(db: D1DatabaseLike): DatabaseDriver {
  return {
    async query<T = Record<string, unknown>>(sql: string, params: QueryParam[] = []): Promise<QueryResult<T>> {
      try {
        const { text, params: bound } = translatePlaceholders(sql, params)
        const statement = db.prepare(text)
        const prepared = bound.length ? statement.bind(...bound) : statement
        const result = await prepared.all<T>()
        const rows = result.results ?? []
        return {
          rows,
          rowCount: returnsRows(text) ? rows.length : (result.meta?.changes ?? 0),
        }
      } catch (error) {
        mapError(error)
      }
    },
    async batch(statements: Statement[]): Promise<QueryResult[]> {
      try {
        const translated = statements.map((statement) => {
          const { text, params } = translatePlaceholders(statement.sql, statement.params ?? [])
          const prepared = db.prepare(text)
          return { sql: text, statement: params.length ? prepared.bind(...params) : prepared }
        })
        const results = await db.batch(translated.map((item) => item.statement))
        return results.map((result, index) => {
          const rows = result.results ?? []
          const sql = translated[index]?.sql ?? ''
          return {
            rows: rows as Record<string, unknown>[],
            rowCount: returnsRows(sql) ? rows.length : (result.meta?.changes ?? 0),
          }
        })
      } catch (error) {
        mapError(error)
      }
    },
    async end() {
      // D1 no mantiene conexiones propias del Worker.
    },
  }
}
