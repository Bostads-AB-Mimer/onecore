import request from 'supertest'

import app from '../../../../app'

describe('GET /swagger.json', () => {
  it('holds KeyDetails and the KeySystem and KeyLoan definitions it uses', async () => {
    // Act
    const res = await request(app.callback()).get('/swagger.json')

    // Assert
    expect(res.status).toBe(200)
    const schemas = res.body.components.schemas
    expect(Object.keys(schemas.KeyDetails.properties)).toEqual(
      expect.arrayContaining(['keyName', 'keySystem', 'loans', 'events'])
    )
    expect(Object.keys(schemas.KeySystem.properties)).toEqual(
      expect.arrayContaining(['systemCode', 'manufacturer'])
    )
    expect(Object.keys(schemas.KeyLoan.properties)).toEqual(
      expect.arrayContaining(['loanType', 'pickedUpAt'])
    )
    // Any ref KeyDetails holds must resolve within components.schemas
    const refs = [
      ...JSON.stringify(schemas.KeyDetails).matchAll(/"\$ref":"([^"]+)"/g),
    ].map((match) => match[1])
    for (const ref of refs) {
      expect(ref).toMatch(/^#\/components\/schemas\//)
      expect(schemas).toHaveProperty(ref.replace('#/components/schemas/', ''))
    }
  })
})
