enum CreateHousingNoteOfInterestErrorCodes {
  // No listing with the id, or the listing is not an apartment.
  ListingNotFound = 'listing-not-found',
  // The listing is not live: not Active, or outside its publishedFrom/publishedTo window.
  ListingNotPublished = 'listing-not-published',
  ApplicantNotFound = 'applicant-not-found',
  // The customer has no place in the housing queue.
  NotInHousingQueue = 'not-in-housing-queue',
  ApplicationProfileNotFound = 'application-profile-not-found',
  // The household is larger than the apartment's room type allows.
  TooManyResidents = 'too-many-residents',
  AlreadyApplied = 'already-applied',
  InternalError = 'internal-error',
}

export { CreateHousingNoteOfInterestErrorCodes }
