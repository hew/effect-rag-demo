import { Data } from "effect"

// Rate limit error with retry information
export class RateLimitError extends Data.TaggedError("RateLimitError")<{
  readonly message: string
  readonly retryAfter: number
  readonly provider: string
}> {}

// Network connectivity error
export class NetworkError extends Data.TaggedError("NetworkError")<{
  readonly message: string
  readonly cause?: unknown
}> {}

// Embedding generation error
export class EmbeddingError extends Data.TaggedError("EmbeddingError")<{
  readonly message: string
  readonly input?: string
  readonly model?: string
}> {}

// Vector search failure
export class VectorSearchError extends Data.TaggedError("VectorSearchError")<{
  readonly message: string
  readonly query?: string
  readonly threshold?: number
}> {}

// Hallucination detection error
export class HallucinationDetectedError extends Data.TaggedError("HallucinationDetected")<{
  readonly message: string
  readonly response: string
  readonly confidenceScore: number
  readonly reason: string
}> {}

// Context overflow error
export class ContextOverflowError extends Data.TaggedError("ContextOverflow")<{
  readonly message: string
  readonly contextLength: number
  readonly maxLength: number
  readonly truncated: boolean
}> {}

// Invalid API response error
export class InvalidResponseError extends Data.TaggedError("InvalidResponse")<{
  readonly message: string
  readonly response: unknown
  readonly expectedFormat: string
}> {}

// Configuration error
export class ConfigurationError extends Data.TaggedError("ConfigurationError")<{
  readonly message: string
  readonly missingKeys?: string[]
}> {}