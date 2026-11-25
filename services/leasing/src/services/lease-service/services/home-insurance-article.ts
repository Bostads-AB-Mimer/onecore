import { logger } from '@onecore/utilities'

import config from '../../../common/config'
import { getArticles } from '../adapters/tenfast/tenfast-adapter'
import type { TenfastArticle } from '../adapters/tenfast/schemas'

export const HOME_INSURANCE_ARTICLE_CODE = 'HEMFÖR'

type Deps = {
  configuredId: () => string
  getArticles: () => Promise<TenfastArticle[]>
}

const defaultDeps: Deps = {
  configuredId: () => config.tenfast.leaseRentRows.homeInsurance.articleId,
  getArticles,
}

let resolvedId: string | null = null
let loggedMissing = false

export const resetHomeInsuranceArticleIdForTests = (): void => {
  resolvedId = null
  loggedMissing = false
}

const logMissingOnce = (): void => {
  if (loggedMissing) return
  loggedMissing = true
  logger.error({}, 'resolveHomeInsuranceArticleId: no home insurance article')
}

// Resolves the Tenfast article id for home insurance: the configured id if
// set, otherwise the id of the article with code HEMFÖR. Returns null when no
// article is found or the lookup fails. A successful result is kept in the
// module; failures are not, so a later call retries.
export const resolveHomeInsuranceArticleId = async (
  deps: Deps = defaultDeps
): Promise<string | null> => {
  const configured = deps.configuredId()
  if (configured) return configured
  if (resolvedId) return resolvedId

  try {
    const articles = await deps.getArticles()
    const wanted = HOME_INSURANCE_ARTICLE_CODE.toLocaleLowerCase('sv-SE')
    const found = articles.find(
      (a) => a.code.trim().toLocaleLowerCase('sv-SE') === wanted
    )
    if (found) {
      resolvedId = found._id
      return resolvedId
    }
  } catch (err: unknown) {
    logger.error(
      { err: err instanceof Error ? err.message : 'unknown' },
      'resolveHomeInsuranceArticleId: getArticles failed'
    )
  }
  logMissingOnce()
  return null
}
