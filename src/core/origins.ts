import { WebMcpTestkitError } from './errors.js'

/**
 * Accepts HTTPS origins and HTTP loopback development origins only.
 * @param value - Origin without credentials, paths, query or fragment.
 * @returns Canonical origin including any non-default port.
 * @throws WebMcpTestkitError with INVALID_OPTIONS for an unsupported origin.
 */
export function parseOrigin(value: string) {
  if (
    typeof value === 'string'
    && /^https?:\/\/[^/?#@\\\s]+\/?$/iu.test(value)
    && URL.canParse(value)
  ) {
    const url = new URL(value)

    if (
      !url.hostname.includes('*')
      && (url.protocol === 'https:'
        || /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/u.test(url.hostname))
    ) {
      return url.origin
    }
  }

  throw new WebMcpTestkitError(
    'INVALID_OPTIONS',
    'Expected a trustworthy HTTP(S) origin',
  )
}

/**
 * Validates and snapshots the complete list before granting access.
 * @param origins - Explicit provider or consumer opt-ins.
 * @returns A new list in input order, or an empty list when omitted.
 * @throws WebMcpTestkitError with INVALID_OPTIONS for a non-array or invalid entry.
 */
export function parseOrigins(origins: readonly string[] = []) {
  if (!Array.isArray(origins)) {
    throw new WebMcpTestkitError('INVALID_OPTIONS', 'Expected an origin list')
  }

  return Array.from(origins, parseOrigin)
}
