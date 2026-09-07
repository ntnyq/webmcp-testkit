/* oxlint-disable oxc/no-this-in-exported-function -- Test runners explicitly bind the matcher context. */

interface ToolMatcherContext {
  isNot?: boolean
}

export function toHaveTool(
  this: ToolMatcherContext,
  received: unknown,
  name: string,
) {
  if (
    !Array.isArray(received) ||
    received.some(tool => !tool || typeof tool.name !== 'string')
  ) {
    throw new TypeError('toHaveTool expects metadata from webmcp.listTools()')
  }
  const names = received.map(tool => tool.name)
  return {
    pass: names.includes(name),
    message: () =>
      `Expected tools ${this.isNot ? 'not ' : ''}to include ${name}; discovered: ${names.join(', ') || '(none)'}`,
    actual: names,
    expected: name,
  }
}
