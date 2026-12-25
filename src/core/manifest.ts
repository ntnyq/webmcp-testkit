import { isRecord, serializeJson } from './json.js'
import type { ToolManifest, ToolManifestDiff, ToolMetadata } from './types.js'

/**
 * Compatibility category for a single change.
 */
type Severity = keyof ToolManifestDiff

/**
 * Sort object keys recursively without reordering tuple schemas or literal arrays.
 * Object.fromEntries preserves an own "__proto__" property.
 * @param value - Metadata in discovery order.
 * @returns A detached list with recursively sorted object keys.
 */
function sortObjectKeys(value: readonly ToolMetadata[]): readonly ToolMetadata[]
/**
 * Recursively sorts object keys in a JSON value.
 * @param value - Nested field or array item.
 * @returns A copy with array order preserved.
 */
function sortObjectKeys(value: unknown): unknown

function sortObjectKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortObjectKeys)
  }

  if (isRecord(value)) {
    return Object.fromEntries(
      Object.keys(value)
        .toSorted()
        .map(key => [key, sortObjectKeys(value[key])]),
    )
  }

  return value
}

/**
 * Copy the registry's sorted metadata into a portable versioned snapshot.
 * @param tools - Metadata in tool name order.
 * @returns A version 1 manifest preserving the supplied tool order.
 */
export function createManifest(tools: readonly ToolMetadata[]): ToolManifest {
  return {
    version: 1,
    tools: sortObjectKeys(tools),
  }
}

/**
 * Index a detached copy so diagnostics cannot mutate either baseline.
 * @param manifest - Baseline or candidate snapshot.
 * @returns Copied metadata indexed by exact tool name.
 * @throws TypeError for unsupported versions, invalid lists or duplicate or non-string names.
 */
function indexManifest(manifest: ToolManifest) {
  if (!Object.is(manifest.version, 1) || !Array.isArray(manifest.tools)) {
    throw new TypeError('Expected a version 1 tool manifest')
  }

  const index = new Map<string, ToolMetadata>()

  for (const tool of createManifest(manifest.tools).tools) {
    if (typeof tool.name !== 'string' || index.has(tool.name)) {
      throw new TypeError('Expected unique tool names in manifest')
    }

    index.set(tool.name, tool)
  }

  return index
}

/**
 * Include inherited object member names only when explicitly present in JSON.
 * @param value - Schema or property map.
 * @param key - Member name, including names such as __proto__.
 * @returns The own value or undefined if the member is absent.
 */
function getOwnValue(value: Record<string, unknown>, key: string) {
  return Object.hasOwn(value, key) ? value[key] : undefined
}

/**
 * Enumerate changed or unchanged keys once in stable order.
 * @param left - Baseline object.
 * @param right - Candidate object.
 * @returns The sorted union of own enumerable string keys.
 */
function getSortedKeys(
  left: Record<string, unknown>,
  right: Record<string, unknown>,
) {
  return [...new Set([...Object.keys(left), ...Object.keys(right)])].toSorted()
}

/**
 * Append a JSON Pointer token, including arbitrary schema property names.
 * @param path - Parent pointer relative to the tool.
 * @param key - Unescaped member name.
 * @returns The child pointer with tilde and slash characters escaped.
 */
function appendPointerToken(path: string, key: string) {
  return `${path}/${key.replaceAll('~', '~0').replaceAll('/', '~1')}`
}

/**
 * Determine whether the new schema excludes previously allowed values.
 * Output contracts reverse the direction of compatibility.
 * @param isInput - True for input constraints, false for output guarantees.
 * @param narrowsValues - Whether the candidate permits fewer values.
 * @returns Breaking for narrower inputs or wider outputs.
 */
function classifyConstraintChange(
  isInput: boolean,
  narrowsValues: boolean,
): Severity {
  return isInput === narrowsValues ? 'breaking' : 'nonBreaking'
}

/**
 * Compare type unions and enum values as sets. JSON numbers include integers.
 * @param key - Changed schema keyword.
 * @param before - Baseline value, or undefined when absent.
 * @param after - Candidate value, or undefined when absent.
 * @param isInput - True for input constraints, false for output guarantees.
 * @returns Compatibility category, or undefined for equivalent sets.
 */
function classifyAllowedValues(
  key: string,
  before: unknown,
  after: unknown,
  isInput: boolean,
) {
  if (before === undefined || after === undefined) {
    return classifyConstraintChange(isInput, before === undefined)
  }

  const previous = createAllowedValueSet(key, before)
  const current = createAllowedValueSet(key, after)
  const removed = [...previous].some(value => !current.has(value))
  const added = [...current].some(value => !previous.has(value))

  if (!removed && !added) {
    return undefined
  }

  return (isInput ? removed : added) ? 'breaking' : 'nonBreaking'
}

/**
 * Expand number to include integer when testing type containment.
 * @param key - Either type or enum.
 * @param value - Single type, type union or enumeration.
 * @returns Distinct JSON encodings used for set comparison.
 * @throws WebMcpTestkitError if a member cannot be serialized.
 */
function createAllowedValueSet(key: string, value: unknown) {
  const values = new Set(
    (Array.isArray(value) ? value : [value]).map(serializeJson),
  )

  if (key === 'type' && values.has('"number"')) {
    values.add('"integer"')
  }

  return values
}

/**
 * Numeric bounds whose increase restricts accepted values.
 */
const LOWER_BOUNDS = new Set([
  'minimum',
  'exclusiveMinimum',
  'minLength',
  'minItems',
  'minProperties',
])
/**
 * Numeric bounds whose decrease restricts accepted values.
 */
const UPPER_BOUNDS = new Set([
  'maximum',
  'exclusiveMaximum',
  'maxLength',
  'maxItems',
  'maxProperties',
])

/**
 * Classify individual keywords. Preserve unfamiliar constraints for review.
 * @param key - Changed schema keyword.
 * @param before - Baseline value, or undefined when absent.
 * @param after - Candidate value, or undefined when absent.
 * @param isInput - True for input constraints, false for output guarantees.
 * @returns Compatibility category, or undefined for equivalent constraints.
 */
function classifyKeywordChange(
  key: string,
  before: unknown,
  after: unknown,
  isInput: boolean,
): Severity | undefined {
  if (key === 'enum' || key === 'type') {
    return classifyAllowedValues(key, before, after, isInput)
  }

  if (LOWER_BOUNDS.has(key) || UPPER_BOUNDS.has(key)) {
    return classifyBoundChange(key, before, after, isInput)
  }

  if (key === 'const') {
    return before !== undefined && after !== undefined
      ? 'breaking'
      : classifyConstraintChange(isInput, before === undefined)
  }

  return ['description', 'title', 'examples', '$comment'].includes(key)
    ? 'nonBreaking'
    : 'warnings'
}

/**
 * Compare a lower or upper bound against its previous value.
 * @param key - Changed schema keyword.
 * @param before - Baseline value, or undefined when absent.
 * @param after - Candidate value, or undefined when absent.
 * @param isInput - True for input constraints, false for output guarantees.
 * @returns Compatibility category for the changed limit.
 */
function classifyBoundChange(
  key: string,
  before: unknown,
  after: unknown,
  isInput: boolean,
) {
  const increased = Number(after) > Number(before)

  if (before === undefined || after === undefined) {
    return classifyConstraintChange(isInput, before === undefined)
  }

  return classifyConstraintChange(isInput, LOWER_BOUNDS.has(key) === increased)
}

/**
 * Compare required fields independently, including simultaneous additions and removals.
 * @param before - Baseline value, or undefined when absent.
 * @param after - Candidate value, or undefined when absent.
 * @param isInput - True for input constraints, false for output guarantees.
 * @returns Compatibility category, or undefined for unchanged membership.
 */
function classifyRequiredChange(
  before: unknown,
  after: unknown,
  isInput: boolean,
): Severity | undefined {
  const previous = new Set(Array.isArray(before) ? before : [])
  const current = new Set(Array.isArray(after) ? after : [])
  const added = [...current].some(name => !previous.has(name))
  const removed = [...previous].some(name => !current.has(name))

  if (!added && !removed) {
    return undefined
  }

  return (isInput ? added : removed) ? 'breaking' : 'nonBreaking'
}

/**
 * Metadata fields in the order used to report changes for each tool.
 */
const MANIFEST_FIELDS = [
  'description',
  'title',
  'annotations',
  'inputSchema',
  'outputSchema',
] as const

/**
 * Compare two snapshots from the perspective of existing callers.
 * @param previous - Baseline manifest.
 * @param current - Candidate manifest.
 * @returns Deterministic changes grouped by compatibility.
 * @throws TypeError for invalid manifest versions, tool lists or names.
 * @throws WebMcpTestkitError for unserializable type or enum members.
 *
 * @example
 *
 * ```typescript
 * import { diffToolManifests } from 'webmcp-testkit'
 *
 * const previous = { version: 1, tools: [{ name: 'ping', description: 'Ping' }] } as const
 * const diff = diffToolManifests(previous, { version: 1, tools: [] })
 * diff.breaking[0]?.tool // 'ping'
 * ```
 */
export function diffToolManifests(
  previous: ToolManifest,
  current: ToolManifest,
): ToolManifestDiff {
  const left = indexManifest(previous)
  const right = indexManifest(current)
  const result: ToolManifestDiff = {
    breaking: [],
    nonBreaking: [],
    warnings: [],
  }

  for (const name of [
    ...new Set([...left.keys(), ...right.keys()]),
  ].toSorted()) {
    const report: SchemaDiffContext['report'] = (
      severity,
      path,
      before,
      after,
    ) => {
      const kind = after === undefined ? 'removed' : 'changed'

      result[severity].push({
        tool: name,
        path,
        kind: before === undefined ? 'added' : kind,
        before,
        after,
      })
    }
    const before = left.get(name)
    const after = right.get(name)

    if (!before || !after) {
      report(before ? 'breaking' : 'nonBreaking', '', before, after)
      continue
    }

    for (const key of MANIFEST_FIELDS) {
      const previousValue = before[key]
      const currentValue = after[key]

      if (areJsonValuesEqual(previousValue, currentValue)) {
        continue
      }

      if (key === 'inputSchema' || key === 'outputSchema') {
        compareSchemaRoot(key, previousValue, currentValue, report)
      } else {
        report(
          key === 'annotations' ? 'warnings' : 'nonBreaking',
          `/${key}`,
          previousValue,
          currentValue,
        )
      }
    }
  }

  return result
}

/**
 * Both values have already been canonicalized by the manifest index.
 * @param before - Canonical baseline value.
 * @param after - Canonical candidate value.
 * @returns Whether both values have the same JSON representation.
 */
function areJsonValuesEqual(before: unknown, after: unknown) {
  return JSON.stringify(before) === JSON.stringify(after)
}

/**
 * Shared direction and diagnostic sink for one schema traversal.
 */
interface SchemaDiffContext {
  /**
   * True for input constraints, false for output guarantees.
   */
  isInput: boolean
  /**
   * Append a finding under the current registration.
   * @param severity - Destination group in the diff.
   * @param path - JSON Pointer relative to the tool.
   * @param before - Baseline value, or undefined when absent.
   * @param after - Candidate value, or undefined when absent.
   */
  report: (
    severity: Severity,
    path: string,
    before: unknown,
    after: unknown,
  ) => void
}

/**
 * Dropping the output schema removes all declared result guarantees.
 * @param key - Tool field that determines compatibility direction.
 * @param before - Baseline value, or undefined when absent.
 * @param after - Candidate value, or undefined when absent.
 * @param report - Records each change for the current tool.
 */
function compareSchemaRoot(
  key: 'inputSchema' | 'outputSchema',
  before: unknown,
  after: unknown,
  report: SchemaDiffContext['report'],
) {
  if (key === 'outputSchema' && (before === undefined || after === undefined)) {
    report(
      before === undefined ? 'nonBreaking' : 'breaking',
      '/outputSchema',
      before,
      after,
    )

    return
  }

  compareSchema(before, after, `/${key}`, {
    isInput: key === 'inputSchema',
    report,
  })
}

/**
 * Traverse only known schema positions. Literal objects inside enums stay intact.
 * @param before - Baseline value, or undefined when absent.
 * @param after - Candidate value, or undefined when absent.
 * @param path - JSON Pointer relative to the tool.
 * @param context - Compatibility direction and change reporter.
 */
function compareSchema(
  before: unknown,
  after: unknown,
  path: string,
  context: SchemaDiffContext,
) {
  const { isInput, report } = context

  if (before === false || after === false) {
    report(
      classifyConstraintChange(isInput, after === false),
      path,
      before,
      after,
    )

    return
  }

  const fallback = path === '/inputSchema' ? { type: 'object' } : {}
  const left = isRecord(before) ? before : fallback
  const right = isRecord(after) ? after : fallback

  for (const key of getSortedKeys(left, right)) {
    const previousValue = getOwnValue(left, key)
    const currentValue = getOwnValue(right, key)

    if (key === 'properties') {
      compareProperties(
        [previousValue, currentValue],
        appendPointerToken(path, key),
        context,
        left,
      )
    } else {
      compareKeyword(
        key,
        [previousValue, currentValue],
        appendPointerToken(path, key),
        context,
      )
    }
  }
}

/**
 * Dispatch object members, nested schemas and scalar constraints separately.
 * @param key - Keyword being compared.
 * @param values - Baseline and candidate keyword values.
 * @param path - JSON Pointer relative to the tool.
 * @param context - Compatibility direction and change reporter.
 */
function compareKeyword(
  key: string,
  values: [unknown, unknown],
  path: string,
  context: SchemaDiffContext,
) {
  const [previousValue, currentValue] = values
  const { isInput, report } = context

  if (areJsonValuesEqual(previousValue, currentValue)) {
    return
  }

  if (key === 'items' || key === 'additionalProperties') {
    compareSchema(previousValue, currentValue, path, context)

    return
  }

  const severity =
    key === 'required'
      ? classifyRequiredChange(previousValue, currentValue, isInput)
      : classifyKeywordChange(key, previousValue, currentValue, isInput)

  if (severity) {
    report(severity, path, previousValue, currentValue)
  }
}

/**
 * Classifies a declared field against the schema that previously governed it.
 * @param baseline - Original parent schema.
 * @param after - Newly declared property schema.
 * @param location - JSON pointer for nested comparisons.
 * @param isInput - Whether narrowing the field breaks compatibility.
 * @returns The most severe change at this key.
 */
function classifyAddition(
  baseline: Record<string, unknown>,
  after: unknown,
  location: string,
  isInput: boolean,
): Severity {
  const additional = getOwnValue(baseline, 'additionalProperties')
  let severity: Severity = 'nonBreaking'

  if (Object.hasOwn(baseline, 'patternProperties')) {
    // Matching patterns can override the additional-property fallback.
    severity = 'warnings'
  } else if (isRecord(additional)) {
    // Keep one finding at the added key, using its former effective schema.
    compareSchema(additional, after, location, {
      isInput,
      report(change) {
        if (change === 'breaking' || severity === 'nonBreaking') {
          severity = change
        }
      },
    })
  } else if (additional === false && !isInput && after !== false) {
    severity = 'breaking'
  }

  return severity
}

/**
 * A closed output schema makes even new optional fields incompatible.
 * Treat removed declared fields conservatively for existing callers.
 * @param values - Baseline and candidate property maps.
 * @param path - JSON Pointer relative to the tool.
 * @param context - Compatibility direction and change reporter.
 * @param baseline - Object schema governing previously undeclared keys.
 */
function compareProperties(
  values: [unknown, unknown],
  path: string,
  context: SchemaDiffContext,
  baseline: Record<string, unknown>,
) {
  const [previousValue, currentValue] = values
  const left = isRecord(previousValue) ? previousValue : {}
  const right = isRecord(currentValue) ? currentValue : {}

  for (const name of getSortedKeys(left, right)) {
    const before = getOwnValue(left, name)
    const after = getOwnValue(right, name)
    const location = appendPointerToken(path, name)

    if (after === undefined) {
      context.report('breaking', location, before, after)
    } else if (before === undefined) {
      const severity = classifyAddition(
        baseline,
        after,
        location,
        context.isInput,
      )

      context.report(severity, location, before, after)
    } else if (!areJsonValuesEqual(before, after)) {
      compareSchema(before, after, location, context)
    }
  }
}
