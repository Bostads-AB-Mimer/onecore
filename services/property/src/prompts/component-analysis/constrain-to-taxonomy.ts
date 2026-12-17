import { property } from '@onecore/types'

export type AnalysisTaxonomy = {
  categoryName: string
  types: { id: string; typeName: string }[]
}

// Type names are Swedish free text from the component library; the model may
// change casing or padding even when told to copy the spelling. Whitespace is
// collapsed because the prompt shows each name on one line.
const normalise = (value: string) =>
  value.replace(/\s+/g, ' ').trim().toLocaleLowerCase('sv')

/**
 * Enforces the taxonomy the prompt asked the model to follow. The prompt only
 * instructs the model, so the answer is checked here: componentCategory is
 * pinned to the selected category, and componentType is replaced by the
 * library's own spelling of the matching type together with that type's id in
 * componentTypeId, or both are null when the model answered with a type that
 * is not in the category. A category without types leaves componentType as
 * the model returned it, with no id.
 */
export const constrainToTaxonomy = (
  analysis: property.AIComponentAnalysis,
  taxonomy: AnalysisTaxonomy
): property.AIComponentAnalysis => {
  const constrained = {
    ...analysis,
    componentCategory: taxonomy.categoryName,
    componentTypeId: null,
  }

  if (!taxonomy.types.length || analysis.componentType === null) {
    return constrained
  }

  const answered = normalise(analysis.componentType)
  const match = taxonomy.types.find(
    (type) => normalise(type.typeName) === answered
  )

  return {
    ...constrained,
    componentType: match?.typeName ?? null,
    componentTypeId: match?.id ?? null,
  }
}
