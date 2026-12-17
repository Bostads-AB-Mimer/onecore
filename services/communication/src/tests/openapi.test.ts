import request from 'supertest'
import { communication, guides } from '@onecore/types'

import app from '../app'
import api from '../api'

describe('GET /openapi.json', () => {
  it('lists the guides and communication-log schemas with all their fields', async () => {
    // Act
    const res = await request(app.callback()).get(api.okapi.openapiJsonUrl)

    // Assert
    expect(res.status).toBe(200)
    const guideList =
      res.body.paths['/guides'].get.responses['200'].content['application/json']
        .schema
    expect(guideList.type).toBe('array')
    expect(Object.keys(guideList.items.properties).sort()).toEqual(
      Object.keys(guides.GuideSummarySchema.shape).sort()
    )
    const outboundBody =
      res.body.paths['/communication-log/outbound'].post.requestBody.content[
        'application/json'
      ].schema
    expect(Object.keys(outboundBody.properties).sort()).toEqual(
      Object.keys(communication.LogOutboundParamsSchema.shape).sort()
    )
  })
})
