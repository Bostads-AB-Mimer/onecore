import {
  WORK_ORDER_MESSAGE_ALLOWED_MIME_TYPES,
  WORK_ORDER_MESSAGE_MAX_FILE_BYTES,
  WORK_ORDER_MESSAGE_MAX_FILES,
  WorkOrderInvalidAttachmentReason,
  WorkOrderMessageImage,
} from '@onecore/types'

export type MessageFile = {
  name: string
  content: Buffer
  mimeType: string
}

export type CheckMessageFilesResult =
  | { ok: true; files: MessageFile[] }
  | { ok: false; err: WorkOrderInvalidAttachmentReason; filename?: string }

const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff])
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

// HEIC is an ISO BMFF file: a 4-byte box size, then 'ftyp', then the major
// brand. These are the HEVC-coded HEIF brands; 'mif1' alone is left out since
// it is also the major brand of AVIF and other HEIF images.
const HEIC_BRANDS = new Set([
  'heic',
  'heix',
  'heim',
  'heis',
  'hevc',
  'hevx',
  'hevm',
  'hevs',
])

const allowedMimeTypes = new Set<string>(WORK_ORDER_MESSAGE_ALLOWED_MIME_TYPES)

/**
 * Decides a file's type from its first bytes. The file name and the client's
 * ImageType are not trusted. Returns undefined for anything that is not one of
 * the recognised image types.
 */
export const detectMimeType = (content: Buffer): string | undefined => {
  if (content.subarray(0, JPEG_MAGIC.length).equals(JPEG_MAGIC)) {
    return 'image/jpeg'
  }
  if (content.subarray(0, PNG_MAGIC.length).equals(PNG_MAGIC)) {
    return 'image/png'
  }
  if (
    content.length >= 12 &&
    content.toString('latin1', 4, 8) === 'ftyp' &&
    HEIC_BRANDS.has(content.toString('latin1', 8, 12))
  ) {
    return 'image/heic'
  }
  return undefined
}

/**
 * Checks a message's images against the shared limits and decodes them. Stops
 * at the first file that breaks a rule and names it. Invalid base64 decodes to
 * bytes that match no image type, so it is reported as file-type-not-allowed.
 */
export const checkMessageFiles = (
  images: WorkOrderMessageImage[]
): CheckMessageFilesResult => {
  if (images.length > WORK_ORDER_MESSAGE_MAX_FILES) {
    return { ok: false, err: 'too-many-files' }
  }

  const files: MessageFile[] = []
  for (const image of images) {
    const content = Buffer.from(image.Base64String, 'base64')

    if (content.length > WORK_ORDER_MESSAGE_MAX_FILE_BYTES) {
      return { ok: false, err: 'file-too-large', filename: image.Filename }
    }

    const mimeType = detectMimeType(content)
    if (!mimeType || !allowedMimeTypes.has(mimeType)) {
      return {
        ok: false,
        err: 'file-type-not-allowed',
        filename: image.Filename,
      }
    }

    files.push({ name: image.Filename, content, mimeType })
  }

  return { ok: true, files }
}
