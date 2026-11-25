import {
  resolveHomeInsuranceArticleId,
  resetHomeInsuranceArticleIdForTests,
} from '../services/home-insurance-article'
import type { TenfastArticle } from '../adapters/tenfast/schemas'

const article = (_id: string, code: string): TenfastArticle => ({
  _id,
  code,
  vat: 0,
})

describe(resolveHomeInsuranceArticleId, () => {
  beforeEach(() => resetHomeInsuranceArticleIdForTests())

  it('returns the configured id without calling getArticles', async () => {
    const getArticles = jest.fn()
    const id = await resolveHomeInsuranceArticleId({
      configuredId: () => 'abc',
      getArticles,
    })
    expect(id).toBe('abc')
    expect(getArticles).not.toHaveBeenCalled()
  })

  it('finds the article with code HEMFÖR when no id is configured', async () => {
    const id = await resolveHomeInsuranceArticleId({
      configuredId: () => '',
      getArticles: async () => [article('1', 'HYRA'), article('2', 'hemför')],
    })
    expect(id).toBe('2')
  })

  it('returns null when no article has the code', async () => {
    const id = await resolveHomeInsuranceArticleId({
      configuredId: () => '',
      getArticles: async () => [article('1', 'HYRA')],
    })
    expect(id).toBeNull()
  })

  it('returns null and does not throw when getArticles fails', async () => {
    const id = await resolveHomeInsuranceArticleId({
      configuredId: () => '',
      getArticles: async () => {
        throw new Error('boom')
      },
    })
    expect(id).toBeNull()
  })
})
