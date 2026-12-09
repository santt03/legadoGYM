// Capa de acceso a datos independiente del motor.
// El mismo código de la API corre sobre PostgreSQL (Node/Tauri) o sobre
// Cloudflare D1 (SQLite) según el driver que se configure al arrancar.

export const GYM_ID = '00000000-0000-4000-8000-000000000001'

export type QueryParam = string | number | boolean | Date | null | Uint8Array

export type Statement = {
  sql: string
  params?: QueryParam[]
}

export type QueryResult<T = Record<string, unknown>> = {
  rows: T[]
  rowCount: number
}

export interface DatabaseDriver {
  query<T = Record<string, unknown>>(sql: string, params?: QueryParam[]): Promise<QueryResult<T>>
  batch(statements: Statement[]): Promise<QueryResult[]>
  end(): Promise<void>
}

let driver: DatabaseDriver | null = null

export function setDriver(next: DatabaseDriver) {
  driver = next
}

export function hasDriver() {
  return driver !== null
}

function getDriver(): DatabaseDriver {
  if (!driver) throw new Error('La base de datos no está configurada. Llamá a setDriver() al arrancar.')
  return driver
}

export const pool = {
  query<T = Record<string, unknown>>(sql: string, params: QueryParam[] = []): Promise<QueryResult<T>> {
    return getDriver().query<T>(sql, params)
  },
  batch(statements: Statement[]): Promise<QueryResult[]> {
    return getDriver().batch(statements)
  },
  end(): Promise<void> {
    return getDriver().end()
  },
}
