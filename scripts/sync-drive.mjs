// Synchronise the public Google Drive folder into the site's static catalogue.
// The catalogue is intentionally merged by Drive file ID so a partial Drive listing
// can never silently erase previously published memories.
import { readFileSync, writeFileSync } from 'node:fs'

const FOLDER_ID = '1ejWVhM7Qdm40ejMexc7kM-XoXSQ7GQJE'
const IMAGE_EXT = new Set(['jpg', 'jpeg', 'png', 'webp', 'heic'])
const VIDEO_EXT = new Set(['mp4', 'mov', '3gp', 'webm'])
const OUTPUT = new URL('../src/data/drive-photos.json', import.meta.url)

const decode = (value) =>
  value
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/&quot;|&#x22;/gi, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')

function validDate(year, month, day) {
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)))
  if (
    date.getUTCFullYear() !== Number(year) ||
    date.getUTCMonth() !== Number(month) - 1 ||
    date.getUTCDate() !== Number(day)
  ) return null
  return date.toISOString().slice(0, 10)
}

function dateFromName(name) {
  const calendarDate = name.match(/(20\d{2})[-_ ]?(\d{2})[-_ ]?(\d{2})/)
  if (calendarDate) {
    const date = validDate(...calendarDate.slice(1))
    if (date) return date
  }

  const timestamp = name.match(/(1[6-9]\d{11})/)
  if (timestamp) {
    const date = new Date(Number(timestamp[1]))
    if (!Number.isNaN(date.getTime())) return date.toISOString().slice(0, 10)
  }
  return null
}

const response = await fetch(`https://drive.google.com/embeddedfolderview?id=${FOLDER_ID}`, {
  headers: { 'User-Agent': 'Mozilla/5.0' },
})
if (!response.ok) throw new Error(`Google Drive returned HTTP ${response.status}`)
const html = await response.text()

const entryPattern = /<div class="flip-entry" id="entry-([^"]+)"[\s\S]*?<div class="flip-entry-title">([^<]*)<\/div>/g
const discovered = new Map()
for (const [, id, rawName] of html.matchAll(entryPattern)) {
  const name = decode(rawName).trim()
  const extension = name.split('.').pop()?.toLowerCase()
  const kind = IMAGE_EXT.has(extension) ? 'photo' : VIDEO_EXT.has(extension) ? 'video' : null
  if (!kind || !id) continue
  discovered.set(id, { id, name, kind, date: dateFromName(name) })
}

if (discovered.size === 0) {
  throw new Error('Google Drive listing returned no supported media; existing catalogue was left untouched.')
}

let previous = { items: [] }
try {
  previous = JSON.parse(readFileSync(OUTPUT, 'utf8'))
} catch {
  // First run: there is no previous catalogue to preserve.
}

const merged = new Map((previous.items ?? []).map((item) => [item.id, item]))
for (const item of discovered.values()) {
  const old = merged.get(item.id)
  merged.set(item.id, {
    ...old,
    ...item,
    // A filename without a date must not erase a date already known for this file.
    date: item.date ?? old?.date ?? null,
  })
}

const items = [...merged.values()].sort((a, b) =>
  (a.date ?? '9999-99-99').localeCompare(b.date ?? '9999-99-99') ||
  a.name.localeCompare(b.name, 'sr'),
)

const catalogue = {
  syncedAt: new Date().toISOString().slice(0, 10),
  folderId: FOLDER_ID,
  items,
}
writeFileSync(OUTPUT, JSON.stringify(catalogue) + '\n')

const photos = items.filter((item) => item.kind === 'photo').length
const videos = items.filter((item) => item.kind === 'video').length
console.log(`Drive sync: ${discovered.size} detected; catalogue has ${photos} photos and ${videos} videos.`)
