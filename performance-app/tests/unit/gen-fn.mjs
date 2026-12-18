// Makes a copy of the Edge Function that Node can import (Supabase uses npm: addresses, Node uses plain names).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
export function genCalendarFn() {
  const src = readFileSync(join(root, 'supabase/functions/sync-calendar/index.ts'), 'utf8')
    .replace("'npm:ical.js@2.2.1'", "'ical.js'")
    .replace("'npm:postgres@3.4.5'", "'postgres'")
    .replace("'npm:@supabase/supabase-js@2'", "'@supabase/supabase-js'")
  mkdirSync(join(root, 'tests/.gen'), { recursive: true })
  const out = join(root, 'tests/.gen/sync-calendar.ts')
  writeFileSync(out, src)
  return out
}
