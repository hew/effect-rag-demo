export type MetadataRecord = Record<string, unknown>

export class Question {
  text: string
  userId: string | undefined
  conversationId: string | undefined
  timestamp: Date

  constructor(init: {
    text: string
    userId?: string
    conversationId?: string
    timestamp?: Date
  }) {
    this.text = init.text
    this.userId = init.userId ?? undefined
    this.conversationId = init.conversationId ?? undefined
    this.timestamp = init.timestamp ?? new Date()
  }
}

export class Embedding {
  vector: number[]
  text: string
  model: string
  dimensions: number
  timestamp: Date

  constructor(init: {
    vector: number[]
    text: string
    model: string
    dimensions: number
    timestamp?: Date
  }) {
    this.vector = init.vector
    this.text = init.text
    this.model = init.model
    this.dimensions = init.dimensions
    this.timestamp = init.timestamp ?? new Date()
  }
}

export class Document {
  id: string
  content: string
  metadata: MetadataRecord | undefined
  embedding: Embedding | undefined
  score: number | undefined

  constructor(init: {
    id: string
    content: string
    metadata?: MetadataRecord
    embedding?: Embedding
    score?: number
  }) {
    this.id = init.id
    this.content = init.content
    this.metadata = init.metadata ?? undefined
    this.embedding = init.embedding ?? undefined
    this.score = init.score ?? undefined
  }
}

export type SearchType = "vector" | "keyword" | "hybrid"

export class SearchResult {
  documents: Document[]
  query: string
  totalResults: number
  searchType: SearchType
  confidence: number

  constructor(init: {
    documents: Document[]
    query: string
    totalResults: number
    searchType: SearchType
    confidence: number
  }) {
    this.documents = init.documents
    this.query = init.query
    this.totalResults = init.totalResults
    this.searchType = init.searchType
    this.confidence = Math.max(0, Math.min(1, init.confidence))
  }
}

export class Context {
  documents: Document[]
  totalTokens: number
  truncated: boolean
  relevanceScore: number

  constructor(init: {
    documents: Document[]
    totalTokens: number
    truncated: boolean
    relevanceScore: number
  }) {
    this.documents = init.documents
    this.totalTokens = init.totalTokens
    this.truncated = init.truncated
    this.relevanceScore = Math.max(0, Math.min(1, init.relevanceScore))
  }
}

export class Answer {
  text: string
  confidence: number
  context: Context
  model: string
  reasoning: string | undefined
  citations: string[] | undefined
  processingTimeMs: number
  warnings: string[] | undefined

  constructor(init: {
    text: string
    confidence: number
    context: Context
    model: string
    reasoning?: string
    citations?: string[]
    processingTimeMs: number
    warnings?: string[]
  }) {
    this.text = init.text
    this.confidence = Math.max(0, Math.min(1, init.confidence))
    this.context = init.context
    this.model = init.model
    this.reasoning = init.reasoning ?? undefined
    this.citations = init.citations ?? undefined
    this.processingTimeMs = init.processingTimeMs
    this.warnings = init.warnings ?? undefined
  }
}

export class ConfidenceMetrics {
  embeddingConfidence: number
  searchConfidence: number
  contextRelevance: number
  answerConfidence: number
  overallConfidence: number

  constructor(init: {
    embeddingConfidence: number
    searchConfidence: number
    contextRelevance: number
    answerConfidence: number
    overallConfidence: number
  }) {
    this.embeddingConfidence = ConfidenceMetrics.clamp(init.embeddingConfidence)
    this.searchConfidence = ConfidenceMetrics.clamp(init.searchConfidence)
    this.contextRelevance = ConfidenceMetrics.clamp(init.contextRelevance)
    this.answerConfidence = ConfidenceMetrics.clamp(init.answerConfidence)
    this.overallConfidence = ConfidenceMetrics.clamp(init.overallConfidence)
  }

  private static clamp(value: number) {
    return Math.max(0, Math.min(1, value))
  }
}

export interface PipelineStepTrace {
  name: string
  startTime: Date
  endTime?: Date
  status: "pending" | "running" | "success" | "failure"
  error?: string
  metadata?: MetadataRecord
}

export class PipelineTrace {
  traceId: string
  startTime: Date
  endTime: Date | undefined
  steps: PipelineStepTrace[]

  constructor(init: {
    traceId: string
    startTime?: Date
    endTime?: Date
    steps?: PipelineStepTrace[]
  }) {
    this.traceId = init.traceId
    this.startTime = init.startTime ?? new Date()
    this.endTime = init.endTime ?? undefined
    this.steps = init.steps ?? []
  }
}

export class AIConfig {
  openAiApiKey: string | undefined
  anthropicApiKey: string | undefined
  embeddingModel: string
  completionModel: string
  maxRetries: number
  timeoutMs: number
  maxContextTokens: number
  temperature: number
  confidenceThreshold: number

  constructor(init: Partial<AIConfig> = {}) {
    this.openAiApiKey = init.openAiApiKey
    this.anthropicApiKey = init.anthropicApiKey
    this.embeddingModel = init.embeddingModel ?? "text-embedding-ada-002"
    this.completionModel = init.completionModel ?? "gpt-4-turbo-preview"
    this.maxRetries = init.maxRetries ?? 3
    this.timeoutMs = init.timeoutMs ?? 30000
    this.maxContextTokens = init.maxContextTokens ?? 4000
    this.temperature = init.temperature ?? 0.7
    this.confidenceThreshold = init.confidenceThreshold ?? 0.7
  }
}
