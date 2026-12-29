import { expect, test } from 'bun:test'

async function workflow(name: string) {
  const file = Bun.file(
    new URL(`../../.github/workflows/${name}.yml`, import.meta.url),
  )

  return Bun.YAML.parse(await file.text())
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function releaseSteps(workflowData: unknown): unknown[] {
  let value = workflowData

  for (const key of ['jobs', 'release', 'steps']) {
    if (!isRecord(value)) {
      throw new Error('Invalid release workflow')
    }

    value = value[key]
  }

  if (!Array.isArray(value)) {
    throw new Error('Missing release steps')
  }

  return value
}

test('tag publication waits for Playwright and the entire CI matrix on the same commit', async () => {
  const release = await workflow('release')
  const ci = await workflow('ci')

  expect(release).toHaveProperty('on', { push: { tags: ['v*'] } })
  expect(release).toHaveProperty('jobs.ci', {
    uses: './.github/workflows/ci.yml',
    permissions: { contents: 'read' },
  })
  expect(release).toHaveProperty('jobs.release.needs', ['ci'])
  expect(release).not.toHaveProperty('jobs.release.if')
  expect(release).toHaveProperty(
    'jobs.release.steps.0.with.ref',
    '${{ github.sha }}',
  )
  expect(ci).toHaveProperty('on.workflow_call')
  expect(ci).toHaveProperty(
    'jobs.check.steps',
    expect.arrayContaining([{ run: 'pnpm run test:playwright' }]),
  )
  expect(ci).toHaveProperty('jobs.test.needs', ['check'])
  expect(ci).toHaveProperty('jobs.test.strategy.matrix', {
    os: ['ubuntu-latest', 'windows-latest', 'macos-latest'],
    node: ['22.x', '24.x', '26.x'],
  })
  expect(ci).toHaveProperty(
    'jobs.test.steps',
    expect.arrayContaining([{ run: 'pnpm run test' }]),
  )

  for (const job of ['check', 'test']) {
    expect(ci).toHaveProperty(
      `jobs.${job}.steps.0.with.ref`,
      '${{ github.sha }}',
    )
    expect(ci).not.toHaveProperty(`jobs.${job}.continue-on-error`)
    expect(ci).not.toHaveProperty(`jobs.${job}.if`)
  }
})

test('GitHub Release runs only after a successful npm publish', async () => {
  const steps = releaseSteps(await workflow('release'))
  const publish = steps.findIndex(
    step => isRecord(step) && step['run'] === 'pnpm publish --no-git-checks',
  )

  expect(publish).toBeGreaterThanOrEqual(0)
  expect(steps[publish]).toEqual({ run: 'pnpm publish --no-git-checks' })
  expect(steps[publish + 1]).toHaveProperty('run', 'pnpm dlx changelogithub')
  expect(steps[publish + 1]).not.toHaveProperty('if')
})
