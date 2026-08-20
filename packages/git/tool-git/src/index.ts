/**
 * Git tool for dsh: exposes git operations (status, diff, commit, branch, log,
 * push, pull) as model-facing tools over the shell capability.
 * @module @deepseek-ai/dsh-tool-git
 */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { ShellExecRequest } from '@deepseek-ai/dsh-shell'

export const name = 'tool-git'
export const inject = ['tools', 'shell', 'systemPrompt']

export function apply(ctx: Context): void {
  const shell = ctx.get('shell')
  if (!shell) return

  const runGit = async (args: string[]): Promise<{ output: string }> => {
    const request: ShellExecRequest = {
      command: `git ${args.join(' ')}`,
      timeoutMs: 30000,
    }
    const spec = shell.resolve(request)
    const result = await shell.run(spec)
    return {
      output:
        result.stdout.text +
        (result.stderr.text ? `\n[stderr]: ${result.stderr.text}` : ''),
    }
  }

  // git_status tool
  ctx.tools.register(defineTool({
    name: 'git_status',
    description: 'Show the working tree status. Displays paths that are modified, staged, untracked, etc.',
    parameters: {},
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          output: { type: 'string' },
        },
      },
      render: (_args, value) => [{ type: 'text', text: (value as { output: string }).output }],
    },
    async execute() {
      return runGit(['status', '--short', '--branch'])
    },
  }))

  // git_diff tool
  ctx.tools.register(defineTool({
    name: 'git_diff',
    description: 'Show changes between commits, the commit and working tree, etc.',
    parameters: {
      cached: { type: 'boolean', description: 'Show staged changes (git diff --cached).' },
      path: { type: 'string', description: 'Optional path to limit the diff to.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          output: { type: 'string' },
        },
      },
      render: (_args, value) => [{ type: 'text', text: (value as { output: string }).output }],
    },
    async execute(args) {
      const cmd = ['diff']
      if (args.cached === true) cmd.push('--cached')
      if (typeof args.path === 'string' && args.path.length > 0) cmd.push('--', args.path)
      return runGit(cmd)
    },
  }))

  // git_commit tool
  ctx.tools.register(defineTool({
    name: 'git_commit',
    description: 'Record changes to the repository with a commit message.',
    parameters: {
      message: { type: 'string', required: true, description: 'The commit message.' },
      add_all: { type: 'boolean', description: 'Stage all changes before committing.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          output: { type: 'string' },
        },
      },
      render: (_args, value) => [{ type: 'text', text: (value as { output: string }).output }],
    },
    async execute(args) {
      if (args.add_all === true) {
        await runGit(['add', '.'])
      }
      const message = typeof args.message === 'string' ? args.message : ''
      return runGit(['commit', '-m', `"${message}"`])
    },
  }))

  // git_branch tool
  ctx.tools.register(defineTool({
    name: 'git_branch',
    description: 'List, create, or delete branches.',
    parameters: {
      action: { type: 'string', required: true, description: "One of 'list', 'create', or 'delete'." },
      name: { type: 'string', description: 'Branch name (required for create/delete).' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          output: { type: 'string' },
        },
      },
      render: (_args, value) => [{ type: 'text', text: (value as { output: string }).output }],
    },
    async execute(args) {
      const cmd = ['branch']
      const action = args.action
      if (action === 'list') {
        cmd.push('-a')
      } else if (action === 'create') {
        if (typeof args.name !== 'string' || args.name.length === 0) {
          throw new Error('name is required for create')
        }
        cmd.push(args.name)
      } else if (action === 'delete') {
        if (typeof args.name !== 'string' || args.name.length === 0) {
          throw new Error('name is required for delete')
        }
        cmd.push('-d', args.name)
      }
      return runGit(cmd)
    },
  }))

  // git_log tool
  ctx.tools.register(defineTool({
    name: 'git_log',
    description: 'Show commit logs.',
    parameters: {
      count: { type: 'number', description: 'Number of commits to show.' },
      oneline: { type: 'boolean', description: 'Show one line per commit.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          output: { type: 'string' },
        },
      },
      render: (_args, value) => [{ type: 'text', text: (value as { output: string }).output }],
    },
    async execute(args) {
      const cmd = ['log']
      if (args.oneline !== false) cmd.push('--oneline')
      const count = typeof args.count === 'number' && Number.isFinite(args.count) ? args.count : 10
      cmd.push(`-${count}`)
      return runGit(cmd)
    },
  }))

  // git_push tool
  ctx.tools.register(defineTool({
    name: 'git_push',
    description: 'Push commits to a remote repository.',
    parameters: {
      remote: { type: 'string', description: 'Remote name (defaults to origin).' },
      branch: { type: 'string', description: 'Branch name.' },
      force: { type: 'boolean', description: 'Force push.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          output: { type: 'string' },
        },
      },
      render: (_args, value) => [{ type: 'text', text: (value as { output: string }).output }],
    },
    async execute(args) {
      const cmd = ['push']
      if (args.force === true) cmd.push('--force')
      cmd.push(typeof args.remote === 'string' && args.remote.length > 0 ? args.remote : 'origin')
      if (typeof args.branch === 'string' && args.branch.length > 0) cmd.push(args.branch)
      return runGit(cmd)
    },
  }))

  // git_pull tool
  ctx.tools.register(defineTool({
    name: 'git_pull',
    description: 'Pull changes from a remote repository.',
    parameters: {
      remote: { type: 'string', description: 'Remote name (defaults to origin).' },
      branch: { type: 'string', description: 'Branch name.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          output: { type: 'string' },
        },
      },
      render: (_args, value) => [{ type: 'text', text: (value as { output: string }).output }],
    },
    async execute(args) {
      const cmd = ['pull']
      cmd.push(typeof args.remote === 'string' && args.remote.length > 0 ? args.remote : 'origin')
      if (typeof args.branch === 'string' && args.branch.length > 0) cmd.push(args.branch)
      return runGit(cmd)
    },
  }))

  // System prompt guidance
  ctx.systemPrompt.section({
    name: 'tool:git',
    order: 110,
    text: 'Use git tools for version control operations. Always check git_status before committing. Use descriptive commit messages.',
  })
}
