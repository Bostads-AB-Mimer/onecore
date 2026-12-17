import { z } from 'zod'
import { okapiToJSONSchema, okapiZod } from '@/openapi/okapi-json-schema'

describe('okapiToJSONSchema', () => {
  it.each([
    [
      'a date as a date-time string',
      z.date(),
      { type: 'string', format: 'date-time' },
    ],
    ['an absent body as not-anything', z.undefined(), { not: {} }],
    [
      'a nullable string in OpenAPI 3.0 form',
      z.string().nullable(),
      { type: 'string', nullable: true },
    ],
    [
      'an email without the zod pattern',
      z.string().email(),
      { type: 'string', format: 'email' },
    ],
    ['a safe integer without its range', z.number().int(), { type: 'integer' }],
  ])('writes %s', (_label, schema, expected) => {
    // Act
    const result = okapiToJSONSchema(schema)

    // Assert
    expect(result).toEqual(expected)
  })

  it('writes a union as anyOf', () => {
    // Arrange
    const schema = z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('a') }),
      z.object({ kind: z.literal('b') }),
    ])

    // Act
    const result = okapiToJSONSchema(schema)

    // Assert
    expect(result).toHaveProperty('anyOf')
    expect(result).not.toHaveProperty('oneOf')
  })

  it('leaves defaulted and any-typed fields out of required and closes the object', () => {
    // Arrange
    const schema = z.object({
      name: z.string(),
      count: z.number().default(1),
      _links: z.any(),
    })

    // Act
    const result = okapiToJSONSchema(schema)

    // Assert
    expect(result.required).toEqual(['name'])
    expect(result.additionalProperties).toBe(false)
  })

  it('gives a record an empty properties object', () => {
    // Act
    const result = okapiToJSONSchema(z.record(z.string(), z.string()))

    // Assert
    expect(result).toMatchObject({ type: 'object', properties: {} })
  })

  it('names each key of an enum-keyed record as a property', () => {
    // Act
    const result = okapiToJSONSchema(
      z.record(z.enum(['sent', 'failed']), z.number())
    )

    // Assert
    expect(result).toMatchObject({
      type: 'object',
      properties: { sent: { type: 'number' }, failed: { type: 'number' } },
      required: ['sent', 'failed'],
      additionalProperties: false,
    })
  })

  it('leaves out the $schema key', () => {
    // Act
    const result = okapiToJSONSchema(z.object({ id: z.string() }))

    // Assert
    expect(result).not.toHaveProperty('$schema')
  })

  it('hands koa-okapi-router a zod whose toJSONSchema is the wrapper', () => {
    // Assert
    expect(okapiZod.toJSONSchema).toBe(okapiToJSONSchema)
    expect(okapiZod.object).toBe(z.object)
  })
})
