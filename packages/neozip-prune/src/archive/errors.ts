export class IntegrityError extends Error {
  constructor(
    message: string,
    readonly entry?: string
  ) {
    super(message);
    this.name = 'IntegrityError';
  }
}
