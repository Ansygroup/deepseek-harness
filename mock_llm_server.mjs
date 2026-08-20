// Local OpenAI-compatible SSE mock for DeepSeek Harness — lets the agent loop
// run end-to-end with NO real API key. Emits a streaming chat-completion reply.
// Bulletproof: never crashes on client disconnect (ECONNRESET/EPIPE/req errors).
import http from 'node:http'
import { writeFileSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const PORT = 8799
const HERE = dirname(fileURLToPath(import.meta.url))
const COUNT_FILE = join(HERE, 'mock_llm_hits.log')
let HITS = 0
try { HITS = Number(readFileSync(COUNT_FILE, 'utf8')) || 0 } catch {}

// Never let the process die from a transport hiccup.
process.on('uncaughtException', () => {})
process.on('unhandledRejection', () => {})

function recordHit() {
  HITS++
  try { writeFileSync(COUNT_FILE, String(HITS)) } catch {}
}

function sse(res, event, data) {
  try {
    res.write(`event: ${event}\n`)
    res.write(`data: ${JSON.stringify(data)}\n\n`)
  } catch {}
}

function safeEnd(res) {
  try { res.end() } catch {}
}

const server = http.createServer((req, res) => {
  req.on('error', () => {})
  res.on('error', () => {})
  if (req.method === 'POST' && req.url === '/chat/completions') {
    let body = ''
    req.on('data', (c) => { body += c })
    req.on('end', () => {
      recordHit()
      let parsed = {}
      try { parsed = JSON.parse(body) } catch {}
      const messages = parsed.messages || []
      try {
        const log = `${new Date().toISOString()} model=${parsed.model}\n${JSON.stringify(parsed, null, 2)}\n\n`
        writeFileSync(join(HERE, 'mock_all_requests.log'), log, { flag: 'a' })
      } catch {}
      const last = messages.filter((m) => m.role === 'user').pop()
      const text = last ? last.content : ''
      try {
        res.writeHead(200, {
          'content-type': 'text/event-stream',
          'cache-control': 'no-cache',
          connection: 'keep-alive',
        })
      } catch { return }
      const reply =
        `Hello from the mock LLM. You said: ${text}\n` +
        'This is a deterministic harness smoke test — no real model was contacted.'
      for (const w of reply.split(' ')) {
        sse(res, 'message', { choices: [{ delta: { content: w + ' ' }, finish_reason: null }] })
      }
      sse(res, 'message', { choices: [{ delta: {}, finish_reason: 'stop' }] })
      sse(res, 'done', { choices: [{ finish_reason: 'stop' }] })
      safeEnd(res)
    })
    return
  }
  try { res.writeHead(404); safeEnd(res) } catch {}
})

server.on('clientError', (_err, sock) => { try { sock.destroy() } catch {} })
server.on('error', () => {})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`mock LLM SSE server listening on http://127.0.0.1:${PORT}/chat/completions`)
})
