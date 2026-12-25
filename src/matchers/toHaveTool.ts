/* oxlint-disable oxc/no-this-in-exported-function -- Test runners explicitly bind the matcher context. */

interface ToolMatcherContext {
  isNot?: boolean
}

export function toHaveTool(
  this: ToolMatcherContext,
  received: unknown,
  name: string,
) {
  if (!Array.isArray(received)) {
    throw new TypeError('toHaveTool expects metadata from webmcp.listTools()')
  }

  const names = received.map((tool: unknown) => {
    if (
      typeof tool !== 'object' ||
      tool === null ||
      !('name' in tool) ||
      typeof tool.name !== 'string'
    ) {
      throw new TypeError('toHaveTool expects metadata from webmcp.listTools()')
    }

    return tool.name
  })
  const negation = this.isNot === true ? 'not ' : ''

  return {
    pass: names.includes(name),
    message() {
      return `Expected tools ${negation}to include ${name}; discovered: ${names.join(', ') || '(none)'}`
    },
    actual: names,
    expected: name,
  }
}
