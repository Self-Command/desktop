// Editing a deadline in the zone the app shows: the date and time the learner
// types are wall-clock in the active goal's zone (not the device's), so a
// deadline saved at 10:00 reads 10:00 everywhere. Same conversion as the
// host's `zone.ts` `localInstant()`.
import { currentZone } from './time'

function offsetMs(at: number, zone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  }).formatToParts(at)
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0)
  return Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'), part('second')) - Math.floor(at / 1000) * 1000
}

/** A `YYYY-MM-DD` day and `HH:MM` time in a zone, as the instant the host stores (`+00:00`). */
export function zonedDueIso(date: string, time: string, zone = currentZone()): string {
  const utc = Date.parse(`${date}T${time}:00Z`)
  const at = utc - offsetMs(utc - offsetMs(utc, zone), zone)
  return new Date(at).toISOString().replace(/\.\d+Z$/, '+00:00')
}
