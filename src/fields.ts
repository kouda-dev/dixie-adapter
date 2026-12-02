import type { Field } from 'payload'

/**
 * Walks a Payload field array (recursing into row/collapsible/tabs/group layout
 * fields) and returns the names of every field with `index: true` — so the local
 * Dexie schema can mirror whatever indexes the actual Payload collection declares,
 * instead of duplicating a hand-maintained list.
 */
export const getIndexedFieldNames = (fields: Field[]): string[] => {
  const names: string[] = []

  const walk = (list: Field[]) => {
    for (const field of list) {
      if ('name' in field && 'index' in field && field.index) {
        names.push(field.name)
      }
      if ('fields' in field && Array.isArray(field.fields)) {
        walk(field.fields)
      }
      if ('tabs' in field && Array.isArray(field.tabs)) {
        for (const tab of field.tabs) {
          if ('fields' in tab && Array.isArray(tab.fields)) {
            walk(tab.fields)
          }
        }
      }
    }
  }

  walk(fields)
  return names
}
