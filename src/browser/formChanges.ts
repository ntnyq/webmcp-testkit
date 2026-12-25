/**
 * Tracks the last known owner because removed or reassigned fields have
 * already lost their previous form by the time mutation records arrive.
 */
const owners = new WeakMap<Element, HTMLFormElement>()

/**
 * Records a field while its form metadata is being read.
 * @param field - Control included in the registration.
 * @param form - Current form owner.
 */
export function trackField(field: Element, form: HTMLFormElement) {
  owners.set(field, form)
}

/**
 * Collects both owners when a field moves between forms.
 * @param node - Changed element or descendant of a changed subtree.
 * @param changed - Forms to reconcile once per mutation batch.
 */
function include(node: Node | null, changed: Set<HTMLFormElement>) {
  if (node instanceof HTMLFormElement) {
    changed.add(node)
  } else if (
    node instanceof HTMLInputElement
    || node instanceof HTMLSelectElement
    || node instanceof HTMLTextAreaElement
  ) {
    const previous = owners.get(node)

    if (previous) {
      changed.add(previous)
      owners.delete(node)
    }

    if (node.form) {
      changed.add(node.form)
    }
  }
}

/**
 * Visits only inserted, removed or disabled subtrees.
 * @param node - Root of the changed subtree.
 * @param changed - Affected owners, including external forms.
 */
function includeTree(node: Node, changed: Set<HTMLFormElement>) {
  if (!(node instanceof Element)) {
    return
  }

  include(node, changed)
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_ELEMENT)
  let child = walker.nextNode()

  while (child) {
    include(child, changed)
    child = walker.nextNode()
  }
}

/**
 * Maps mutations to the forms whose field lists or schemas may have changed.
 * @param records - One observer delivery.
 * @returns The deduplicated owners of changed controls.
 */
function affectedForms(records: MutationRecord[]) {
  const changed = new Set<HTMLFormElement>()

  for (const { target, addedNodes, removedNodes, attributeName } of records) {
    if (
      target instanceof HTMLFieldSetElement
      && (attributeName === 'disabled' || target.disabled)
    ) {
      // Changing the first legend also changes which fields inherit disabled.
      includeTree(target, changed)
    } else if (attributeName !== null) {
      include(target, changed)
    }

    addedNodes.forEach(node => includeTree(node, changed))
    removedNodes.forEach(node => includeTree(node, changed))

    // Text is significant only for options that derive a value from content.
    const element = target instanceof Element ? target : target.parentElement

    if (
      element instanceof HTMLOptionElement
      || element instanceof HTMLOptGroupElement
      || element instanceof HTMLSelectElement
    ) {
      include(element.closest('select'), changed)
    }
  }

  return changed
}

/**
 * Limits attribute observations to schema and form ownership changes.
 * @param refresh - Reconciles affected forms after a mutation batch.
 * @returns The observer to disconnect at teardown.
 */
export function observeChanges(refresh: (forms: Set<HTMLFormElement>) => void) {
  const observer = new MutationObserver(records => {
    const changed = affectedForms(records)

    if (changed.size) {
      refresh(changed)
    }
  })

  observer.observe(document, {
    subtree: true,
    childList: true,
    attributeFilter: [
      'toolname',
      'tooldescription',
      'toolparamdescription',
      'id',
      'form',
      'disabled',
      'name',
      'required',
      'type',
      'min',
      'max',
      'multiple',
      'value',
    ],
    characterData: true,
  })

  return observer
}
