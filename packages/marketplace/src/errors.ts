export class MarketplaceValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MarketplaceValidationError";
  }
}
