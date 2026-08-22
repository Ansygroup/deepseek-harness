/**
 * The interactive app's command-line provider: it parses the optional
 * --resume and initial task, then publishes INTERACTIVE_STARTUP_SERVICE.
 * @module @deepseek-ai/dsh-interactive/startup
 */

import { Command } from 'commander'
import type { Context } from '@deepseek-ai/cordis'
import { parseCmdline } from '@deepseek-ai/dsh-cmdline'

/** Stable Cordis plugin name. */
export const name = 'interactive-startup'

/** Services required before the task can be resolved. */
export const inject = ['cmdlineArgs']

/** Service provided by this plugin and injected by the runner. */
export const INTERACTIVE_STARTUP_SERVICE = 'interactiveStartup'

/** What the runner row reads from INTERACTIVE_STARTUP_SERVICE. */
export interface InteractiveStartupValues {
  /** Optional session ID to resume. */
  resume?: string
  /** Optional initial task text. */
  initialTask?: string | undefined
  /** Session ID for new sessions. */
  sessionId?: string
}

/**
 * Parse and provide the interactive startup values.
 */
function interactiveCommand(): Command {
  return new Command()
    .name('dsh --profile interactive')
    .description('Start an interactive REPL session with the coding agent.')
    .helpOption('-h, --help', 'show this help')
    .option('--resume <id>', 'resume a previous session by ID')
    .option('--session-id <id>', 'use a specific session ID for new sessions')
    .argument('[task...]', 'optional initial task text; multiple words are joined by spaces')
    .addHelpText('after', `
Examples:
  dsh --profile interactive                    start a new interactive session
  dsh --profile interactive "fix the tests"    start with an initial task
  dsh --profile interactive --resume abc123    resume a previous session
`)
}

export function apply(ctx: Context): void {
  const program = interactiveCommand()
  program.action(() => {
    const opts = program.opts()
    const task = program.args.join(' ')
    ctx.provide(INTERACTIVE_STARTUP_SERVICE, {
      resume: opts.resume,
      sessionId: opts.sessionId,
      initialTask: task.trim() || undefined,
    } satisfies InteractiveStartupValues)
  })
  parseCmdline(ctx, program)
}
