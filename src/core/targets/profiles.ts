import { WebMcpTestkitError } from '../errors.js'

/**
 * Default contract shared with eslint-plugin-webmcp.
 */
export const DEFAULT_TARGET = 'latest'

/**
 * Moving names resolved locally by the installed package.
 */
export const TARGET_ALIASES = Object.freeze({
  /**
   * Newest supported community draft.
   */
  latest: 'draft-2026-12-29',
  /**
   * Newest supported Chromium development snapshot.
   */
  'chrome-latest': 'chrome-2026-12-24',
} as const)

/**
 * Document registration, discovery and execution in the December 10 draft.
 */
const documentProfile = {
  /**
   * Receiver for registration and readiness.
   */
  registration: 'modelContext',
  /**
   * Receiver for discovery and change events.
   */
  discovery: 'modelContext',
  /**
   * Receiver for execution.
   */
  execution: 'modelContext',
  /**
   * Registration metadata layout.
   */
  metadata: 'flat',
  /**
   * Accepted hint vocabulary.
   */
  annotations: 'boolean',
  /**
   * Registration option for additional consumer origins.
   */
  exposure: 'exposedTo',
  /**
   * JSON text returned by draft consumers.
   */
  result: 'json',
  /**
   * Whether registerTool reads options from the tool dictionary.
   */
  inlineRegistrationOptions: false,
} as const

/**
 * Split registration and execution with document-based discovery.
 */
const splitProfile = {
  ...documentProfile,
  /**
   * Registration moves to the window.
   */
  registration: 'toolManager',
  /**
   * Discovered handles execute themselves.
   */
  execution: 'tool',
  /**
   * Agent metadata moves into naturalLanguageProperties.
   */
  metadata: 'nested',
} as const

/**
 * December 24 discovery and execution shared by the draft and Chromium.
 */
const sourceProfile = {
  ...splitProfile,
  /**
   * A ToolSource observes changes to the available handles.
   */
  discovery: 'toolSource',
  /**
   * Hints use enumerated values with unknown defaults.
   */
  annotations: 'enum',
  /**
   * Additional origins allowed to use the tool.
   */
  exposure: 'exposedToOrigins',
  /**
   * Execution returns the parsed JSON value.
   */
  result: 'value',
} as const

/**
 * The December 29 draft and Chromium read options from ToolManagerTool.
 */
const inlineProfile = {
  ...sourceProfile,
  /**
   * Ignore any second argument supplied by JavaScript.
   */
  inlineRegistrationOptions: true,
} as const

/**
 * Fixed protocol contracts.
 */
export const PROFILES = {
  /**
   * Original document API.
   */
  'draft-2026-12-10': documentProfile,
  /**
   * Chromium 161.0.8217.0.
   */
  'chrome-2026-12-13': { ...documentProfile, result: 'text' },
  /**
   * ToolManager with document discovery.
   */
  'draft-2026-12-18': splitProfile,
  /**
   * Source observation replaces document discovery and activation events.
   */
  'draft-2026-12-24': sourceProfile,
  /**
   * Chromium ca2a707 accepts one ToolManagerTool dictionary.
   */
  'chrome-2026-12-24': inlineProfile,
  /**
   * WebMCP #445 merges registration options into the tool dictionary.
   */
  'draft-2026-12-29': inlineProfile,
} as const

/**
 * Stable dated contract reported by a kit.
 */
export type WebMcpSnapshot = keyof typeof PROFILES

/**
 * Supported snapshot or local alias.
 */
export type WebMcpTarget = WebMcpSnapshot | keyof typeof TARGET_ALIASES

/**
 * Runtime capabilities of a resolved contract.
 */
export type WebMcpProfile = (typeof PROFILES)[WebMcpSnapshot]

/**
 * Rejects unknown targets, including inherited object keys.
 * @param target - Alias or pinned snapshot supplied by the caller.
 * @returns A dated key into PROFILES.
 */
export function resolveTarget(
  target: WebMcpTarget = DEFAULT_TARGET,
): WebMcpSnapshot {
  if (typeof target === 'string') {
    if (target === 'latest' || target === 'chrome-latest') {
      return TARGET_ALIASES[target]
    }

    if (Object.hasOwn(PROFILES, target)) {
      return target
    }
  }

  throw new WebMcpTestkitError('INVALID_OPTIONS', 'Unsupported WebMCP target')
}
