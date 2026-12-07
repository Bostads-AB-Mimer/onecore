import axios from 'axios'
import { ZodError } from 'zod'
import { logger } from '@onecore/utilities'
import bergetConfig from '../config/berget'
import { property } from '@onecore/types'
import { resolveComponentAnalysisPrompt } from '../prompts/component-analysis'

// AI-powered component image analysis. The system prompt is selected per
// component category (see ../prompts/component-analysis), with a general
// fallback for categories without a dedicated prompt.
// TODO: Future enhancement - Add TYPE_PLATE mode parameter for nameplate reading
// TODO: Future enhancement - Add confidence threshold warnings
// TODO: Future enhancement - Implement retry logic with exponential backoff

/**
 * A failed analysis. Callers branch on `code`; `message` is for people.
 */
export class ComponentAnalysisError extends Error {
  constructor(
    readonly code: property.AnalyzeComponentImageErrorCode,
    message: string
  ) {
    super(message)
    this.name = 'ComponentAnalysisError'
  }
}

// The model does not reliably keep JSON types apart: a number may arrive as
// "24" or "0,85", and a serial number as a bare number. Accept only strings
// that are a number and nothing else — "24 månader" or "2 år" stay rejected,
// since guessing the unit would report a wrong value as a read one.
const toFiniteNumber = (value: unknown): number | null => {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null
  }
  if (typeof value !== 'string' || value.trim() === '') {
    return null
  }
  const parsed = Number(value.trim().replace(',', '.'))
  return Number.isFinite(parsed) ? parsed : null
}

const toText = (value: unknown): unknown =>
  typeof value === 'number' && Number.isFinite(value)
    ? String(value)
    : (value ?? null)

/**
 * Analyzes component image(s) using the Berget AI API
 * Single or dual image mode. The prompt is built from the selected category and
 * the component types available under it (see ../prompts/component-analysis).
 *
 * @param base64Image - Primary base64 encoded image string (with or without data URI prefix)
 * @param additionalImage - Optional additional base64 image (e.g., typeplate + product photo)
 * @param taxonomy - Optional category context: the category name (selects the
 *   prompt) and the component type names under it (constrains the classification)
 * @returns Promise<property.AIComponentAnalysis> - Structured analysis of the component
 * @throws ComponentAnalysisError on API failure, timeout, or invalid response
 */
export const analyzeComponentImage = async (
  base64Image: string,
  additionalImage?: string,
  taxonomy?: { categoryName: string; availableTypes: string[] }
): Promise<property.AIComponentAnalysis> => {
  try {
    // Ensure primary image has data URI prefix
    let imageData = base64Image
    if (!imageData.startsWith('data:')) {
      // Assume JPEG if no prefix (most common for photos)
      imageData = `data:image/jpeg;base64,${imageData}`
    }

    // Build message content array with primary image
    const messageContent: Array<{
      type: string
      text?: string
      image_url?: { url: string }
    }> = [
      {
        type: 'text',
        text: resolveComponentAnalysisPrompt(
          taxonomy?.categoryName,
          taxonomy?.availableTypes
        ),
      },
      { type: 'image_url', image_url: { url: imageData } },
    ]

    // Add additional image if provided
    if (additionalImage) {
      let additionalImageData = additionalImage
      if (!additionalImageData.startsWith('data:')) {
        additionalImageData = `data:image/jpeg;base64,${additionalImageData}`
      }
      messageContent.push({
        type: 'image_url',
        image_url: { url: additionalImageData },
      })
    }

    const response = await axios.post(
      bergetConfig.apiUrl,
      {
        model: bergetConfig.model,
        messages: [
          {
            role: 'user',
            content: messageContent,
          },
        ],
        max_tokens: bergetConfig.maxTokens,
        temperature: bergetConfig.temperature,
      },
      {
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${bergetConfig.apiKey}`,
        },
        timeout: 30000, // 30 second timeout
      }
    )

    const content = response.data?.choices?.[0]?.message?.content
    if (!content) {
      throw new ComponentAnalysisError(
        'invalid_ai_response',
        'AI analysis failed: No content in AI response'
      )
    }

    // Extract JSON from response (AI might wrap it in markdown code blocks)
    const jsonMatch = content.match(/\{[\s\S]*\}/)
    if (!jsonMatch) {
      throw new ComponentAnalysisError(
        'invalid_ai_response',
        'AI analysis failed: Could not parse JSON from AI response'
      )
    }

    const analysis = JSON.parse(jsonMatch[0]) as Record<string, unknown>

    // The AI output is untrusted: clamp near-miss numeric values rather than
    // failing the whole analysis on them, then validate the final shape so an
    // out-of-contract response fails here (with a curated error) instead of
    // failing core's response parse downstream.
    const parsedWarranty = toFiniteNumber(analysis.warrantyMonths)
    const roundedWarranty =
      parsedWarranty !== null ? Math.round(parsedWarranty) : null
    const warrantyMonths =
      roundedWarranty !== null && roundedWarranty >= 0 ? roundedWarranty : null

    const confidence = Math.min(
      1,
      Math.max(0, toFiniteNumber(analysis.confidence) ?? 0)
    )

    return property.AIComponentAnalysisSchema.parse({
      componentCategory: toText(analysis.componentCategory),
      componentType: toText(analysis.componentType),
      // The model knows type names, not ids — the route maps the name to an id
      componentTypeId: null,
      componentSubtype: toText(analysis.componentSubtype),
      manufacturer: toText(analysis.manufacturer),
      model: toText(analysis.model),
      serialNumber: toText(analysis.serialNumber),
      estimatedAge: toText(analysis.estimatedAge),
      condition: toText(analysis.condition),
      specifications: toText(analysis.specifications),
      dimensions: toText(analysis.dimensions),
      warrantyMonths,
      ncsCode: toText(analysis.ncsCode),
      additionalInformation: toText(analysis.additionalInformation),
      confidence,
    })
  } catch (error) {
    // The curated rethrows below hide diagnostic detail from the API
    // consumer, so record the raw error (zod issues, JSON syntax error,
    // axios failure) here before mapping it
    logger.error({ err: error }, 'berget-adapter.analyzeComponentImage')

    if (error instanceof ComponentAnalysisError) {
      throw error
    }

    if (error instanceof ZodError) {
      // Don't leak raw zod issues to the API consumer
      throw new ComponentAnalysisError(
        'invalid_ai_response',
        'AI response did not match the expected format'
      )
    }

    if (error instanceof SyntaxError) {
      // The regex-extracted brace span wasn't valid JSON — same curated
      // message as when no JSON is found at all
      throw new ComponentAnalysisError(
        'invalid_ai_response',
        'AI analysis failed: Could not parse JSON from AI response'
      )
    }

    if (axios.isAxiosError(error)) {
      if (error.response?.status === 401) {
        throw new ComponentAnalysisError(
          'ai_provider_unauthorized',
          'Invalid Berget AI API key'
        )
      }
      if (error.response?.status === 429) {
        throw new ComponentAnalysisError(
          'ai_provider_rate_limited',
          'Berget AI rate limit exceeded'
        )
      }
      if (error.code === 'ECONNABORTED') {
        throw new ComponentAnalysisError(
          'ai_provider_timeout',
          'Berget AI request timeout'
        )
      }
    }

    throw new ComponentAnalysisError(
      'analysis_failed',
      error instanceof Error
        ? `AI analysis failed: ${error.message}`
        : 'AI analysis failed with unknown error'
    )
  }
}
