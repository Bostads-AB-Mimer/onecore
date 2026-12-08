/** A failed list request: the HTTP status and core's reason code. */
export class ListsApiError extends Error {
  constructor(
    readonly status: number,
    readonly reason: string | undefined,
    serverMessage?: string
  ) {
    super(serverMessage ?? `Request failed with status ${status}`)
    this.name = 'ListsApiError'
  }
}
