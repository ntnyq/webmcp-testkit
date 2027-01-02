import { expect, test } from 'webmcp-testkit/playwright'

const form = `<form toolname="order" tooldescription="Order items" toolautosubmit>
<input name="qty" type="number" min="1" required toolparamdescription="Amount">
<select name="sku"><option>apple</option><option>pear</option></select>
<input type="checkbox" name="gift">
<input disabled name="ignored"><input type="hidden" name="token" value="secret">
<button>Confirm</button></form>
<script>
document.querySelector('form').onsubmit = event => {
  event.preventDefault()
  if(event.agentInvoked) event.respondWith(Promise.resolve(Object.fromEntries(new FormData(event.target))))
}
</script>`

test.beforeEach(async ({ page, webmcp }) => {
  await page.route('https://shop.test/**', route =>
    route.fulfill({ contentType: 'text/html', body: form }),
  )
  await page.goto('https://shop.test/')
  await webmcp.waitForTool('order')
})

test('submits a declarative form in the selected backend', async ({
  webmcp,
}) => {
  expect((await webmcp.callTool('order', { qty: 2 })).value).toMatchObject({
    qty: '2',
  })
})

test.describe('injected registry', () => {
  test.skip(({ webmcpMode }) => webmcpMode !== 'injected')
  test('validates fields before filling and responds to automatic submission', async ({
    page,
    webmcp,
  }) => {
    const metadata = await webmcp.waitForTool('order')

    expect(metadata.inputSchema).toMatchObject({
      required: ['qty'],
      properties: {
        qty: { type: 'number', minimum: 1, description: 'Amount' },
        sku: { enum: ['apple', 'pear'] },
        gift: { type: 'boolean' },
      },
    })
    expect(JSON.stringify(metadata)).not.toMatch(/token|ignored|secret/u)

    for (const input of [
      {},
      { qty: 0 },
      { qty: 1, sku: 'bad' },
      { qty: 1, token: 'new' },
    ]) {
      await expect(webmcp.callTool('order', input)).rejects.toMatchObject({
        code: 'INVALID_INPUT',
      })
    }

    await expect(page.locator('[name=qty]')).toHaveValue('')
    expect(
      (await webmcp.callTool('order', { qty: 2, sku: 'pear', gift: true }))
        .value,
    ).toEqual({ qty: '2', sku: 'pear', gift: 'on', token: 'secret' })
    await page
      .locator('form')
      .evaluate(node => node.setAttribute('toolname', 'changed'))
    await webmcp.waitForTool('changed')
    await expect(webmcp.callTool('order')).rejects.toMatchObject({
      code: 'TOOL_NOT_FOUND',
    })
    await page.locator('form').evaluate(node => node.remove())
    expect(await webmcp.listTools()).toEqual([])
  })

  test('waits for manual confirmation and releases cancelled submissions', async ({
    page,
    webmcp,
  }) => {
    await page
      .locator('form')
      .evaluate(node => node.removeAttribute('toolautosubmit'))
    await expect(
      webmcp.callTool('order', { qty: 1 }, { timeoutMs: 100 }),
    ).rejects.toMatchObject({ code: 'TIMED_OUT' })
    const call = webmcp.callTool('order', { qty: 3 })

    await expect(page.locator('[name=qty]')).toHaveValue('3')
    await page.getByRole('button').click()
    expect((await call).value).toMatchObject({ qty: '3' })
  })

  test('cancels pending responses and releases the form for another call', async ({
    page,
    webmcp,
  }) => {
    await page.evaluate(`document.querySelector('form').onsubmit = event => {
      event.preventDefault()
      event.respondWith(new Promise(()=>{}))
    }`)
    const controller = new AbortController()
    const pending = expect(
      webmcp.callTool('order', { qty: 5 }, { signal: controller.signal }),
    ).rejects.toMatchObject({ code: 'ABORTED' })

    await expect(page.locator('[name=qty]')).toHaveValue('5')
    controller.abort()
    await pending
    await page.evaluate("document.querySelector('form').onsubmit = null")
    expect((await webmcp.callTool('order', { qty: 6 })).value).toBeNull()
  })

  test('maps choice groups and tracks controls added after installation', async ({
    page,
    webmcp,
  }) => {
    await page.setContent(`<form toolname="options" tooldescription="Choose options" toolautosubmit>
      <input type="radio" name="size" value="S"><input type="radio" name="size" value="M">
      <input type="checkbox" name="extras" value="a"><input type="checkbox" name="extras" value="b">
      <select name="colors" multiple><option>red</option><option>blue</option></select>
    </form>`)
    await webmcp.waitForTool('options')
    await expect(
      webmcp.callTool('options', { size: 'L' }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await webmcp.callTool('options', {
      size: 'M',
      extras: ['b'],
      colors: ['blue'],
    })
    await expect(page.locator('[value="M"]')).toBeChecked()
    await expect(page.locator('[value="b"]')).toBeChecked()
    await expect(page.locator('select')).toHaveValues(['blue'])
  })

  test('rejects values outside default range bounds before filling any fields', async ({
    page,
    webmcp,
  }) => {
    await page.setContent(`<form toolname="settings" tooldescription="Settings" toolautosubmit>
      <input name="note" value="original">
      <input type="range" name="volume" value="40">
      <input type="range" name="low" min="-10">
      <input type="range" name="high" max="200">
    </form>`)
    const metadata = await webmcp.waitForTool('settings')

    for (const volume of [-1, 150]) {
      await expect(
        webmcp.callTool('settings', { note: 'changed', volume }),
      ).rejects.toMatchObject({ code: 'INVALID_INPUT' })
      await expect(page.locator('[name=note]')).toHaveValue('original')
      await expect(page.locator('[name=volume]')).toHaveValue('40')
    }

    expect(metadata.inputSchema).toMatchObject({
      properties: {
        volume: { type: 'number', minimum: 0, maximum: 100 },
        low: { minimum: -10, maximum: 100 },
        high: { minimum: 0, maximum: 200 },
      },
    })

    for (const volume of [0, 100]) {
      await webmcp.callTool('settings', { volume })
      await expect(page.locator('[name=volume]')).toHaveValue(String(volume))
    }
  })

  test('rejects a missing required checkbox before filling any fields', async ({
    page,
    webmcp,
  }) => {
    await page.setContent(`<form toolname="options" tooldescription="Choose options" toolautosubmit>
      <input name="note" value="original">
      <input type="checkbox" name="extras" value="a" required checked>
      <input type="checkbox" name="extras" value="b">
    </form>`)
    await webmcp.waitForTool('options')

    await expect(
      webmcp.callTool('options', { note: 'changed', extras: ['b'] }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(page.locator('[name=note]')).toHaveValue('original')
    await expect(page.locator('[value="a"]')).toBeChecked()
    await expect(page.locator('[value="b"]')).not.toBeChecked()

    await webmcp.callTool('options', { extras: ['a', 'b'] })
    await expect(page.locator('[value="b"]')).toBeChecked()
  })

  test('validates each distinct required checkbox value', async ({
    page,
    webmcp,
  }) => {
    await page.setContent(`<form toolname="options" tooldescription="Choose options" toolautosubmit>
      <input type="checkbox" name="extras" value="a">
      <input type="checkbox" name="extras" value="b" required>
      <input type="checkbox" name="extras" value="b" required>
      <input type="checkbox" name="extras" value="c" required>
    </form>`)
    const metadata = await webmcp.waitForTool('options')

    expect(metadata.inputSchema).toMatchObject({
      required: ['extras'],
      properties: {
        extras: {
          allOf: [{ contains: { const: 'b' } }, { contains: { const: 'c' } }],
        },
      },
    })

    for (const extras of [[], ['a', 'b'], ['a', 'c']]) {
      await expect(
        webmcp.callTool('options', { extras }),
      ).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    }

    await webmcp.callTool('options', { extras: ['c', 'b'] })
    await expect(page.locator('[name=extras]:checked')).toHaveCount(3)
  })

  test('accepts delegated responses and controls named elements', async ({
    page,
    webmcp,
  }) => {
    await page.setContent(`<form toolname="search" tooldescription="Find" toolautosubmit>
      <input name="elements" required><select name="optional"></select>
      <select name="colors" multiple required><option>red</option></select>
    </form>
    <script>
      document.addEventListener('submit', event => {
        event.preventDefault()
        event.respondWith(Promise.resolve(new FormData(event.target).get('elements')))
      })
    </script>`)
    await webmcp.waitForTool('search')
    await expect(
      webmcp.callTool('search', { elements: 'apple', colors: [] }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(page.locator('[name=elements]')).toHaveValue('')
    expect(
      (await webmcp.callTool('search', { elements: 'pear', colors: ['red'] }))
        .value,
    ).toBe('pear')
  })
})

test.describe('injected submission and observation', () => {
  test.skip(({ webmcpMode }) => webmcpMode !== 'injected')

  test('suppresses navigation even when propagation stops in capture', async ({
    page,
    webmcp,
  }) => {
    const requests: string[] = []

    page.on('request', request => requests.push(request.url()))
    await page.evaluate(`document.forms[0].action='/sent'
      window.addEventListener('submit', event => event.stopImmediatePropagation(), true)`)
    expect((await webmcp.callTool('order', { qty: 1 })).value).toBeNull()
    await page.evaluate(
      () =>
        new Promise(resolve => {
          requestAnimationFrame(resolve)
        }),
    )
    expect(requests).toEqual([])
    expect(page.url()).toBe('https://shop.test/')
  })

  test('requires application cancellation for delegated responses', async ({
    page,
    webmcp,
  }) => {
    await page.evaluate(`document.forms[0].onsubmit=null
      document.addEventListener('submit', event => {
        try {
          event.respondWith('invalid')
        } catch (error) {
          event.preventDefault()
          event.respondWith(error.name)
        }
      })`)
    expect((await webmcp.callTool('order', { qty: 1 })).value).toBe(
      'InvalidStateError',
    )
  })

  test('handles shadowed native methods and isolates malformed forms', async ({
    page,
    webmcp,
  }) => {
    await page.evaluate(() => {
      const bad = document.createElement('form')

      bad.setAttribute('toolname', 'bad')
      bad.setAttribute('tooldescription', 'Malformed')
      const input = document.createElement('input')

      Object.defineProperty(input, 'name', {
        get() {
          throw new Error('bad control')
        },
      })
      bad.append(input)
      document.body.append(bad)
      document.body.insertAdjacentHTML(
        'beforeend',
        `<form toolname="safe" tooldescription="Safe" toolautosubmit>
        <input name="getAttribute"><input name="hasAttribute"><input name="addEventListener">
        <input name="isConnected"><input name="requestSubmit"></form>`,
      )
    })
    await webmcp.waitForTool('safe')
    expect(
      (await webmcp.callTool('safe', { getAttribute: 'ok' })).value,
    ).toBeNull()
    await expect(page.locator('[name=getAttribute]')).toHaveValue('ok')
  })

  test('limits schema reads to affected owners among 1000 controls', async ({
    page,
    webmcp,
  }) => {
    await page.setContent(
      `${Array.from(
        { length: 20 },
        (_, i) =>
          `<form id="f${i}" toolname="f${i}" tooldescription="Form">${'<input name="a">'.repeat(50)}</form>`,
      ).join(
        '',
      )}<fieldset><input name="external" form="f1"></fieldset><p>original</p>`,
    )
    await webmcp.waitForTool('f19')
    const counts = await page.evaluate(async () => {
      const owners = new Set<string>()
      const descriptor = Object.getOwnPropertyDescriptor(
        HTMLFormElement.prototype,
        'elements',
      )!

      Object.defineProperty(HTMLFormElement.prototype, 'elements', {
        ...descriptor,
        get(this: HTMLFormElement) {
          owners.add(this.id)

          const controls: unknown = descriptor.get!.call(this)

          return controls
        },
      })

      try {
        document.querySelector('p')!.firstChild!.textContent = 'changed'
        document.body.className = 'unrelated'
        await Promise.resolve()
        const unrelated = owners.size

        document.querySelector('fieldset')!.disabled = true
        await Promise.resolve()

        return {
          unrelated,
          owners: [...owners],
        }
      } finally {
        Object.defineProperty(HTMLFormElement.prototype, 'elements', descriptor)
      }
    })

    expect(counts).toEqual({ unrelated: 0, owners: ['f1'] })
    expect(
      (await webmcp.waitForTool('f1')).inputSchema?.['properties'],
    ).not.toHaveProperty('external')
    await page.evaluate(() => {
      document.querySelector('fieldset')!.disabled = false
      document.querySelector('[form]')!.setAttribute('form', 'f2')
    })
    expect(
      (await webmcp.waitForTool('f2')).inputSchema?.['properties'],
    ).toHaveProperty('external')
    await page.locator('[form]').evaluate(node => node.remove())
    expect(
      (await webmcp.waitForTool('f2')).inputSchema?.['properties'],
    ).not.toHaveProperty('external')
  })
})
