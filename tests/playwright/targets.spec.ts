import { expect, test } from 'webmcp-testkit/playwright'

for (const target of [
  'draft-2026-12-10',
  'chrome-2026-12-13',
  'chrome-latest',
  'draft-2026-12-18',
  'latest',
] as const) {
  const usesSource = target === 'latest' || target === 'chrome-latest'

  test.describe(target, () => {
    test.use({ webmcpTarget: target })
    test.skip(({ webmcpMode }) => webmcpMode !== 'injected')
    test('exposes the same contract before and after navigation', async ({
      page,
      webmcp,
    }) => {
      await page.route('https://shop.test/', route =>
        route.fulfill({ contentType: 'text/html', body: '<p>Shop</p>' }),
      )

      for (const url of ['about:blank', 'https://shop.test/']) {
        await page.goto(url)
        const result: unknown = await page.evaluate(`(async()=>{
          const manager=window.toolManager
          const context=document.modelContext
          const metadata={description:'Read',inputSchema:{},outputSchema:{}}
          await (manager??context).registerTool({name:'read',execute:()=>({count:2}),...(manager?{naturalLanguageProperties:metadata}:metadata)})
          let tool
          if (context) [tool]=await context.getTools()
          else {
            const source=new ToolSource(window)
            if(source.tools.length || source.source!==window) throw Error('Initial source')
            await new Promise(resolve=>source.onchange=resolve)
            if(!Object.isFrozen(source.tools)) throw Error('Mutable source')
            tool=source.tools[0]
          }
          return [!!manager,!!context,typeof window.ToolSource,tool.source===window,await (tool.execute?tool.execute():context.executeTool(tool))]
        })()`)

        expect(result).toEqual([
          usesSource || target === 'draft-2026-12-18',
          !usesSource,
          usesSource ? 'function' : 'undefined',
          true,
          usesSource ? { count: 2 } : '{"count":2}',
        ])
        expect((await webmcp.callTool('read')).value).toEqual({ count: 2 })
      }
    })
  })
}

test('maps latest callback failures and undefined results', async ({
  page,
  webmcp,
  webmcpMode,
}) => {
  test.skip(webmcpMode !== 'injected')
  expect(await webmcp.listTools()).toEqual([])
  const result: unknown = await page.evaluate(`(async()=>{
 const controller=new AbortController()
 const source=new ToolSource(window,{signal:controller.signal})
 await toolManager.registerTool({name:'run', naturalLanguageProperties:{description:'Run',inputSchema:{},outputSchema:{},annotations:{effectHint:'none'}},execute:({fail})=>{if(fail) throw {message:'failed',code:12}}})
 const [tool]=source.tools
 const value=await tool.execute()
 try{await tool.execute({fail:true})}catch(error){
 controller.abort()
 return [value,error instanceof ToolExecutionError,error.name,error.message,error.cause.code,tool.annotations.audienceHint,source.tools.length]
 }
 })()`)

  expect(result).toEqual([
    null,
    true,
    'ToolExecutionError',
    'failed',
    12,
    'unknown',
    0,
  ])
})

test.describe('explicit native capability checks', () => {
  test.use({ webmcpTarget: 'chrome-2026-12-13' })
  test.skip(({ webmcpMode }) => webmcpMode !== 'native')
  test('checks document methods in each document', async ({ page, webmcp }) => {
    await page.route('https://shop.test/', route =>
      route.fulfill({ contentType: 'text/html', body: '<p>Shop</p>' }),
    )
    await page.goto('https://shop.test/')
    expect(await webmcp.listTools()).toEqual([])
    await page.evaluate(
      "Object.defineProperty(document.modelContext,'executeTool',{value:undefined})",
    )
    await expect(webmcp.listTools()).rejects.toThrow(
      /chrome-2026-12-13.*executeTool/u,
    )
  })
})

test('detects native document registration without a window manager', async ({
  webmcpMode,
  page,
  webmcp,
}) => {
  test.skip(webmcpMode !== 'native')
  await page.route('https://shop.test/', route =>
    route.fulfill({ contentType: 'text/html', body: '<p>Shop</p>' }),
  )
  await page.goto('https://shop.test/')
  await page.evaluate(() => {
    Object.defineProperty(window, 'toolManager', { value: undefined })
  })
  expect(await webmcp.listTools()).toEqual([])
})

test.describe('Chromium source discovery', () => {
  test.use({ webmcpTarget: 'chrome-latest' })
  test('uses the inline signal across source updates', async ({
    page,
    webmcp,
    webmcpMode,
  }) => {
    test.skip(webmcpMode !== 'injected')
    expect(await webmcp.listTools()).toEqual([])
    const result: unknown = await page.evaluate(`(async()=>{
      const source=new ToolSource(window)
      const inline=new AbortController()
      const extra=new AbortController()
      await toolManager.registerTool({name:'count',execute:()=>2,signal:inline.signal},{signal:extra.signal})
      extra.abort()
      await Promise.resolve()
      const [tool]=source.tools
      const count=await tool.execute()
      inline.abort()
      await Promise.resolve()
      return [count,source.tools.length]
    })()`)

    expect(result).toEqual([2, 0])
    expect(await webmcp.listTools()).toEqual([])
  })
  test('requires ToolSource when explicitly selected', async ({
    page,
    webmcp,
    webmcpMode,
  }) => {
    test.skip(webmcpMode !== 'native')
    await page.route('https://shop.test/', route =>
      route.fulfill({ contentType: 'text/html', body: '<p>Shop</p>' }),
    )
    await page.goto('https://shop.test/')
    await page.evaluate(() => {
      Object.defineProperty(window, 'ToolSource', { value: undefined })
    })
    await expect(webmcp.listTools()).rejects.toThrow(
      /chrome-2026-12-24.*window.ToolSource/u,
    )
  })
})
