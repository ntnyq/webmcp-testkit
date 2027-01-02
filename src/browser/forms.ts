import type { WebMcpTestkit } from '../core/types.js'
import { observeChanges, trackField } from './formChanges.js'

/**
 * Native controls that can be populated from JSON.
 */
type Group = [Control, ...Control[]]

/**
 * A field with a writable value.
 */
type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement

/**
 * Collects named, enabled fields including controls linked by form ID.
 * @param form - Owner of the controls.
 * @returns Groups in document order.
 */
function fieldsOf(form: HTMLFormElement) {
  const groups = new Map<string, Group>()

  // Named controls can shadow the form's elements property.
  const controls: HTMLFormControlsCollection = Reflect.get(
    HTMLFormElement.prototype,
    'elements',
    form,
  )

  for (const field of Array.from(controls)) {
    if (!(
      field instanceof HTMLInputElement
      || field instanceof HTMLSelectElement
      || field instanceof HTMLTextAreaElement
    )) {
      continue
    }

    if (
      !field.name
      || field.matches(':disabled')
      || [
        'hidden',
        'file',
        'button',
        'submit',
        'image',
        'reset',
        'password',
      ].includes(field.type)
    ) {
      continue
    }

    trackField(field, form)
    const group = groups.get(field.name)

    if (group) {
      group.push(field)
    } else {
      groups.set(field.name, [field])
    }
  }

  return groups
}

/**
 * Describes the submitted values of a radio group, checkbox group or select.
 * @param group - Controls sharing one parameter.
 * @returns Scalar or unique array schema.
 */
function choices(group: Group) {
  const first = group[0]
  const values =
    first instanceof HTMLSelectElement
      ? Array.from(first.options)
          .filter(option => !option.matches(':disabled'))
          .map(option => option.value)
      : group.map(field => field.value)
  // JSON Schema requires a non-empty enum. An empty select accepts no choice.
  const item = values.length
    ? { type: 'string', enum: [...new Set(values)] }
    : { not: {} }

  if (first.type !== 'select-multiple' && first.type !== 'checkbox') {
    return item
  }

  const arraySchema = { type: 'array', items: item, uniqueItems: true }

  if (first.type === 'select-multiple') {
    return first.required ? { ...arraySchema, minItems: 1 } : arraySchema
  }

  // Each required checkbox must be checked. One value checks all matching boxes.
  const requiredValues = new Set(
    group
      .filter(field => field.type === 'checkbox' && field.required)
      .map(field => field.value),
  )
  const allOf = Array.from(requiredValues, value => ({
    contains: { const: value },
  }))

  return allOf.length ? { ...arraySchema, allOf } : arraySchema
}

/**
 * Maps numeric constraints, including HTML's default range of 0 to 100.
 * @param field - A number or range input.
 * @returns Numeric schema with explicit bounds overriding either default.
 */
function numericProperty(field: HTMLInputElement) {
  return {
    type: 'number',
    ...(field.type === 'range' && { minimum: 0, maximum: 100 }),
    ...(field.min && { minimum: Number(field.min) }),
    ...(field.max && { maximum: Number(field.max) }),
  }
}

/**
 * Maps common HTML constraints to JSON Schema before any DOM writes.
 * @param group - Fields with a shared name.
 * @returns Input property for one tool argument.
 */
function property(group: Group) {
  const field = group[0]

  if (field.type === 'checkbox' && group.length === 1) {
    return {
      type: 'boolean',
      ...(field.required && { const: true }),
    }
  }

  if (
    ['select-one', 'select-multiple', 'checkbox', 'radio'].includes(field.type)
  ) {
    return choices(group)
  }

  if (
    field instanceof HTMLInputElement
    && ['number', 'range'].includes(field.type)
  ) {
    return numericProperty(field)
  }

  return {
    type: 'string',
    ...(field.required && { minLength: 1 }),
  }
}

/**
 * Builds a closed object schema without exposing hidden values or defaults.
 * @param groups - Current form controls.
 * @returns Schema captured with the form registration.
 */
function schemaOf(groups: Map<string, Group>) {
  const required: string[] = []
  const properties = Object.fromEntries(
    Array.from(groups, ([name, group]) => {
      if (group.some(field => field.required)) {
        required.push(name)
      }

      const description = group[0].getAttribute('toolparamdescription')

      return [
        name,
        { ...property(group), ...(description !== null && { description }) },
      ]
    }),
  )

  return {
    type: 'object',
    properties,
    required,
    additionalProperties: false,
  }
}

/**
 * Populates one field using the validated argument.
 * @param control - Live control.
 * @param value - JSON value for the whole group.
 */
function fill(control: Control, value: unknown) {
  const field = control

  if (
    field instanceof HTMLInputElement
    && ['checkbox', 'radio'].includes(field.type)
  ) {
    field.checked = Array.isArray(value)
      ? value.includes(field.value)
      : value === true || value === field.value
  } else if (field instanceof HTMLSelectElement && Array.isArray(value)) {
    for (const option of Array.from(field.options)) {
      option.selected = value.includes(option.value)
    }
  } else {
    field.value = String(value)
  }

  field.dispatchEvent(new Event('input', { bubbles: true }))
  field.dispatchEvent(new Event('change', { bubbles: true }))
}

/**
 * Adds the response API only to the selected submission.
 * @param event - Submission captured before application handlers.
 * @param result - Completion shared with cancellation and reset.
 */
function attachResponse(
  event: SubmitEvent,
  result: PromiseWithResolvers<unknown>,
) {
  let responded = false
  let prevented = event.defaultPrevented

  // Suppress navigation before a handler can stop propagation. Keep the
  // application's cancellation state separate from this internal guard.
  event.preventDefault()
  Object.defineProperties(event, {
    agentInvoked: { value: true },
    defaultPrevented: { get: () => prevented },
    preventDefault: {
      value() {
        prevented = true
      },
    },
    respondWith: {
      value(response: unknown) {
        if (responded || !prevented || !event.eventPhase) {
          throw new DOMException(
            'Call preventDefault before respondWith during submission',
            'InvalidStateError',
          )
        }

        responded = true
        Promise.resolve(response).then(result.resolve, result.reject)
      },
    },
  })

  // A task runs after delegated handlers even for manual submissions.
  setTimeout(() => {
    if (!responded) {
      result.resolve(null)
    }
  }, 0)
}

/**
 * One pending confirmation per form, intercepted before page scripts run.
 */
const confirmations = new WeakMap<
  HTMLFormElement,
  (event: SubmitEvent) => void
>()

/**
 * Routes manual submissions to their active tool invocation.
 * @param event - Submission captured before application handlers.
 */
function intercept(event: SubmitEvent) {
  if (event.target instanceof HTMLFormElement) {
    confirmations.get(event.target)?.(event)
  }
}

/**
 * Intercepts one submission, including manual confirmation.
 * @param form - Form awaiting confirmation.
 * @param signal - Combined invocation and registration lifetime.
 * @returns Application response or null for an unhandled submission.
 */
async function submit(form: HTMLFormElement, signal: AbortSignal) {
  const result = Promise.withResolvers<unknown>()
  const listeners = new AbortController()
  const options = { signal: listeners.signal, capture: true }

  function cancel() {
    result.reject(new Error('Form invocation cancelled'))
  }

  const cancellation = new AbortController()

  signal.addEventListener('abort', cancel, { signal: cancellation.signal })
  EventTarget.prototype.addEventListener.call(form, 'reset', cancel, options)
  confirmations.set(form, event => {
    confirmations.delete(form)
    listeners.abort()
    attachResponse(event, result)
  })

  try {
    signal.throwIfAborted()

    if (Element.prototype.hasAttribute.call(form, 'toolautosubmit')) {
      if (!HTMLFormElement.prototype.checkValidity.call(form)) {
        throw new Error('Invalid form')
      }

      // A synthetic submission has no native navigation action, even when
      // a pre-existing window listener stops the event during capture.
      const event = new SubmitEvent('submit', {
        bubbles: true,
        cancelable: true,
      })

      confirmations.delete(form)
      listeners.abort()
      attachResponse(event, result)
      EventTarget.prototype.dispatchEvent.call(form, event)
    }

    return await result.promise
  } finally {
    confirmations.delete(form)
    cancellation.abort()
    listeners.abort()
  }
}

/**
 * Captures a form definition and prevents two callers sharing one submission.
 * @param form - Connected declarative tool.
 * @returns Registration metadata, controls and cancellation owner.
 */
function describe(form: HTMLFormElement) {
  const groups = fieldsOf(form)
  const controller = new AbortController()
  const name =
    Element.prototype.getAttribute.call(form, 'toolname')?.trim() ?? ''
  const description =
    Element.prototype.getAttribute.call(form, 'tooldescription')?.trim() ?? ''
  const inputSchema = schemaOf(groups)
  let active = false
  const tool = {
    name,
    description,
    inputSchema,
    async execute(
      input: Record<string, unknown>,
      { signal }: { signal: AbortSignal },
    ) {
      if (
        active
        || !Reflect.get(Node.prototype, 'isConnected', form)
        || controller.signal.aborted
      ) {
        throw new Error('Form unavailable')
      }

      active = true

      try {
        for (const [key, fields] of groups) {
          if (Object.hasOwn(input, key)) {
            fields.forEach(field => fill(field, input[key]))
          }
        }

        return await submit(form, AbortSignal.any([signal, controller.signal]))
      } finally {
        active = false
      }
    },
  }

  return {
    tool,
    controller,
    signature: JSON.stringify(tool),
    fields: [...groups.values()].flat(),
  }
}

/**
 * Isolates malformed controls so other registrations can still refresh.
 * @param form - Possible owner of a declarative registration.
 * @returns A live definition, or undefined to release the previous entry.
 */
function describeConnected(form: HTMLFormElement) {
  try {
    if (
      Reflect.get(Node.prototype, 'isConnected', form)
      && Element.prototype.matches.call(form, 'form[toolname][tooldescription]')
    ) {
      return describe(form)
    }
  } catch {
    return undefined
  }

  return undefined
}

/**
 * Reconciles changed forms without replacing handles for unrelated DOM edits.
 * @param kit - Document registry owning all form registrations.
 * @returns Cleanup for observation and outstanding confirmations.
 */
export function observeForms(kit: WebMcpTestkit) {
  const registrations = new Map<HTMLFormElement, ReturnType<typeof describe>>()

  const conflicts = new Set<HTMLFormElement>()

  function refresh(changed: Set<HTMLFormElement>) {
    // document.open() clears window listeners while preserving this observer.
    window.addEventListener('submit', intercept, true)
    const forms = new Map<HTMLFormElement, ReturnType<typeof describe>>()

    conflicts.forEach(form => changed.add(form))
    conflicts.clear()

    for (const form of changed) {
      const entry = describeConnected(form)

      if (entry) {
        forms.set(form, entry)
      }
    }

    for (const form of changed) {
      const old = registrations.get(form)

      if (!old) {
        continue
      }

      const next = forms.get(form)

      if (
        next?.signature === old.signature
        && next.fields.length === old.fields.length
        && next.fields.every((field, i) => field === old.fields[i])
      ) {
        forms.delete(form)
      } else {
        old.controller.abort()
        registrations.delete(form)
      }
    }

    for (const [form, entry] of forms) {
      registrations.set(form, entry)
      // A malformed form or duplicate name must not displace a live tool.
      kit.registrar
        .registerTool(entry.tool, { signal: entry.controller.signal })
        .catch(() => {
          if (registrations.get(form) === entry) {
            registrations.delete(form)
            conflicts.add(form)
          }
        })
    }
  }

  const observer = observeChanges(refresh)

  refresh(new Set(document.querySelectorAll('form[toolname][tooldescription]')))

  return () => {
    window.removeEventListener('submit', intercept, true)
    observer.disconnect()
    conflicts.clear()

    for (const entry of registrations.values()) {
      entry.controller.abort()
    }

    registrations.clear()
  }
}
