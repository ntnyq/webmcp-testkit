import { expect } from '@rstest/core'
import { createWebMcpTest, test, webMcpMatchers } from 'webmcp-testkit/rstest'
import { options, verifyIsolation, verifyOptions } from '../runnerContract.ts'

expect.extend(webMcpMatchers)

for (const id of [1, 2]) {
  test.concurrent(`isolated registry ${id}`, async ({ webmcp }) => {
    await verifyIsolation(webmcp, id)
    expect(webmcp).toHaveTool('identity')
    expect(webmcp).toHaveCalledToolTimes('identity', 1)
    expect(webmcp).toHaveSucceededToolCall('identity')
    expect(webmcp).toBeIdle()
    expect(webmcp.listTools()).toHaveTool('identity')
    expect(webmcp.listTools()).not.toHaveTool('missing')
    expect(() => expect(webmcp.listTools()).toHaveTool('missing')).toThrow(
      /discovered: identity/u,
    )
  })
}

const configured = createWebMcpTest(options).extend<{ label: string }>({
  label: 'configured',
})

configured('custom validator and timeout', async ({ webmcp, label }) => {
  expect(label).toBe('configured')
  await verifyOptions(webmcp)
})
