/** A problem the person using the page can understand and act on, with its HTTP status. */
export class UserError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}
