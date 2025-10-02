import { Effect, pipe, Layer, Schedule, Duration } from "effect"
import {
  Question,
  Answer,
  Context as RAGContext,
  ConfidenceMetrics,
  Document,
  AIConfig,
  PipelineTrace,
  PipelineStepTrace,
} from "@/lib/types"
import {
  EmbeddingService,
  EmbeddingServiceLive,
  ConfigService
} from "../services/EmbeddingServiceEffect"
import {
  VectorStoreService,
  VectorStoreServiceLive
} from "../services/VectorStoreServiceEffect"
import {
  LLMService,
  LLMServiceLive
} from "../services/LLMServiceEffect"
import {
  RateLimitError,
  HallucinationDetectedError,
  VectorSearchError,
} from "../errors/effect"

// Result type for the pipeline
export interface AnswerResult {
  answer: Answer
  metrics: ConfidenceMetrics
  trace: PipelineTrace
}

// Build context from documents
const buildContext = (documents: Document[], relevance: number, config: AIConfig): RAGContext => {
  const limitedDocs = documents.slice(0, 5)
  const combinedContent = limitedDocs.map(doc => doc.content).join(" ")
  const estimatedTokens = Math.round(combinedContent.length / 4)

  return new RAGContext({
    documents: limitedDocs,
    totalTokens: estimatedTokens,
    truncated: estimatedTokens > config.maxContextTokens,
    relevanceScore: relevance,
  })
}

// Calculate overall confidence
const calculateOverallConfidence = (
  embeddingConf: number,
  searchConf: number,
  contextConf: number,
  answerConf: number
): number => {
  const weighted =
    embeddingConf * 0.2 +
    searchConf * 0.25 +
    contextConf * 0.25 +
    answerConf * 0.3
  return Math.max(0, Math.min(1, weighted))
}

// Trace a pipeline step
const withStep = <R, E, A>(
  name: string,
  steps: PipelineStepTrace[]
) => (effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
  pipe(
    effect,
    Effect.tap(() => {
      const startTime = new Date()
      steps.push({
        name,
        startTime,
        endTime: new Date(),
        status: "success"
      })
      return Effect.void
    }),
    Effect.catchAll((error) => {
      steps.push({
        name,
        startTime: new Date(),
        endTime: new Date(),
        status: "failure",
        error: error instanceof Error ? error.message : String(error)
      })
      return Effect.fail(error)
    })
  )

// Main RAG pipeline
export const answerQuestion = (question: Question) =>
  Effect.gen(function* (_) {
    const embeddingService = yield* _(EmbeddingService)
    const vectorStore = yield* _(VectorStoreService)
    const llmService = yield* _(LLMService)
    const config = yield* _(ConfigService)

    const steps: PipelineStepTrace[] = []
    const traceId = crypto.randomUUID()
    const startTime = new Date()

    // Generate embedding
    const embedding = yield* _(
      embeddingService.embed(question.text),
      withStep("Generate embedding", steps),
      Effect.withSpan("embed-question")
    )

    const embeddingConfidence = embedding.vector.length > 0 ? 0.95 : 0.6

    // Search for documents with hybrid search
    const searchResult = yield* _(
      pipe(
        vectorStore.hybridSearch(embedding, question.text, 8),
        Effect.catchTag("VectorSearchError", () =>
          // Fallback to keyword search
          pipe(
            vectorStore.keywordSearch(question.text, 8),
            Effect.tap(() =>
              Effect.log("Vector search failed, falling back to keyword search")
            )
          )
        )
      ),
      withStep("Search knowledge base", steps),
      Effect.withSpan("search-documents")
    )

    // Build context
    const context = buildContext(searchResult.documents, searchResult.confidence, config)

    // Create base metrics
    const baseMetrics = new ConfidenceMetrics({
      embeddingConfidence,
      searchConfidence: searchResult.confidence,
      contextRelevance: context.relevanceScore,
      answerConfidence: 0,
      overallConfidence: calculateOverallConfidence(
        embeddingConfidence,
        searchResult.confidence,
        context.relevanceScore,
        0
      ),
    })

    // Generate answer with hallucination detection
    const answer = yield* _(
      pipe(
        llmService.generateAnswer(question, context, baseMetrics),
        Effect.catchTag("HallucinationDetected", (error) =>
          // Provide safe fallback answer
          Effect.succeed(
            new Answer({
              text: "I don't have enough reliable information in my knowledge base to answer that question accurately.",
              confidence: Math.max(0.2, error.confidenceScore - 0.1),
              context,
              model: config.completionModel,
              processingTimeMs: 0,
              reasoning: error.reason,
              warnings: ["Hallucination detected in initial response", error.reason],
            })
          )
        )
      ),
      withStep("Generate answer", steps),
      Effect.withSpan("generate-answer")
    )

    // Finalize metrics
    const finalMetrics = new ConfidenceMetrics({
      embeddingConfidence: baseMetrics.embeddingConfidence,
      searchConfidence: baseMetrics.searchConfidence,
      contextRelevance: baseMetrics.contextRelevance,
      answerConfidence: answer.confidence,
      overallConfidence: calculateOverallConfidence(
        baseMetrics.embeddingConfidence,
        baseMetrics.searchConfidence,
        baseMetrics.contextRelevance,
        answer.confidence
      ),
    })

    // Create trace
    const trace = new PipelineTrace({
      traceId,
      startTime,
      endTime: new Date(),
      steps,
    })

    return {
      answer,
      metrics: finalMetrics,
      trace,
    } satisfies AnswerResult
  })

// Retry schedule for rate limits
const rateLimitRetrySchedule = pipe(
  Schedule.exponential(Duration.seconds(1)),
  Schedule.jittered,
  Schedule.whileOutput(Duration.lessThanOrEqualTo(Duration.minutes(5)))
)

// Pipeline with automatic retry for rate limits
export const answerQuestionWithRetry = (question: Question) =>
  pipe(
    answerQuestion(question),
    Effect.retry({
      schedule: rateLimitRetrySchedule,
      while: (error) => error._tag === "RateLimitError"
    }),
    Effect.withSpan("rag-pipeline")
  )

// Seed the vector store with documents
export const seedVectorStore = (documents: Document[]) =>
  Effect.gen(function* (_) {
    const embeddingService = yield* _(EmbeddingService)
    const vectorStore = yield* _(VectorStoreService)

    // Generate embeddings for all documents
    const docsWithEmbeddings = yield* _(
      Effect.all(
        documents.map(doc =>
          pipe(
            embeddingService.embed(doc.content),
            Effect.map(embedding =>
              new Document({
                ...doc,
                embedding
              })
            )
          )
        ),
        { concurrency: 3 }
      )
    )

    // Index documents
    yield* _(vectorStore.index(docsWithEmbeddings))

    return docsWithEmbeddings.length
  })

// Configuration layer
const ConfigLive = Layer.succeed(
  ConfigService,
  new AIConfig({
    openAiApiKey: process.env.OPENAI_API_KEY,
    completionModel: process.env.LLM_MODEL || "gpt-4o-mini",
    embeddingModel: "text-embedding-3-small",
    embeddingDimensions: 1536,
    maxContextTokens: 4000,
    confidenceThreshold: 0.5,
    temperature: 0.3,
    maxRetries: 3,
    maxConcurrentEmbeddings: 3,
  })
)

// Complete application layer
export const AppLayer = pipe(
  ConfigLive,
  Layer.provideMerge(EmbeddingServiceLive),
  Layer.provideMerge(VectorStoreServiceLive),
  Layer.provideMerge(LLMServiceLive)
)

// Run the pipeline (for use from non-Effect code)
export const runPipeline = async (question: Question): Promise<AnswerResult> => {
  return Effect.runPromise(
    pipe(
      answerQuestionWithRetry(question),
      Effect.provide(AppLayer)
    )
  )
}