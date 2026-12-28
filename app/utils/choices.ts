import type { Component } from 'vue'

/** { fit: 'Fit the page' } as a list for BaseChoice. */
export const choices = <K extends string>(names: Partial<Record<K, string>>, icons?: Partial<Record<K, Component>>): Choice<K>[] =>
  (Object.keys(names) as K[]).map((value) => ({ value, label: names[value]!, icon: icons?.[value] }))
