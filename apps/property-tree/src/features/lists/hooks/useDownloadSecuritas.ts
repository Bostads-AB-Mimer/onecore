import { useMutation } from '@tanstack/react-query'

import { listsService } from '@/services/api/core/listsService'

import { swedishToday } from '../lib/listMessages'

const saveBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  setTimeout(() => {
    URL.revokeObjectURL(url)
    a.remove()
  }, 1000)
}

/** Downloads today's Securitas list and saves it as securitas-yyyy-mm-dd.xlsx. */
export function useDownloadSecuritas() {
  return useMutation({
    mutationFn: async () => {
      const { blob, rowCount } = await listsService.downloadSecuritas()
      const filename = `securitas-${swedishToday()}.xlsx`
      saveBlob(blob, filename)
      return { filename, rowCount }
    },
  })
}
