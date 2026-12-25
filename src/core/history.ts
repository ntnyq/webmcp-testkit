import { WebMcpTestkitError } from './errors.js'
import { isRecord, serializeJson } from './json.js'
import type { ToolCallRecord, ToolHistoryOptions } from './types.js'

/**
 * Rejects null, arrays and primitive values before reading history settings.
 * @param options - Unchecked history settings.
 * @throws WebMcpTestkitError with INVALID_OPTIONS for a non-object or array.
 */
function assertHistoryOptionsObject(options: unknown) {
  if (!isRecord(options)) {
    throw new WebMcpTestkitError('INVALID_OPTIONS', 'history must be an object')
  }
}

/**
 * Resolves capture flags and the retention limit once per kit.
 * @param options - History overrides supplied at kit creation.
 * @returns Validated capture flags and the maximum retained record count.
 * @throws WebMcpTestkitError with INVALID_OPTIONS for invalid flags or limits.
 */
function readHistoryOptions(options: ToolHistoryOptions) {
  assertHistoryOptionsObject(options)
  const {
    captureInput = false,
    captureOutput = false,
    captureTiming = false,
    maxEntries = Number.MAX_SAFE_INTEGER,
  } = options

  if (
    [captureInput, captureOutput, captureTiming].some(
      flag => typeof flag !== 'boolean',
    )
    || !Number.isSafeInteger(maxEntries)
    || maxEntries < 1
  ) {
    throw new WebMcpTestkitError(
      'INVALID_OPTIONS',
      'History capture flags must be booleans and maxEntries must be a positive safe integer',
    )
  }

  return {
    captureInput,
    captureOutput,
    captureTiming,
    maxEntries,
  }
}

/**
 * Retention is independent of cancellation and idle tracking.
 * @param options - Payload, timing and retention settings for this kit.
 * @returns A recorder and a reader that copies the retained calls in start order.
 * @throws WebMcpTestkitError with INVALID_OPTIONS for invalid history settings.
 */
export function createHistory(options: ToolHistoryOptions = {}) {
  const { captureInput, captureOutput, captureTiming, maxEntries } =
    readHistoryOptions(options)
  const records: ToolCallRecord[] = []
  let nextId = 1

  return {
    /**
     * Appends a pending entry and evicts the oldest entry if necessary.
     * @param toolName - Requested name, including failed lookups.
     * @returns The mutable record and operations for this invocation.
     */
    start(toolName: string) {
      const record: ToolCallRecord = {
        id: nextId++,
        toolName,
        status: 'pending',
      }

      if (captureTiming) {
        record.startedAt = Date.now()
      }

      records.push(record)

      if (records.length > maxEntries) {
        records.shift()
      }

      return {
        record,
        /**
         * Snapshots the input before validation.
         * @param input - Caller value passed to JSON serialization.
         * @returns A parsed copy independent of the optional history snapshot.
         * @throws WebMcpTestkitError if the input cannot be serialized.
         */
        prepareInput(input: unknown): unknown {
          // Serialize once so a custom toJSON runs only once. Parse separately
          // to isolate the recorded input from changes made by the callback.
          const serialized = serializeJson(input)

          if (captureInput) {
            record.input = JSON.parse(serialized)
          }

          return JSON.parse(serialized)
        },
        /**
         * Marks the call successful and optionally retains a result copy.
         * @param serialized - JSON text returned by the executor.
         */
        succeed(serialized: string) {
          if (captureOutput) {
            record.output = JSON.parse(serialized)
          }

          record.status = 'succeeded'
        },
        /**
         * Records a non-negative duration in milliseconds when timing is enabled.
         */
        finish() {
          if (record.startedAt !== undefined) {
            // Wall time can move backwards during a test.
            record.durationMs = Math.max(0, Date.now() - record.startedAt)
          }
        },
      }
    },
    /**
     * Returns detached records in invocation order, including pending calls.
     */
    getCalls: () => structuredClone(records),
  }
}
