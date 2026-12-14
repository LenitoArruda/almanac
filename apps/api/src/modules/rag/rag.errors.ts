/** A dependency of /rag (vector database or embeddings provider) cannot be used right now. */
export class RagUnavailableError extends Error {
  constructor(
    readonly dependency: 'vector-database' | 'embeddings',
    message: string,
  ) {
    super(message);
    this.name = 'RagUnavailableError';
  }
}

/** The vector index has no room for the requested records. */
export class RagCapacityError extends Error {
  constructor(message = 'The local vector database is full.') {
    super(message);
    this.name = 'RagCapacityError';
  }
}

/** A single input (file or text) cannot be ingested; the reason is safe to show. */
export class RagRejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RagRejectedError';
  }
}
