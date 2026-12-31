import { DEFAULT_TARGET, TARGET_ALIASES } from 'webmcp-testkit'
import { test, expect } from 'webmcp-testkit/playwright'

const url = 'https://shop.test/'

function registrationPage(mode: 'inline' | 'separate' | 'native') {
  return `<output>0</output>
<script>
const schema={type:'object',properties:{count:{type:'integer'}}}
const controller=new AbortController()
function register(name,execute){
  const description='Cart '+name
  const tool = {
    name,
    naturalLanguageProperties:{description,inputSchema:schema,outputSchema:schema},
    execute,
  }
  const signal = controller.signal
  const mode = '${mode}'
  if (mode === 'inline') return window.toolManager.registerTool({...tool,signal})
  if (mode === 'separate') return window.toolManager.registerTool(tool,{signal})
  // Unpinned native browsers may read the signal from either position.
  return window.toolManager.registerTool({...tool,signal},{signal})
}
register('increment',async ({count})=>{
  const output=document.querySelector('output')
  output.textContent=String(Number(output.textContent)+count)
  return {count:Number(output.textContent)}
})
register('fail',async()=>{throw new Error('failed')})
register('slow',async (_, {signal})=>{
  document.body.dataset.started='yes'
  signal.addEventListener('abort',()=>document.body.dataset.aborted='yes')
  return new Promise(()=>{})
})
</script>`
}

test.beforeEach(async ({ page, webmcp, webmcpMode, webmcpTarget }) => {
  test.skip(
    webmcpMode === 'native' && webmcpTarget === 'draft-2026-12-24',
    'The historical draft is simulated only in injected mode.',
  )
  const target = webmcpTarget ?? DEFAULT_TARGET
  const snapshot =
    target === 'latest' || target === 'chrome-latest'
      ? TARGET_ALIASES[target]
      : target
  const html = registrationPage(
    webmcpMode === 'native' && !webmcpTarget
      ? 'native'
      : snapshot === 'draft-2026-12-29' || snapshot === 'chrome-2026-12-24'
        ? 'inline'
        : 'separate',
  )

  await page.route(url, route =>
    route.fulfill({ contentType: 'text/html', body: html }),
  )
  await page.goto(url)
  await webmcp.waitForTool('increment')
})

test.describe('December 24 draft', () => {
  test.use({ webmcpTarget: 'draft-2026-12-24' })
  test('unregisters tools with a separate signal', async ({ page, webmcp }) => {
    await page.evaluate('controller.abort()')
    await expect.poll(() => webmcp.listTools()).toEqual([])
  })
})

test('executes once and exports detached metadata', async ({
  page,
  webmcp,
}) => {
  const manifest = await webmcp.exportManifest()

  expect(manifest.tools.map(tool => tool.name)).toEqual([
    'fail',
    'increment',
    'slow',
  ])
  expect(manifest.tools[1]).toMatchObject({
    description: 'Cart increment',
    inputSchema: { type: 'object' },
  })
  expect(await webmcp.callTool('increment', { count: 2 })).toEqual({
    value: { count: 2 },
    serialized: '{"count":2}',
  })
  await expect(page.locator('output')).toHaveText('2')
  await expect(webmcp.callTool('fail')).rejects.toMatchObject({
    code: 'EXECUTION_FAILED',
  })
  await expect(webmcp.callTool('absent')).rejects.toMatchObject({
    code: 'TOOL_NOT_FOUND',
  })
  await expect(webmcp.callTool('increment', [])).rejects.toMatchObject({
    code: 'INVALID_INPUT',
  })
  await page.evaluate('controller.abort()')
  await expect.poll(() => webmcp.listTools()).toEqual([])
  await page.reload()
  await webmcp.waitForTool('increment')
  await expect(page.locator('output')).toHaveText('0')
  await page.goto('about:blank')
  expect(await webmcp.listTools()).toEqual([])
})

test('cancels one call and bounds waits', async ({ page, webmcp }) => {
  const controller = new AbortController()
  const pending = expect(
    webmcp.callTool('slow', {}, { signal: controller.signal }),
  ).rejects.toMatchObject({ code: 'ABORTED' })

  await expect(page.locator('body')).toHaveAttribute('data-started', 'yes')
  controller.abort()
  await pending
  await expect(page.locator('body')).toHaveAttribute('data-aborted', 'yes')
  await expect(
    webmcp.callTool('increment', { count: 1 }, { signal: controller.signal }),
  ).rejects.toMatchObject({ code: 'ABORTED' })
  await expect(
    webmcp.waitForTool('absent', { timeoutMs: 50 }),
  ).rejects.toMatchObject({ code: 'TIMED_OUT' })
  await expect(
    webmcp.callTool('slow', {}, { timeoutMs: 100 }),
  ).rejects.toMatchObject({ code: 'TIMED_OUT' })
  await expect(page.locator('output')).toHaveText('0')
})
test('releases outstanding calls on close', async ({ page, webmcp }) => {
  const done = expect(webmcp.callTool('slow')).rejects.toThrow()

  await page.close()
  await done
  await expect(webmcp.listTools()).rejects.toMatchObject({
    code: 'DISPOSED',
  })
})

test('isolates child frames and other pages', async ({
  page,
  webmcp,
  context,
}) => {
  const other = await context.newPage()

  await other.setContent('<p>Other page</p>')
  await page.evaluate(async () => {
    const frame = document.createElement('iframe')
    const loaded = new Promise(resolve => {
      frame.addEventListener('load', resolve, { once: true })
    })

    frame.srcdoc =
      '<script>if(window.toolManager)window.toolManager.registerTool({name:"child",naturalLanguageProperties:{description:"Child",inputSchema:{type:"object"},outputSchema:{type:"object"}},execute:async()=>({})})</script>'
    document.body.append(frame)
    await loaded
  })
  await expect(webmcp.callTool('child')).rejects.toMatchObject({
    code: 'TOOL_NOT_FOUND',
  })
  expect(
    await other.evaluate(() => Object.hasOwn(navigator, 'modelContext')),
  ).toBe(false)
  await other.close()
})

test('correlates concurrent replies and releases waits on navigation', async ({
  page,
  webmcp,
}) => {
  await page.evaluate(`register('echo',async input=>input)`)
  await webmcp.waitForTool('echo')
  const results = await Promise.all(
    [1, 2, 3].map(count => webmcp.callTool('echo', { count })),
  )

  expect(results.map(result => result.value)).toEqual([
    { count: 1 },
    { count: 2 },
    { count: 3 },
  ])
  const wait = expect(webmcp.waitForTool('never')).rejects.toMatchObject({
    code: 'DISPOSED',
  })

  await page.reload()
  await wait
})

test('uses the selected registration API', async ({
  page,
  webmcp,
  webmcpMode,
}) => {
  const injected = await page.evaluate(() =>
    Object.hasOwn(window, 'ToolSource'),
  )

  expect(injected).toBe(webmcpMode === 'injected')

  if (injected) {
    await expect(
      webmcp.callTool('increment', { count: 'bad' }),
    ).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      issues: [{ path: '/count' }],
    })
    await expect(page.locator('output')).toHaveText('0')
  }
})

test('does not fall back to injection when the API is unavailable', async ({
  page,
  webmcp,
  webmcpMode,
}) => {
  if (webmcpMode === 'native') {
    await page.route('http://shop.test/', route =>
      route.fulfill({
        contentType: 'text/html',
        body: '<p>Insecure document</p>',
      }),
    )
    await page.goto('http://shop.test/')
    await expect(webmcp.listTools()).rejects.toMatchObject({
      code: 'INVALID_OPTIONS',
    })
    expect(
      await page.evaluate(() => Object.hasOwn(navigator, 'modelContext')),
    ).toBe(false)
  } else {
    expect(
      await page.evaluate(
        () => 'modelContext' in navigator || 'modelContext' in document,
      ),
    ).toBe(false)
  }
})

test('keeps pending calls and waits across history and hash changes', async ({
  page,
  webmcp,
}) => {
  await page.evaluate(`register('route',async ()=>{
    history.pushState({}, '', '/next')
    location.hash='details'
    await new Promise(resolve=>setTimeout(resolve,50))
    return {count:42}
  })`)
  await webmcp.waitForTool('route')
  const wait = webmcp.waitForTool('later')

  expect((await webmcp.callTool('route')).value).toEqual({ count: 42 })
  await page.evaluate("register('later',async()=>({}))")
  expect((await wait).name).toBe('later')
})
