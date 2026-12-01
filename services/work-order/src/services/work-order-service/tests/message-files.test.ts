import { checkMessageFiles, detectMimeType } from '../message-files'

// Kept local rather than imported so these tests fail on their assertions,
// not on a missing export, until the limits exist in @onecore/types.
const MAX_FILE_BYTES = 10 * 1024 * 1024

const jpegBytes = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
])
const pngBytes = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
])
// ISO BMFF: 4-byte box size, then 'ftyp', then the major brand.
const heicBytes = Buffer.concat([
  Buffer.from([0x00, 0x00, 0x00, 0x18]),
  Buffer.from('ftypheic', 'latin1'),
  Buffer.from([0x00, 0x00, 0x00, 0x00]),
  Buffer.from('mif1heic', 'latin1'),
])

const image = (Filename: string, content: Buffer) => ({
  Filename,
  ImageType: 1,
  Base64String: content.toString('base64'),
})

describe('detectMimeType', () => {
  it.each([
    ['JPEG', jpegBytes, 'image/jpeg'],
    ['PNG', pngBytes, 'image/png'],
    ['HEIC', heicBytes, 'image/heic'],
  ])('recognises %s by its magic bytes', (_kind, content, expected) => {
    expect(detectMimeType(content)).toBe(expected)
  })

  it.each([
    ['an executable', Buffer.from('MZ\x90\x00rest', 'latin1')],
    ['a PDF', Buffer.from('%PDF-1.7\n', 'latin1')],
    ['empty content', Buffer.alloc(0)],
  ])('returns undefined for %s', (_kind, content) => {
    expect(detectMimeType(content)).toBeUndefined()
  })
})

describe('checkMessageFiles', () => {
  it.each([
    ['a.jpg', jpegBytes, 'image/jpeg'],
    ['b.png', pngBytes, 'image/png'],
    ['c.heic', heicBytes, 'image/heic'],
  ])('accepts %s', (name, content, mimeType) => {
    expect(checkMessageFiles([image(name, content)])).toEqual({
      ok: true,
      files: [{ name, content, mimeType }],
    })
  })

  it('accepts no images', () => {
    expect(checkMessageFiles([])).toEqual({ ok: true, files: [] })
  })

  it('accepts a file of exactly the maximum size', () => {
    const content = Buffer.alloc(MAX_FILE_BYTES)
    jpegBytes.copy(content)

    const result = checkMessageFiles([image('max.jpg', content)])

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.files).toHaveLength(1)
      expect(result.files[0].content.length).toBe(MAX_FILE_BYTES)
      expect(result.files[0].mimeType).toBe('image/jpeg')
    }
  })

  it('rejects a file one byte over the maximum size, naming it', () => {
    const content = Buffer.alloc(MAX_FILE_BYTES + 1)
    jpegBytes.copy(content)

    expect(checkMessageFiles([image('big.jpg', content)])).toEqual({
      ok: false,
      err: 'file-too-large',
      filename: 'big.jpg',
    })
  })

  it('accepts five files', () => {
    const images = Array.from({ length: 5 }, (_, i) =>
      image(`${i}.jpg`, jpegBytes)
    )

    const result = checkMessageFiles(images)

    expect(result.ok).toBe(true)
    if (result.ok) expect(result.files).toHaveLength(5)
  })

  it('rejects six files as too-many-files', () => {
    const images = Array.from({ length: 6 }, (_, i) =>
      image(`${i}.jpg`, jpegBytes)
    )

    expect(checkMessageFiles(images)).toEqual({
      ok: false,
      err: 'too-many-files',
    })
  })

  it('rejects content that is not an allowed image type, naming it', () => {
    expect(
      checkMessageFiles([
        image('a.jpg', jpegBytes),
        image('doc.jpg', Buffer.from('%PDF-1.7\n', 'latin1')),
      ])
    ).toEqual({ ok: false, err: 'file-type-not-allowed', filename: 'doc.jpg' })
  })

  it('rejects invalid base64 as file-type-not-allowed', () => {
    expect(
      checkMessageFiles([
        { Filename: 'x.jpg', ImageType: 1, Base64String: '!!!not base64***' },
      ])
    ).toEqual({ ok: false, err: 'file-type-not-allowed', filename: 'x.jpg' })
  })
})
