// Utilidades de fecha compartidas entre PostgreSQL y SQLite.
// La membresía se calcula con el calendario de Buenos Aires, no con UTC.

const TIME_ZONE = 'America/Argentina/Buenos_Aires'

export function todayIso(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

export function addMonths(dateIso: string, months: number): string {
  const [year, month, day] = dateIso.split('-').map(Number)
  const monthIndex = (month - 1) + months
  const targetYear = year + Math.floor(monthIndex / 12)
  const targetMonth = ((monthIndex % 12) + 12) % 12
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate()
  const targetDay = Math.min(day, lastDay)
  return `${targetYear}-${String(targetMonth + 1).padStart(2, '0')}-${String(targetDay).padStart(2, '0')}`
}

export function addDays(dateIso: string, days: number): string {
  const [year, month, day] = dateIso.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10)
}
