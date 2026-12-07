const utilities = jest.requireActual('@onecore/utilities')
jest.mock('@onecore/utilities', () => {
  return {
    logger: {
      info: () => {
        return
      },
      warn: () => {
        return
      },
      error: () => {
        return
      },
    },
    generateRouteMetadata: jest.fn(() => ({})),
    makeSuccessResponseBody: utilities.makeSuccessResponseBody,
    buildPaginatedResponse: utilities.buildPaginatedResponse,
    buildPaginationLinks: utilities.buildPaginationLinks,
    parsePaginationParams: utilities.parsePaginationParams,
    contactDetailsMode: utilities.contactDetailsMode,
    escapeLike: utilities.escapeLike,
    placeholderEmailAddress: utilities.placeholderEmailAddress,
    placeholderPhoneNumber: utilities.placeholderPhoneNumber,
  }
})
