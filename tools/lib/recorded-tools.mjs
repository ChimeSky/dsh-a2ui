import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { homedir } from 'node:os'

/** Decode an append-only zstd log (one frame per flush). */
function decodeLog(buffer) {
  const magic = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])
  const starts = []
  let cursor = buffer.indexOf(magic)
  while (cursor >= 0) {
    starts.push(cursor)
    cursor = buffer.indexOf(magic, cursor + 4)
  }
  if (starts.length <= 1) return zlib.zstdDecompressSync(buffer).toString('utf8')
  const parts = []
  for (let index = 0; index < starts.length; index += 1) {
    const end = index + 1 < starts.length ? starts[index + 1] : buffer.length
    try {
      parts.push(zlib.zstdDecompressSync(buffer.subarray(starts[index], end)).toString('utf8'))
    } catch {
      /* partial trailing frame while the session is still writing */
    }
  }
  return parts.join('')
}

// The inspect and render commands share the same opt-in log reader. Accept
// an exact file for isolated fixtures, otherwise follow the current DSH workspace.
function logFiles(file) {
  if (file) return [file]
  // DSH projectKey encodes individual UTF-16 units, including surrogate pairs.
  const slug = process.cwd().replace(/[\\/:]+/g, '-')
    .replace(/[^A-Za-z0-9._-]/g, ch => '~' + ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0'))
    .replace(/^-+/u, '') || 'root'
  const dir = path.join(process.env.DSH_HOME || path.join(homedir(), '.dsh'), 'sessions', '--' + slug.slice(0, 251) + '--')
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => path.join(dir, entry.name, 'session.v4.jsonl.zstd'))
    .filter(name => fs.existsSync(name))
    .map(name => ({ name, mtime: fs.statSync(name).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime)
    .slice(0, 4).map(entry => entry.name)
}

export function* recordedTools(events) {
  const calls = new Map()
  for (const { type, data, seq } of events) {
    if (!data) continue
    if (type === 'tool/call') {
      calls.set(data.callId, data)
      continue
    }
    const nested = type === 'tool/ptc-dispatch'
    if (!nested && type !== 'tool/result') continue
    const callId = nested ? data.subCallId : data.message?.source?.callId
    const call = nested ? data : calls.get(callId)
    const name = call?.name ?? data.meta?.kind
    if (name !== 'a2ui' && name !== 'a2ui_catalog' && data.meta?.kind !== 'a2ui') continue
    const argsRaw = nested ? JSON.stringify(data.arguments) : call?.arguments
    yield {
      kind: 'tool-result', seq, callId, name, call: { name, argsRaw },
      parentCallId: nested ? data.parentCallId : undefined,
      content: (nested ? data.content : data.message?.content) ?? [],
      isError: data.isError === true || data.message?.isError === true, meta: data.meta,
    }
  }
}

export function* recordedSessions(file) {
  for (const name of logFiles(file)) {
    const events = decodeLog(fs.readFileSync(name)).split('\n').filter(Boolean)
      .map(line => { try { return JSON.parse(line) } catch { return undefined } })
      .filter(Boolean)
    yield { name, count: events.length, tools: [...recordedTools(events)] }
  }
}
