import { z } from 'zod'
import { zodToOpenApiSchemas } from '@/openapi/zod-to-openapi'

describe('zodToOpenApiSchemas records', () => {
  it('names each key of an enum-keyed record as a property', () => {
    // Arrange
    const schema = z.record(z.enum(['sent', 'failed']), z.number())

    // Act
    const result = zodToOpenApiSchemas('StatusSummary', schema)

    // Assert
    expect(result.StatusSummary).toEqual({
      type: 'object',
      properties: { sent: { type: 'number' }, failed: { type: 'number' } },
      required: ['sent', 'failed'],
      additionalProperties: false,
    })
  })

  it('keeps a string-keyed record open', () => {
    // Act
    const result = zodToOpenApiSchemas(
      'Metadata',
      z.record(z.string(), z.string())
    )

    // Assert
    expect(result.Metadata).toMatchObject({
      type: 'object',
      additionalProperties: { type: 'string' },
    })
    expect(result.Metadata).not.toHaveProperty('properties')
  })
})
