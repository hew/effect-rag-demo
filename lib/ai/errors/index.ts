export class AIError extends Error {
  timestamp: Date
  cause?: unknown

  constructor(message: string, options?: { cause?: unknown }) {
    super(message)
    this.name = "AIError"
    this.timestamp = new Date()
    this.cause = options?.cause
  }
}

export class RateLimitError extends AIError {
  retryAfter: number
  provider: string

  constructor(message: string, options: { retryAfter: number; provider: string; cause?: unknown }) {
    super(message, { cause: options.cause })
    this.name = "RateLimitError"
    this.retryAfter = options.retryAfter
    this.provider = options.provider
  }
}

export class EmbeddingError extends AIError {
  input: string
  model: string

  constructor(message: string, options: { input: string; model: string; cause?: unknown }) {
    super(message, { cause: options.cause })
    this.name = "EmbeddingError"
    this.input = options.input
    this.model = options.model
  }
}

export class VectorSearchError extends AIError {
  query: string

  constructor(message: string, options: { query: string; cause?: unknown }) {
    super(message, { cause: options.cause })
    this.name = "VectorSearchError"
    this.query = options.query
  }
}

export class ContextOverflowError extends AIError {
  contextLength: number
  maxLength: number
  truncated: boolean

  constructor(message: string, options: { contextLength: number; maxLength: number; truncated: boolean; cause?: unknown }) {
    super(message, { cause: options.cause })
    this.name = "ContextOverflowError"
    this.contextLength = options.contextLength
    this.maxLength = options.maxLength
    this.truncated = options.truncated
  }
}

export class HallucinationDetectedError extends AIError {
  response: string
  confidenceScore: number
  reason: string

  constructor(message: string, options: { response: string; confidenceScore: number; reason: string; cause?: unknown }) {
    super(message, { cause: options.cause })
    this.name = "HallucinationDetectedError"
    this.response = options.response
    this.confidenceScore = options.confidenceScore
    this.reason = options.reason
  }
}

export class ModelTimeoutError extends AIError {
  duration: number
  model: string

  constructor(message: string, options: { duration: number; model: string; cause?: unknown }) {
    super(message, { cause: options.cause })
    this.name = "ModelTimeoutError"
    this.duration = options.duration
    this.model = options.model
  }
}

export class InvalidResponseError extends AIError {
  response: unknown
  expectedFormat: string

  constructor(message: string, options: { response: unknown; expectedFormat: string; cause?: unknown }) {
    super(message, { cause: options.cause })
    this.name = "InvalidResponseError"
    this.response = options.response
    this.expectedFormat = options.expectedFormat
  }
}

export class NetworkError extends AIError {
  statusCode: number | undefined

  constructor(message: string, options?: { statusCode?: number; cause?: unknown }) {
    super(message, { cause: options?.cause })
    this.name = "NetworkError"
    this.statusCode = options?.statusCode ?? undefined
  }
}

export type AIErrors =
  | AIError
  | RateLimitError
  | EmbeddingError
  | VectorSearchError
  | ContextOverflowError
  | HallucinationDetectedError
  | ModelTimeoutError
  | InvalidResponseError
  | NetworkError