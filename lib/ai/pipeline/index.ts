import { createEmbeddingService } from "../services/EmbeddingService"
import { createVectorStoreService } from "../services/VectorStoreService"
import { createLLMService } from "../services/LLMService"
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
  RateLimitError,
  VectorSearchError,
  HallucinationDetectedError,
} from "../errors"

type AnswerInit = ConstructorParameters<typeof Answer>[0]
type DocumentInit = ConstructorParameters<typeof Document>[0]

export interface AnswerResult {
  answer: Answer
  metrics: ConfidenceMetrics
  trace: PipelineTrace
}

const baseConfig = new AIConfig({
  openAiApiKey: process.env.OPENAI_API_KEY,
  completionModel: process.env.LLM_MODEL || "gpt-4o-mini",
})

const embeddingService = createEmbeddingService(baseConfig)
const vectorStoreService = createVectorStoreService()
const llmService = createLLMService(baseConfig)

const buildContextFromDocuments = (documents: Document[], relevance: number): RAGContext => {
  const limitedDocs = documents.slice(0, 5)
  const combinedContent = limitedDocs.map((doc) => doc.content).join(" ")
  const estimatedTokens = Math.round(combinedContent.length / 4)

  return new RAGContext({
    documents: limitedDocs,
    totalTokens: estimatedTokens,
    truncated: estimatedTokens > baseConfig.maxContextTokens,
    relevanceScore: relevance,
  })
}

const computeOverallConfidence = (embeddingConf: number, searchConf: number, contextConf: number, answerConf: number) => {
  const weighted = embeddingConf * 0.2 + searchConf * 0.25 + contextConf * 0.25 + answerConf * 0.3
  return Math.max(0, Math.min(1, weighted))
}

const finalizeMetrics = (metrics: ConfidenceMetrics, answerConfidence: number): ConfidenceMetrics => {
  return new ConfidenceMetrics({
    embeddingConfidence: metrics.embeddingConfidence,
    searchConfidence: metrics.searchConfidence,
    contextRelevance: metrics.contextRelevance,
    answerConfidence,
    overallConfidence: computeOverallConfidence(
      metrics.embeddingConfidence,
      metrics.searchConfidence,
      metrics.contextRelevance,
      answerConfidence
    ),
  })
}

const runStep = async <T>(
  name: string,
  steps: PipelineStepTrace[],
  fn: () => Promise<T>
): Promise<T> => {
  const startTime = new Date()
  try {
    const result = await fn()
    steps.push({ name, startTime, endTime: new Date(), status: "success" })
    return result
  } catch (error) {
    steps.push({
      name,
      startTime,
      endTime: new Date(),
      status: "failure",
      error: error instanceof Error ? error.message : String(error),
    })
    throw error
  }
}

export const answerQuestion = async (question: Question): Promise<AnswerResult> => {
  const steps: PipelineStepTrace[] = []
  const trace = new PipelineTrace({
    traceId: crypto.randomUUID(),
    startTime: new Date(),
    steps,
  })

  try {
    const embedding = await runStep("Generate embedding", steps, () => embeddingService.embed(question.text))
    const embeddingConfidence = embedding.vector.length > 0 ? 0.95 : 0.6

    const searchResult = await runStep("Search knowledge base", steps, async () => {
      try {
        return await vectorStoreService.hybridSearch(embedding, question.text, 8)
      } catch (error) {
        if (error instanceof VectorSearchError) {
          return vectorStoreService.keywordSearch(question.text, 8)
        }
        throw error
      }
    })

    const context = await runStep("Build context", steps, async () => buildContextFromDocuments(searchResult.documents, searchResult.confidence))

    const baseMetrics = new ConfidenceMetrics({
      embeddingConfidence,
      searchConfidence: searchResult.confidence,
      contextRelevance: context.relevanceScore,
      answerConfidence: 0,
      overallConfidence: computeOverallConfidence(embeddingConfidence, searchResult.confidence, context.relevanceScore, 0),
    })

    try {
      const answer = await runStep("Generate answer", steps, () => llmService.generateAnswer(question, context, baseMetrics))
      const metrics = finalizeMetrics(baseMetrics, answer.confidence)

      trace.steps = steps
      trace.endTime = new Date()

      return { answer, metrics, trace }
    } catch (error) {
      if (error instanceof HallucinationDetectedError) {
        const fallbackAnswerInit: AnswerInit = {
          text: "I don't have enough reliable information in my knowledge base to answer that question accurately.",
          confidence: Math.max(0.2, error.confidenceScore - 0.1),
          context,
          model: baseConfig.completionModel,
          processingTimeMs: 0,
          reasoning: error.reason,
          warnings: ["Hallucination detected in initial response", error.reason],
        }

        steps.push({
          name: "Safeguard fallback",
          startTime: new Date(),
          endTime: new Date(),
          status: "success",
        })

        const fallbackAnswer = new Answer(fallbackAnswerInit)
        const metrics = finalizeMetrics(baseMetrics, fallbackAnswer.confidence)

        trace.steps = steps
        trace.endTime = new Date()

        return { answer: fallbackAnswer, metrics, trace }
      }

      throw error
    }
  } finally {
    trace.steps = steps
    trace.endTime = new Date()
  }
}

export const answerQuestionWithCircuitBreaker = async (question: Question, attempt = 0): Promise<AnswerResult> => {
  try {
    return await answerQuestion(question)
  } catch (error) {
    if (error instanceof RateLimitError && attempt < baseConfig.maxRetries) {
      await new Promise((resolve) => setTimeout(resolve, error.retryAfter))
      return answerQuestionWithCircuitBreaker(question, attempt + 1)
    }

    throw error
  }
}

export const seedVectorStore = async (documents: Document[]): Promise<void> => {
  const docsWithEmbeddings: Document[] = []
  for (const doc of documents) {
    const embedding = await embeddingService.embed(doc.content)
    const init: DocumentInit = {
      id: doc.id,
      content: doc.content,
      embedding,
    }

    if (doc.metadata) {
      init.metadata = doc.metadata
    }

    if (doc.score !== undefined) {
      init.score = doc.score
    }

    docsWithEmbeddings.push(new Document(init))
  }
  await vectorStoreService.index(docsWithEmbeddings)
}
