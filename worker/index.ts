import app from '../server/app.js'
import { pool, setDriver } from '../server/db.js'
import { createD1Driver, type D1DatabaseLike } from '../server/drivers/d1.js'

interface Env {
  DB: D1DatabaseLike
  ASSETS: { fetch(request: Request | string): Promise<Response> }
}

function configure(env: Env) {
  setDriver(createD1Driver(env.DB))
}

// Cloudflare siempre agrega CF-Ray a lo que pasa por el borde. wrangler dev
// no lo manda y además simula el host de producción, así que mirar el
// hostname no alcanza para distinguir el desarrollo local.
function vieneDelBorde(request: Request) {
  return request.headers.has('cf-ray')
}

// El panel maneja datos personales de los socios (DNI, teléfono, fecha de
// nacimiento), así que cerramos el navegador a lo mínimo que la app necesita.
// jsPDF arma los PDF en memoria y los baja como blob, y el logo del gimnasio
// se guarda como data URL: por eso img-src admite data: y blob:.
const CSP = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  // El beacon de Cloudflare Web Analytics lo inyecta el borde, no el build.
  "script-src 'self' https://static.cloudflareinsights.com",
  // src/index.css arranca con un @import a Google Fonts (Barlow Condensed y DM Sans).
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "img-src 'self' data: blob:",
  "font-src 'self' data: https://fonts.gstatic.com",
  "connect-src 'self' https://cloudflareinsights.com",
].join('; ')

function conHeaders(response: Response, url: URL) {
  const out = new Response(response.body, response)
  out.headers.set('X-Content-Type-Options', 'nosniff')
  out.headers.set('X-Frame-Options', 'DENY')
  out.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')
  out.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), interest-cohort=()')
  out.headers.set('Content-Security-Policy', CSP)
  if (url.protocol === 'https:') {
    out.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
  }
  // Vite le pone un hash en el nombre a todo lo de /assets/, así que nunca
  // cambia bajo la misma URL y se puede cachear para siempre. El index.html y
  // la API, en cambio, tienen que revalidar siempre.
  if (url.pathname.startsWith('/assets/')) {
    out.headers.set('Cache-Control', 'public, max-age=31536000, immutable')
  } else if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
    // Datos de socios: que no queden en ninguna caché intermedia.
    out.headers.set('Cache-Control', 'no-store')
  }
  return out
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)

    // Sin esto el navegador carga el panel por HTTP, eleva solo las llamadas a
    // la API a HTTPS y las rompe por CORS; además la cookie de sesión es Secure
    // y no sobreviviría a una conexión en claro.
    if (url.protocol === 'http:' && vieneDelBorde(request)) {
      url.protocol = 'https:'
      const permanente = request.method === 'GET' || request.method === 'HEAD'
      return new Response(null, {
        status: permanente ? 301 : 308,
        headers: { Location: url.toString() },
      })
    }

    // La API siempre corre en el Worker, nunca en el servidor de assets.
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      configure(env)
      return conHeaders(await app.fetch(request, env), url)
    }

    const response = await env.ASSETS.fetch(request)
    if (response.status === 404 && (request.method === 'GET' || request.method === 'HEAD')) {
      return conHeaders(await env.ASSETS.fetch(new URL('/index.html', url).toString()), url)
    }
    return conHeaders(response, url)
  },

  // Cron diario de Cloudflare: verifica la conectividad con D1 y limpia lo
  // vencido, que si no se acumula para siempre.
  async scheduled(_controller: unknown, env: Env): Promise<void> {
    configure(env)
    const ahora = new Date().toISOString()
    await pool.batch([
      { sql: 'SELECT 1' },
      { sql: 'DELETE FROM admin_sessions WHERE expires_at <= $1', params: [ahora] },
      { sql: 'DELETE FROM login_attempts WHERE blocked_until <= $1', params: [ahora] },
    ])
  },
}
