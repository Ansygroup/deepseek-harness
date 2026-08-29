/**
 * Typed high-level client for the DeepSeek provider route. Wraps
 * `ctx.llm.stream()` and publishes Cordis events under the `deepseek/*`
 * namespace so consumers can react to lifecycle milestones without
 * re-implementing assembly or credential resolution.
 *
 * @module dsh-llm-deepseek/client
 */

import type { Context } from '@deepseek-ai/cordis'
import type {
  GenerateOptions,
  Message,
  StreamChunk,
  TokenUsage,
  FinishReason,
} from '@deepseek-ai/dsh-llm'
import { BlockAssembler, LlmError } from '@deepseek-ai/dsh-llm'

// Register the deepseek/stream:* lifecycle events on the Cordis event map so
// `ctx.on('deepseek/stream:start', ...)` is type-checked against these payloads.
declare module '@deepseek-ai/dsh-llm' {
  interface Events {
    'deepseek/stream:start': DeepSeekStreamStartEvent
    'deepseek/stream:chunk': StreamChunk
    'deepseek/stream:complete': DeepSeekStreamCompleteEvent
    'deepseek/stream:error': LlmError
  }
}

/** Arguments accepted by {@link DeepSeekClient.stream}. */
export interface DeepSeekStreamOptions {
  provider?: string
  model: string
  [key: string]: unknown
}

/** Payload emitted on `deepseek/stream:start`. */
export interface DeepSeekStreamStartEvent {
  provider: string
  model: string
}

/** Payload emitted on `deepseek/stream:complete`. */
export interface DeepSeekStreamCompleteEvent {
  message: Message
  finish: FinishReason
  usage?: TokenUsage
}

/**
 * High-level DeepSeek client. Owns typed event names and exposes a single
 * streaming entry point that returns an assembled {@link Message}.
 */
export class DeepSeekClient {
  readonly context: Context

  constructor(ctx: Context) {
    const llm = ctx.get('llm')
    if (llm === undefined) {
      throw new Error('LlmRuntime not registered: install the llm plugin before constructing DeepSeekClient')
    }
    this.context = ctx
  }

  /**
   * Stream a generation and emit typed lifecycle events. Returns the
   * assembled model message.
   */
  async stream(options: DeepSeekStreamOptions): Promise<Message> {
    const provider = options.provider ?? 'deepseek-official'
    const model = options.model

    // oxlint-disable-next-line typescript/no-explicit-any
    this.context.emit('deepseek/stream:start' as any, { provider, model })

    const assembler = new BlockAssembler()
    const request = { ...options, provider } as GenerateOptions

    try {
      for await (const chunk of this.context.llm.stream(request)) {
        // oxlint-disable-next-line typescript/no-explicit-any
        this.context.emit('deepseek/stream:chunk' as any, chunk)
        assembler.push(chunk)
      }

      const message = assembler.message({
        kind: 'model',
        provider,
        model,
        ...assembler.replayState !== undefined ? { replayState: assembler.replayState } : {},
      })
      const complete: DeepSeekStreamCompleteEvent = {
        message,
        finish: assembler.finish,
        ...assembler.usage !== undefined ? { usage: assembler.usage } : {},
      }
      // oxlint-disable-next-line typescript/no-explicit-any
      this.context.emit('deepseek/stream:complete' as any, complete)
      return message
    } catch (error) {
      const llmError = error instanceof Error && 'failure' in error
        ? (error as LlmError)
        : new LlmError('DeepSeek stream failed', 'TRANSPORT', { cause: error })
      // oxlint-disable-next-line typescript/no-explicit-any
      this.context.emit('deepseek/stream:error' as any, llmError)
      throw llmError
    }
  }
}
