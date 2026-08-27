import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Context } from '@deepseek-ai/cordis'
import LlmRuntime, { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { StreamChunk } from '@deepseek-ai/dsh-llm'
import * as LlmDeepSeek from '@deepseek-ai/dsh-llm-deepseek'
import { closeMockServers, mockServer, textEvents } from './mock-server.ts'

let testHome: string

beforeEach(() => {
  testHome = mkdtempSync(join(tmpdir(), 'dsh-llm-deepseek-client-'))
  vi.stubEnv('DSH_HOME', testHome)
})

afterEach(async () => {
  await closeMockServers()
  vi.unstubAllEnvs()
  vi.useRealTimers()
  rmSync(testHome, { recursive: true, force: true })
})

async function harness(baseURL: string, config: object = {}) {
  vi.stubEnv('DEEPSEEK_API_KEY', 'test-key')
  const ctx = new Context()
  await ctx.plugin(LlmRuntime)
  await ctx.plugin(LlmDeepSeek, { baseURL, ...config })
  return ctx
}

describe('DeepSeekClient', () => {
  describe('construction', () => {
    it('throws when llm runtime is missing from context', () => {
      const ctx = new Context()
      expect(() => new LlmDeepSeek.DeepSeekClient(ctx)).toThrow('LlmRuntime not registered')
    })

    it('registers itself as a configurable provider on the runtime', async () => {
      const ctx = await harness('http://localhost:9999')
      void new LlmDeepSeek.DeepSeekClient(ctx)
      const providers = ctx.llm.listProviders()
      expect(providers).toContainEqual(expect.objectContaining({ id: 'deepseek-official', name: 'DeepSeek' }))
    })

    it('exposes its context', async () => {
      const ctx = await harness('http://localhost:9999')
      const client = new LlmDeepSeek.DeepSeekClient(ctx)
      expect(client.context).toBe(ctx)
    })
  })

  describe('stream', () => {
    it('emits deepseek/stream:start and deepseek/stream:complete around a successful text generation', async () => {
      const server = await mockServer([{ kind: 'sse', events: textEvents }])
      const ctx = await harness(server.url)
      const client = new LlmDeepSeek.DeepSeekClient(ctx)

      const startSpy = vi.fn()
      const completeSpy = vi.fn()
      // oxlint-disable-next-line typescript/no-explicit-any
      ctx.on('deepseek/stream:start' as any, startSpy)
      // oxlint-disable-next-line typescript/no-explicit-any
      ctx.on('deepseek/stream:complete' as any, completeSpy)

      const message = await client.stream({
        model: 'deepseek-v4-flash',
        messages: [createUserMessage({
          content: [{ type: 'text', text: 'hi' }],
          source: { kind: 'plugin', plugin: 'test' },
        })],
      })

      expect(message.content).toEqual([{ type: 'text', text: 'hello' }])
      expect(message.role).toBe('assistant')
      expect(message.source).toMatchObject({ provider: 'deepseek-official', model: 'deepseek-v4-flash' })
      expect(startSpy).toHaveBeenCalledTimes(1)
      expect(completeSpy).toHaveBeenCalledTimes(1)
      expect(completeSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          // oxlint-disable-next-line typescript/no-unsafe-assignment
          message: expect.objectContaining({ role: 'assistant', content: [{ type: 'text', text: 'hello' }] }),
          // oxlint-disable-next-line typescript/no-unsafe-assignment
          finish: expect.objectContaining({ kind: 'stop' }),
          // oxlint-disable-next-line typescript/no-unsafe-assignment
          usage: expect.objectContaining({ inputTokens: 3, outputTokens: 1 }),
        }),
      )
    })

    it('emits deepseek/stream:chunk for each text delta', async () => {
      const server = await mockServer([{ kind: 'sse', events: textEvents }])
      const ctx = await harness(server.url)
      const client = new LlmDeepSeek.DeepSeekClient(ctx)

      const chunks: StreamChunk[] = []
      // oxlint-disable-next-line typescript/no-explicit-any
      ctx.on('deepseek/stream:chunk' as any, (chunk: StreamChunk) => { chunks.push(chunk) })

      await client.stream({
        model: 'deepseek-v4-flash',
        messages: [createUserMessage({
          content: [{ type: 'text', text: 'hi' }],
          source: { kind: 'plugin', plugin: 'test' },
        })],
      })

      const textChunks = chunks.filter(
        (c): c is Extract<StreamChunk, { type: 'text-delta' }> => c.type === 'text-delta' && c.text !== undefined,
      )
      expect(textChunks.length).toBeGreaterThan(0)
      expect(textChunks.map(c => c.text).join('')).toBe('hello')
    })

    it('propagates provider errors through deepseek/stream:complete with error finish', async () => {
      const server = await mockServer([
        {
          kind: 'http-error',
          status: 429,
          body: JSON.stringify({ error: { message: 'rate limited', type: 'rate_limit', code: 'rate_limit_exceeded' } }),
        },
      ])
      const ctx = await harness(server.url)
      const client = new LlmDeepSeek.DeepSeekClient(ctx)

      const completeSpy = vi.fn()
      // oxlint-disable-next-line typescript/no-explicit-any
      ctx.on('deepseek/stream:complete' as any, completeSpy)

      const message = await client.stream({
        model: 'deepseek-v4-flash',
        messages: [createUserMessage({
          content: [{ type: 'text', text: 'hi' }],
          source: { kind: 'plugin', plugin: 'test' },
        })],
      })

      // Adapter errors become a finish-error chunk, not a thrown exception.
      // adapterFailureChunk sets a plain error finish without a replay envelope,
      // so the assembler message source carries only provider/model attribution.
      expect(message.role).toBe('assistant')
      expect(message.content).toEqual([])
      expect(message.source).toEqual({
        kind: 'model',
        provider: 'deepseek-official',
        model: 'deepseek-v4-flash',
      })

      expect(completeSpy).toHaveBeenCalledTimes(1)
      expect(completeSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          // oxlint-disable-next-line typescript/no-unsafe-assignment
          message: expect.objectContaining({
            role: 'assistant',
            content: [],
            source: {
              kind: 'model',
              provider: 'deepseek-official',
              model: 'deepseek-v4-flash',
            },
          }),
          // oxlint-disable-next-line typescript/no-unsafe-assignment
          finish: expect.objectContaining({
            kind: 'error',
            // oxlint-disable-next-line typescript/no-unsafe-assignment
            failure: expect.objectContaining({ code: 'RATE_LIMIT' }),
          }),
        }),
      )
    })
  })

  describe('tool calls', () => {
    it('assembles tool call deltas into the returned assistant message', async () => {
      const server = await mockServer([{
        kind: 'sse',
        events: [
          JSON.stringify({
            choices: [{
              delta: {
                tool_calls: [{
                  index: 0,
                  id: 'call_1',
                  type: 'function',
                  function: { name: 'get_weather', arguments: '{"city":"Paris"}' },
                }],
              },
            }],
          }),
          JSON.stringify({
            choices: [{ delta: {}, finish_reason: 'tool_calls' }],
            usage: { prompt_tokens: 10, completion_tokens: 5 },
          }),
          '[DONE]',
        ],
      }])
      const ctx = await harness(server.url)
      const client = new LlmDeepSeek.DeepSeekClient(ctx)

      const message = await client.stream({
        model: 'deepseek-v4-flash',
        messages: [createUserMessage({
          content: [{ type: 'text', text: 'weather?' }],
          source: { kind: 'plugin', plugin: 'test' },
        })],
        tools: [{ name: 'get_weather', description: 'get weather', parameters: { type: 'object', properties: { city: { type: 'string' } } } }],
      })

      expect(message.role).toBe('assistant')
      const toolCalls = message.content.filter((b): b is import('@deepseek-ai/dsh-llm').ToolCallBlock => b.type === 'tool-call')
      expect(toolCalls).toHaveLength(1)
      expect(toolCalls[0]?.name).toBe('get_weather')
      expect(toolCalls[0]?.id).toBe('call_1')
      expect(toolCalls[0]?.arguments).toBe('{"city":"Paris"}')
    })
  })
})
