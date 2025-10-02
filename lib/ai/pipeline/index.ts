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
} from "@/lib/types"
import {
  RateLimitError,
  NetworkError,
  VectorSearchError,
  HallucinationDetectedError,
} from "../errors"

export type SimulatedError = "none" | "hallucination" | "rateLimit" | "network"

const baseConfig = new AIConfig({
  openAiApiKey: process.env.OPENAI_API_KEY,
  anthropicApiKey: process.env.ANTHROPIC_API_KEY,
  completionModel: process.env.LLM_MODEL || "gpt-4-turbo-preview",
})

const embeddingService = createEmbeddingService(baseConfig)
const vectorStoreService = createVectorStoreService()
const llmService = createLLMService(baseConfig)

type AnswerInit = ConstructorParameters<typeof Answer>[0]
type DocumentInit = ConstructorParameters<typeof Document>[0]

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

const buildMetrics = (embeddingConfidence: number, searchConfidence: number, context: RAGContext) => {
  const overallConfidence = embeddingConfidence * 0.2 + searchConfidence * 0.3 + context.relevanceScore * 0.5

  return new ConfidenceMetrics({
    embeddingConfidence,
    searchConfidence,
    contextRelevance: context.relevanceScore,
    answerConfidence: 0,
    overallConfidence,
  })
}

const applyHallucinationSimulation = (answer: Answer): Answer => {
  const warnings = [...(answer.warnings ?? []), "Low confidence - insufficient context"]

  const answerInit: AnswerInit = {
    text: answer.text,
    confidence: Math.min(answer.confidence, 0.45),
    context: answer.context,
    model: answer.model,
    processingTimeMs: answer.processingTimeMs,
  }

  answerInit.reasoning = answer.reasoning
    ? `${answer.reasoning} | Hallucination simulation lowered the confidence score`
    : "Hallucination simulation lowered the confidence score"

  if (answer.citations && answer.citations.length) {
    answerInit.citations = answer.citations
  }

  answerInit.warnings = warnings

  return new Answer(answerInit)
}

export const answerQuestion = async (question: Question, options?: { simulateError?: SimulatedError }): Promise<Answer> => {
  const embedding = await embeddingService.embed(question.text)
  const embeddingConfidence = embedding.vector.length > 0 ? 0.95 : 0.6

  let searchResult
  try {
    searchResult = await vectorStoreService.hybridSearch(embedding, question.text, 8)
  } catch (error) {
    if (error instanceof VectorSearchError) {
      searchResult = await vectorStoreService.keywordSearch(question.text, 8)
    } else {
      throw error
    }
  }

  const context = buildContextFromDocuments(searchResult.documents, searchResult.confidence)
  const metrics = buildMetrics(embeddingConfidence, searchResult.confidence, context)

  try {
    const answer = await llmService.generateAnswer(question, context, metrics)
    return options?.simulateError === "hallucination" ? applyHallucinationSimulation(answer) : answer
  } catch (error) {
    if (error instanceof HallucinationDetectedError) {
      const answerInit: AnswerInit = {
        text: "I don't have enough reliable information in my knowledge base to answer that question accurately.",
        confidence: Math.max(0.2, error.confidenceScore - 0.1),
        context,
        model: baseConfig.completionModel,
        processingTimeMs: 0,
        reasoning: error.reason,
        warnings: ["Hallucination detected in initial response", error.reason],
      }

      return new Answer(answerInit)
    }
    throw error
  }
}

export const answerQuestionWithCircuitBreaker = async (
  question: Question,
  simulateError: SimulatedError = "none"
): Promise<Answer> => {
  if (simulateError === "rateLimit") {
    throw new RateLimitError("Simulated rate limit reached", { retryAfter: 1500, provider: "demo" })
  }

  if (simulateError === "network") {
    throw new NetworkError("Simulated network interruption")
  }

  try {
    return await answerQuestion(question, { simulateError })
  } catch (error) {
    if (error instanceof RateLimitError) {
      await new Promise((resolve) => setTimeout(resolve, error.retryAfter))
      return answerQuestion(question, { simulateError })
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
