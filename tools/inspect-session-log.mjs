#!/usr/bin/env node
/**
 * Report the durable replay copy of every `a2ui` tool call in this workspace's
 * newest session logs.
 *
 * Read-only: the logs live outside the workspace and nothing is written.
 */
import path from 'node:path'
import { recordedSessions } from './lib/recorded-tools.mjs'

let found = 0
for (const session of recordedSessions(process.argv[2])) {
  if (!session.tools.length) continue
  console.log('\n' + path.basename(path.dirname(session.name)) + ' (' + session.count + ' events)')
  for (const block of session.tools) {
    found++
    const { callId, meta, name, parentCallId, seq } = block
    const content = block.content
      .filter((block) => block?.type === 'text')
      .map((block) => block.text)
      .join('\n')
    console.log(`  ${name} (call ${callId}, seq ${seq}${parentCallId ? ', parent ' + parentCallId : ''})`)
    console.log(`    content: ${content.split('\n')[0].slice(0, 120)}`)
    console.log(`    meta.kind=${meta?.kind} title=${JSON.stringify(meta?.title)} surfaces=${Array.isArray(meta?.surfaces) ? meta.surfaces.length : 0} replayCopy=${Array.isArray(meta?.messages) ? `${meta.messages.length} message(s)` : meta?.messagesOmitted === true ? 'omitted' : 'none'}`)
    if (Array.isArray(meta?.messages)) {
      const first = meta.messages[0] ?? {}
      const surface = first.createSurface ?? first.updateComponents ?? {}
      console.log(`    replay payload: version=${first.version} surfaceId=${surface.surfaceId} components=${surface.components?.length ?? '-'} catalogId=${surface.catalogId ?? '-'}`)
    }
  }
}

if (found === 0) {
  console.log('no a2ui tool results found in the newest session logs')
  process.exit(1)
}
