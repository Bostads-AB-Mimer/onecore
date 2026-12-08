import { GET, POST, PUT } from './baseApi'

export type ListRecipientSettings = {
  recipient: string | null
  updatedBy: string | null
  updatedAt: string | null
}

export type SentList = {
  recipient: string
  rowCount: number
  filename: string
}

// Core answers with an error text (e.g. "Ingen mottagare vald") worth showing.
const errorMessage = (error: unknown, fallback: string) =>
  (error as { error?: string } | undefined)?.error ?? fallback

export const listsService = {
  async getSecuritasSettings(): Promise<ListRecipientSettings> {
    const { data, error } = await GET('/lists/securitas/settings')
    if (error)
      throw new Error(errorMessage(error, 'Kunde inte hämta mottagaren'))
    if (!data?.content) throw new Error('No data returned from API')

    return {
      recipient: data.content.recipient ?? null,
      updatedBy: data.content.updatedBy ?? null,
      updatedAt: data.content.updatedAt ?? null,
    }
  },

  async updateSecuritasRecipient(recipient: string): Promise<void> {
    const { error } = await PUT('/lists/securitas/settings', {
      body: { recipient },
    })
    if (error)
      throw new Error(errorMessage(error, 'Kunde inte spara mottagaren'))
  },

  async sendSecuritas(): Promise<SentList> {
    const { data, error } = await POST('/lists/securitas/send')
    if (error) throw new Error(errorMessage(error, 'Kunde inte skicka listan'))
    if (!data?.content) throw new Error('No data returned from API')

    return {
      recipient: data.content.recipient ?? '',
      rowCount: data.content.rowCount ?? 0,
      filename: data.content.filename ?? '',
    }
  },
}
