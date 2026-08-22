import { createInterface } from 'node:readline'
import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { installModelSelection } from '@deepseek-ai/dsh-agent'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import type { SessionEvent } from '@deepseek-ai/dsh-session'

export const name = 'interactive-runner'
export const inject = ['agentDefaultModel', 'agents', 'sessions']

export interface Config {
  resume?: string
  initialTask?: string
  sessionId?: string
}

export const Config: z<Config> = z.object({
  resume: z.string(),
  initialTask: z.string(),
  sessionId: z.string(),
})

interface ReplIo {
  stdout: { write(chunk: string): unknown }
  stderr: { write(chunk: string): unknown }
  exit(code: number): void
}

export const internals: { stdout: ReplIo['stdout']; stderr: ReplIo['stderr'] } = {
  stdout: process.stdout,
  stderr: process.stderr,
}

function extractText(events: readonly SessionEvent[], afterSeq: number): string {
  let text = ''
  for (const event of events) {
    if (event.seq <= afterSeq) continue
    if (event.type === 'assistant/message') {
      const joined = event.data.message.content
        .filter(block => block.type === 'text')
        .map(block => block.text)
        .join('')
      if (joined) text = joined
    }
  }
  return text
}

async function runRepl(ctx: Context, config: Config, io: ReplIo): Promise<void> {
  await ctx.get('loader')?.await()
  const agents = ctx.get('agents')
  const defaultModel = ctx.get('agentDefaultModel')
  const sessions = ctx.get('sessions')
  if (!agents || !defaultModel || !sessions) return

  const selection = defaultModel.currentSelection()
  io.stdout.write(`Model: ${selection.provider}/${selection.model}\n`)

  let agent: Awaited<ReturnType<typeof agents.create>>['agent']
  let sessionId: SessionId

  if (config.resume) {
    sessionId = SessionId(config.resume)
    const result = await agents.create({
      sessionId,
      meta: { cwd: process.cwd() },
      agentOptions: { provider: selection.provider, model: selection.model },
      setup: (agentCtx) => {
        installModelSelection(agentCtx, { current: selection, assembled: undefined })
      },
    })
    agent = result.agent
    io.stdout.write(`Resumed: ${config.resume}\n`)
  } else {
    const id = config.sessionId?.length ? config.sessionId : `session-${randomUUID()}`
    sessionId = SessionId(id)
    const result = await agents.create({
      sessionId,
      meta: { cwd: process.cwd() },
      agentOptions: { provider: selection.provider, model: selection.model },
      setup: (agentCtx) => {
        installModelSelection(agentCtx, { current: selection, assembled: undefined })
      },
    })
    agent = result.agent
    io.stdout.write(`Session: ${sessionId}\n`)
  }

  await agent.whenIdle()

  if (config.initialTask?.length) {
    const before = agent.session.seq
    io.stdout.write(`\nYou: ${config.initialTask}\n`)
    agent.followup(createUserMessage({
      content: [{ type: 'text', text: config.initialTask }],
      source: { kind: 'user' },
    }))
    await agent.whenIdle()
    await new Promise(r => setTimeout(r, 200))
    const text = extractText(agent.session.events, before)
    io.stdout.write(`Agent: ${text || '(no response)'}\n`)
  }

  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: '\n> ',
  })

  io.stdout.write('\nInteractive mode. Commands: /exit /session /clear\n')
  rl.prompt()

  rl.on('line', async (line) => {
    const input = line.trim()
    if (!input) { rl.prompt(); return }
    if (input === '/exit' || input === '/quit') {
      io.stdout.write('Goodbye!\n')
      rl.close(); io.exit(0); return
    }
    if (input === '/session') {
      io.stdout.write(`Session: ${sessionId}\n`); rl.prompt(); return
    }
    if (input === '/clear') {
      io.stdout.write('\x1Bc'); rl.prompt(); return
    }

    const before = agent.session.seq
    io.stdout.write('\n')
    agent.followup(createUserMessage({
      content: [{ type: 'text', text: input }],
      source: { kind: 'user' },
    }))
    await agent.whenIdle()
    await new Promise(r => setTimeout(r, 200))
    const text = extractText(agent.session.events, before)
    io.stdout.write(`Agent: ${text || '(no response)'}\n`)
    rl.prompt()
  })

  rl.on('close', () => io.exit(0))
}

export function apply(ctx: Context, config: Config): void {
  const exit = ctx.get('appExit')
  if (!exit) throw new Error('interactive-runner: appExit required')
  const io: ReplIo = { stdout: internals.stdout, stderr: internals.stderr, exit }
  void runRepl(ctx, config, io).catch((err: unknown) => {
    io.stderr.write(`dsh: ${err instanceof Error ? err.message : String(err)}\n`)
    io.exit(1)
  })
}
