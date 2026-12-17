// In its own module so that the cron script can recognise it without
// loading the service and its adapters.
export class CsvError extends Error {
  constructor(message: string) {
    super(message)
  }
}
