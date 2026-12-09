/** A date-only value denotes a calendar day; timestamps denote an instant. */
export function parseDateValue(value: unknown): { date: Date; calendarOnly: boolean } | undefined {
  if (typeof value !== 'number' && (typeof value !== 'string' || value === '')) return undefined
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return undefined
  const calendarOnly = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(value)
  if (calendarOnly && date.toISOString().slice(0, 10) !== value) return undefined
  return { date, calendarOnly }
}
