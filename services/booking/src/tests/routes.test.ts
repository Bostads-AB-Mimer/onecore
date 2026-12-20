import request from 'supertest'
import app from '../app'

describe('request validation', () => {
  it('answers a malformed JSON body with 400', async () => {
    const response = await request(app.callback())
      .post('/households/123-456-78-0001/bookings')
      .set('Content-Type', 'application/json')
      .send('{"objectId": 1,')
    expect(response.status).toBe(400)
  })

  it('answers a rental object code in the wrong shape with 400', async () => {
    const response = await request(app.callback()).get(
      '/households/Andersson/bookings'
    )
    expect(response.status).toBe(400)
  })
})
