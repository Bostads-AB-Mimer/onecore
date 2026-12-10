import { execFile } from 'child_process'
import path from 'path'
import { promisify } from 'util'

const execFileAsync = promisify(execFile)

const NOT_A_UUID = 'not-a-loan-uuid'
const SERVICE_PATH = path.resolve(__dirname, '../scan-receipt-service')
const KEYS_ROOT = path.resolve(__dirname, '../../../..')

/**
 * pdfjs-dist is ESM only (import.meta) and jest runs this package as CommonJS,
 * so the service cannot be loaded in the jest runtime. This builds a one-page
 * PDF holding a QR code (pdf-lib + zxing-wasm/writer), runs the service on it
 * in plain node as production does, and reads the result back as JSON.
 */
async function scanPdfWithQr(qrText: string) {
  const script = `
    const { PDFDocument } = require('pdf-lib')
    const { processScannedReceipts } = require(${JSON.stringify(SERVICE_PATH)})

    async function main() {
      const { writeBarcode } = await import('zxing-wasm/writer')
      const barcode = await writeBarcode(process.env.QR_TEXT, {
        format: 'QRCode',
        scale: 4,
        withQuietZones: true,
      })
      const png = new Uint8Array(await barcode.image.arrayBuffer())

      const pdf = await PDFDocument.create()
      const page = pdf.addPage([595, 842])
      const image = await pdf.embedPng(png)
      page.drawImage(image, { x: 375, y: 622, width: 200, height: 200 })

      const result = await processScannedReceipts(
        Buffer.from(await pdf.save()),
        {}
      )
      process.stdout.write('\\nRESULT:' + JSON.stringify(result) + '\\n')
    }

    main().then(
      () => process.exit(0),
      (e) => {
        process.stderr.write(String(e && e.stack))
        process.exit(1)
      }
    )
  `
  const { stdout } = await execFileAsync(
    process.execPath,
    ['-r', 'ts-node/register/transpile-only', '-e', script],
    {
      cwd: KEYS_ROOT,
      env: { ...process.env, QR_TEXT: qrText },
      maxBuffer: 64 * 1024 * 1024,
    }
  )
  const line = stdout.split('\n').find((l) => l.startsWith('RESULT:'))
  if (!line) throw new Error(`No result in output: ${stdout}`)
  return JSON.parse(line.slice('RESULT:'.length))
}

describe('scan-receipt-service', () => {
  describe('processScannedReceipts', () => {
    it('renders a PDF page and reads its QR code', async () => {
      // A non-UUID QR is rejected before any db lookup, so no db is passed
      const result = await scanPdfWithQr(NOT_A_UUID)

      expect(result.results).toEqual([])
      expect(result.errors).toEqual([
        { error: 'invalid-uuid', details: NOT_A_UUID, pageIndices: [0] },
      ])
    }, 60000)
  })
})
