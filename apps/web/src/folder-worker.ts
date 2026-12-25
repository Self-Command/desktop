// The folder pipeline in a forked Node process: minutes of work off the server's main thread, and cancel is killing
// this worker. One start message in; progress lines, then done or error, out. Mirrors the desktop's utilityProcess
// worker, with the egress guard installed because this process calls the Operator's model service directly.
import { runPipeline } from '@bilimind/engine/run'
import { setEngineConfig } from '@bilimind/engine/llm'
import type { EngineConfig } from '@bilimind/engine/contracts'
import { enableBlockTypes } from '@bilimind/core'
import { installEgressGuard } from './egress.ts'

installEgressGuard()
// The folder pipeline quotes the same block catalogue as the web host: enable the two Phase-2 types here too.
enableBlockTypes(['exam', 'illustration'])

const WORDS: [RegExp, string][] = [
  [/^\[run\] .*: ingest/, 'Reading your files'],
  [/^\[run\] .*: outline/, 'Drawing the path'],
  [/^\[run\] .*: exam-map/, 'Matching the past paper to the topics'],
  [/^\[run\] .*: plan/, 'Planning your days'],
  [/^\[run\] (.+): draft/, 'Writing the lessons'],
  [/^\[run\] .*: (check|code-test)/, 'Testing the lessons'],
  [/^\[run\] .*: (fact-check|verdict|evidence)/, 'Checking every answer against your files'],
  [/^\[run\] .*: build/, 'Putting the course together'],
]

let said = ''
function progress(line: string) {
  const words = WORDS.find(([re]) => re.test(line))?.[1]
  if (!words || words === said) return
  said = words
  process.send?.({ type: 'progress', text: `${words}…` })
}

process.on('message', (raw: unknown) => {
  const data = raw && typeof raw === 'object' ? raw as { type?: string; src?: string; sentence?: string; outRoot?: string; zone?: string; config?: EngineConfig } : {}
  if (data.type !== 'start') return
  // The engine's config comes from the credential store (vault-sealed keys, custom provider endpoint/models), which the
  // worker cannot read itself; the parent sends the active config so presets and the custom provider both work.
  if (data.config) setEngineConfig(data.config)
  runPipeline({
    src: String(data.src ?? ''),
    sentence: String(data.sentence ?? ''),
    ...(data.outRoot ? { outRoot: data.outRoot } : {}),
    narrate: false,
    ...(data.zone ? { timezone: data.zone } : {}),
    progress,
  }).then((out) => {
    process.send?.({ type: 'done', course: out.course })
    setTimeout(() => process.exit(0), 100)
  }).catch((error: { message?: string }) => {
    process.send?.({ type: 'error', message: String(error?.message ?? error) })
    setTimeout(() => process.exit(1), 100)
  })
})
