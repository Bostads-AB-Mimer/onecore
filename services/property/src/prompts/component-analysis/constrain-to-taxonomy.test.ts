import { constrainToTaxonomy } from './constrain-to-taxonomy'

const analysis = {
  componentCategory: 'Vitvara',
  componentType: 'Kylskåp',
  componentSubtype: null,
  manufacturer: 'Bosch',
  model: null,
  serialNumber: null,
  estimatedAge: null,
  condition: null,
  specifications: null,
  dimensions: null,
  warrantyMonths: null,
  ncsCode: null,
  additionalInformation: null,
  confidence: 0.8,
}

const taxonomy = {
  categoryName: 'Vitvaror',
  availableTypes: ['Kylskåp', 'Diskmaskin', 'Köksfläkt'],
}

describe('constrainToTaxonomy', () => {
  it('pins componentCategory to the selected category', () => {
    expect(constrainToTaxonomy(analysis, taxonomy).componentCategory).toBe(
      'Vitvaror'
    )
  })

  it('keeps a componentType that is in the category', () => {
    expect(constrainToTaxonomy(analysis, taxonomy).componentType).toBe(
      'Kylskåp'
    )
  })

  it('returns the library spelling when the model changed case or padding', () => {
    const result = constrainToTaxonomy(
      { ...analysis, componentType: '  KÖKSFLÄKT ' },
      taxonomy
    )
    expect(result.componentType).toBe('Köksfläkt')
  })

  it('matches a library name that contains a line break', () => {
    const result = constrainToTaxonomy(
      { ...analysis, componentType: 'Kyl och frys' },
      { categoryName: 'Vitvaror', availableTypes: ['Kyl och\nfrys'] }
    )
    expect(result.componentType).toBe('Kyl och\nfrys')
  })

  it('nulls a componentType that is not in the category', () => {
    const result = constrainToTaxonomy(
      { ...analysis, componentType: 'Kyl/frys' },
      taxonomy
    )
    expect(result.componentType).toBeNull()
  })

  it('leaves a null componentType as null', () => {
    const result = constrainToTaxonomy(
      { ...analysis, componentType: null },
      taxonomy
    )
    expect(result.componentType).toBeNull()
  })

  it('leaves componentType untouched when the category has no types', () => {
    const result = constrainToTaxonomy(
      { ...analysis, componentType: 'Kyl/frys' },
      { categoryName: 'VVS', availableTypes: [] }
    )
    expect(result.componentCategory).toBe('VVS')
    expect(result.componentType).toBe('Kyl/frys')
  })

  it('does not change the other fields', () => {
    expect(constrainToTaxonomy(analysis, taxonomy)).toEqual({
      ...analysis,
      componentCategory: 'Vitvaror',
    })
  })
})
