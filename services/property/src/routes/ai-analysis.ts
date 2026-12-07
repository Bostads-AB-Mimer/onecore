import KoaRouter from '@koa/router'
import { generateRouteMetadata, logger } from '@onecore/utilities'
import { property } from '@onecore/types'
import { parseRequest } from '../middleware/parse-request'
import {
  analyzeComponentImage,
  ComponentAnalysisError,
} from '../adapters/berget-adapter'
import { getComponentCategoryById } from '../adapters/component-category-adapter'
import { hasDedicatedPrompt } from '../prompts/component-analysis'
import {
  constrainToTaxonomy,
  type AnalysisTaxonomy,
} from '../prompts/component-analysis/constrain-to-taxonomy'

// The AI provider rejecting the service's own key is a fault in this service's
// configuration, not in the caller's credentials — hence 503 and not 401.
const STATUS_BY_ERROR_CODE: Record<
  property.AnalyzeComponentImageErrorCode,
  number
> = {
  ai_provider_unauthorized: 503,
  ai_provider_rate_limited: 429,
  ai_provider_timeout: 504,
  invalid_ai_response: 502,
  analysis_failed: 500,
}

/**
 * @swagger
 * openapi: 3.0.0
 * tags:
 *   - name: AI Analysis
 *     description: AI-powered analysis operations for components
 */

export const routes = (router: KoaRouter) => {
  // ==================== AI COMPONENT ANALYSIS (MVP) ====================

  /**
   * @swagger
   * /components/analyze-image:
   *   post:
   *     summary: Analyze component image(s) using AI
   *     description: Upload photos to identify component type, model, or condition using AI image analysis. Can accept a typeplate/label image, product photo, or both for improved accuracy.
   *     tags:
   *       - AI Analysis
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required:
   *               - image
   *             properties:
   *               image:
   *                 type: string
   *                 description: Base64 encoded primary image (max 10MB) - can be typeplate or product photo
   *               additionalImage:
   *                 type: string
   *                 description: Optional additional base64 encoded image (max 10MB) - combine typeplate + product photo for best results
   *               categoryId:
   *                 type: string
   *                 format: uuid
   *                 description: Optional component category id from the component library - the service uses it to select the analysis prompt and to constrain the classification to the component types under that category (falls back to a general prompt when omitted or unknown)
   *     responses:
   *       200:
   *         description: Component analysis successful
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: object
   *                   properties:
   *                     componentCategory:
   *                       type: string
   *                       nullable: true
   *                       description: Broad category (e.g., Vitvara)
   *                     componentType:
   *                       type: string
   *                       nullable: true
   *                       description: Component type (e.g., Kylskåp, Diskmaskin, Tvättmaskin)
   *                     componentTypeId:
   *                       type: string
   *                       format: uuid
   *                       nullable: true
   *                       description: Id of the component library type that componentType matched - null when no categoryId was sent or the type is not in the category
   *                     componentSubtype:
   *                       type: string
   *                       nullable: true
   *                       description: Specific variant (e.g., 60cm integrerad, Fristående 190-215 liter)
   *                     manufacturer:
   *                       type: string
   *                       nullable: true
   *                       description: Brand/manufacturer name
   *                     model:
   *                       type: string
   *                       nullable: true
   *                       description: Model name/number
   *                     serialNumber:
   *                       type: string
   *                       nullable: true
   *                       description: Serial number from nameplate
   *                     estimatedAge:
   *                       type: string
   *                       nullable: true
   *                       description: Estimated age as text (e.g., 5-10 år)
   *                     condition:
   *                       type: string
   *                       nullable: true
   *                       description: Visual condition assessment (e.g., Gott skick)
   *                     specifications:
   *                       type: string
   *                       nullable: true
   *                       description: Technical specifications from label
   *                     dimensions:
   *                       type: string
   *                       nullable: true
   *                       description: Physical dimensions if visible (e.g., 60x60x85 cm)
   *                     warrantyMonths:
   *                       type: integer
   *                       nullable: true
   *                       description: Warranty duration in months if visible
   *                     ncsCode:
   *                       type: string
   *                       nullable: true
   *                       description: NCS color code if visible (format XXX or XXX.XXX)
   *                     additionalInformation:
   *                       type: string
   *                       nullable: true
   *                       description: Any other relevant visible information
   *                     confidence:
   *                       type: number
   *                       description: AI confidence score (0.0-1.0)
   *       400:
   *         description: Invalid request (e.g., image too large)
   *       429:
   *         description: The AI provider rate limit is exceeded (reason ai_provider_rate_limited)
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/AnalyzeComponentImageError'
   *       500:
   *         description: AI analysis failed (reason analysis_failed)
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/AnalyzeComponentImageError'
   *       502:
   *         description: The AI provider did not return a usable analysis (reason invalid_ai_response)
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/AnalyzeComponentImageError'
   *       503:
   *         description: The AI provider rejected the service's credentials (reason ai_provider_unauthorized)
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/AnalyzeComponentImageError'
   *       504:
   *         description: The AI provider timed out (reason ai_provider_timeout)
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/AnalyzeComponentImageError'
   */
  router.post(
    '(.*)/components/analyze-image',
    parseRequest({
      body: property.AnalyzeComponentImageRequestSchema,
    }),
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)

      try {
        const { image, additionalImage, categoryId } = ctx.request.parsedBody

        // When a category is selected, look up its name (selects the prompt)
        // and the component types under it (constrains the classification).
        // An unknown id falls back to the general prompt rather than failing.
        let taxonomy: AnalysisTaxonomy | undefined
        if (categoryId) {
          try {
            const category = await getComponentCategoryById(categoryId)
            if (category) {
              taxonomy = {
                categoryName: category.categoryName,
                types: category.componentTypes.map(({ id, typeName }) => ({
                  id,
                  typeName,
                })),
              }
              if (!hasDedicatedPrompt(category.categoryName)) {
                // Normal for most categories — but if a category that HAS a
                // dedicated overlay (e.g. "Vitvaror") is renamed in the
                // component library, this is the only signal that its
                // analyses silently degraded to the general prompt.
                logger.info(
                  { categoryId, categoryName: category.categoryName },
                  'components.analyze-image: no dedicated prompt for category, using general prompt'
                )
              }
            } else {
              logger.warn(
                { categoryId },
                'components.analyze-image: unknown categoryId, using general prompt'
              )
            }
          } catch {
            // The taxonomy is an enhancement — a failed lookup must not abort
            // the analysis (or leak the underlying error to the client). The
            // adapter has already logged the error itself.
            logger.warn(
              { categoryId },
              'components.analyze-image: category lookup failed, using general prompt'
            )
          }
        }

        const rawAnalysis = await analyzeComponentImage(
          image,
          additionalImage,
          taxonomy && {
            categoryName: taxonomy.categoryName,
            availableTypes: taxonomy.types.map((type) => type.typeName),
          }
        )

        // The prompt asks the model to stay within the category's types, but
        // nothing forces it to — enforce the taxonomy on the answer.
        const analysis = taxonomy
          ? constrainToTaxonomy(rawAnalysis, taxonomy)
          : rawAnalysis
        if (rawAnalysis.componentType !== null && !analysis.componentType) {
          logger.warn(
            { categoryId, componentType: rawAnalysis.componentType },
            'components.analyze-image: AI returned a component type outside the category, dropping it'
          )
        }

        ctx.status = 200
        ctx.body = {
          content: analysis,
          ...metadata,
        }
      } catch (err: unknown) {
        // Already logged by berget-adapter.analyzeComponentImage
        const reason: property.AnalyzeComponentImageErrorCode =
          err instanceof ComponentAnalysisError ? err.code : 'analysis_failed'

        ctx.status = STATUS_BY_ERROR_CODE[reason]
        ctx.body = {
          error:
            err instanceof ComponentAnalysisError
              ? err.message
              : 'AI analysis failed',
          reason,
          ...metadata,
        }
      }
    }
  )

  // TODO: Future enhancement - Add mode parameter validation when TYPE_PLATE mode is implemented
  // TODO: Future enhancement - Add rate limiting per user/IP
  // TODO: Future enhancement - Add more detailed error message for oversized images
}
