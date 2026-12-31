import { expect, test } from 'webmcp-testkit/playwright'

test.beforeEach(async ({ page, webmcp }) => {
  await page.route('https://shop.test/**', route =>
    route.fulfill({
      contentType: 'text/html',
      body: `<script>if (window !== top) toolManager.registerTool({name:'local',naturalLanguageProperties:{description:'Local',inputSchema:{},outputSchema:{}}, execute:()=>4})</script>`,
    }),
  )
  await page.goto('https://shop.test/')
  expect(await webmcp.listTools()).toEqual([])
})

test.describe('injected frames', () => {
  test.skip(({ webmcpMode }) => webmcpMode !== 'injected')

  test('accepts inherited origins and rejects opaque frames', async ({
    page,
    webmcp,
  }) => {
    await page.setContent(`<iframe name="inherited" srcdoc="<p>child</p>"></iframe>
      <iframe name="opaque" sandbox="allow-scripts" srcdoc="<p>child</p>"></iframe>`)
    const inherited = page.frame('inherited')
    const opaque = page.frame('opaque')

    if (!inherited || !opaque) {
      throw new Error('Missing frame')
    }

    expect(await (await webmcp.forFrame(inherited)).listTools()).toEqual([])
    await expect(webmcp.forFrame(opaque)).rejects.toMatchObject({
      code: 'INVALID_OPTIONS',
    })
  })

  test('filters frame tools and invalidates the client on navigation', async ({
    page,
    webmcp,
  }) => {
    await page.route('https://vendor.test/**', route =>
      route.fulfill({
        contentType: 'text/html',
        body: `<script>
    for (const name of ['public','private']) toolManager.registerTool({
      name, naturalLanguageProperties:{description:name,inputSchema:{},outputSchema:{}}, execute:()=>name,
      exposedToOrigins:name==='public'?['https://shop.test']:[]
    })
  </script>`,
      }),
    )
    await page.setContent(
      '<iframe name="local" src="/child"></iframe><iframe name="remote" src="https://vendor.test/"></iframe>',
    )
    const remote = page.frame('remote')
    const local = page.frame('local')

    if (!local || !remote) {
      throw new Error('Missing frame')
    }

    expect(await webmcp.listTools()).toEqual([])
    const child = await webmcp.forFrame(local)

    await local.evaluate(() => history.pushState({}, '', '/changed'))
    expect((await child.callTool('local')).value).toBe(4)
    await expect(webmcp.forFrame(remote)).rejects.toMatchObject({
      code: 'INVALID_OPTIONS',
    })
    const client = await webmcp.forFrame(remote, {
      fromOrigins: ['https://vendor.test'],
    })

    expect(
      (await client.exportManifest()).tools.map(tool => tool.name),
    ).toEqual(['public'])
    expect((await client.callTool('public')).value).toBe('public')
    await expect(client.callTool('private')).rejects.toMatchObject({
      code: 'TOOL_NOT_FOUND',
    })
    const pending = expect(client.waitForTool('later')).rejects.toMatchObject({
      code: 'DISPOSED',
    })

    await remote.goto('https://vendor.test/new')
    await pending
    await expect(client.listTools()).rejects.toMatchObject({ code: 'DISPOSED' })
    await page.locator('[name=local]').evaluate(node => node.remove())
    await expect(child.listTools()).rejects.toMatchObject({ code: 'DISPOSED' })
  })
})
