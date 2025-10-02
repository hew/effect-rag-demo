import { Effect, Context, Layer, pipe } from "effect"
import { Configuration, OpenAIApi } from "openai-edge"
import { Answer, Context as RAGContext, Question, AIConfig, ConfidenceMetrics } from "@/lib/types"
import {
  RateLimitError,
  NetworkError,
  HallucinationDetectedError,
  ContextOverflowError,
  InvalidResponseError,
  ConfigurationError,
} from "../errors/effect"
import { ConfigService } from "./EmbeddingServiceEffect"

// Service interface
export interface LLMService {
  readonly generateAnswer: (
    question: Question,
    context: RAGContext,
    metrics?: ConfidenceMetrics
  ) => Effect.Effect<
    Answer,
    | HallucinationDetectedError
    | ContextOverflowError
    | InvalidResponseError
    | RateLimitError
    | NetworkError
  >
  readonly validateAnswer: (answer: string, context: RAGContext) => number
}

// Service tag for dependency injection
export const LLMService = Context.GenericTag<LLMService>("LLMService")

// Hallucination patterns to detect
const hallucinationPatterns = [
  /as of my last update/i,
  /i don't have access to/i,
  /i cannot provide real-time/i,
  /hypothetically speaking/i,
  /in general terms/i,
]

// Detect potential hallucination
const detectHallucination = (text: string, context: RAGContext): boolean => {
  // Check for common hallucination patterns
  for (const pattern of hallucinationPatterns) {
    if (pattern.test(text)) return true
  }

  // Check if answer contains information not in context
  const contextContent = context.documents
    .map(d => d.content.toLowerCase())
    .join(" ")

  const sentences = text
    .split(/[.!?]/)
    .map(s => s.trim())
    .filter(Boolean)

  let unsupported = 0
  for (const sentence of sentences) {
    const keywords = sentence
      .toLowerCase()
      .split(/\s+/)
      .filter(word => word.length > 4)

    if (!keywords.length) continue

    const matches = keywords.filter(keyword =>
      contextContent.includes(keyword)
    )

    if (matches.length < Math.max(1, Math.floor(keywords.length * 0.3))) {
      unsupported++
    }
  }

  return unsupported > Math.floor(sentences.length / 2)
}

// Implementation
const makeLLMService = Effect.gen(function* (_) {
  const config = yield* _(ConfigService)

  if (!config.openAiApiKey) {
    yield* _(Effect.fail(new ConfigurationError({
      message: "OpenAI API key is required",
      missingKeys: ["openAiApiKey"]
    })))
  }

  const client = new OpenAIApi(new Configuration({
    apiKey: config.openAiApiKey
  }))

  const validateAnswer = (answer: string, context: RAGContext): number => {
    let score = 1

    // Check for hallucination
    if (detectHallucination(answer, context)) {
      score -= 0.5
    }

    // Check if answer is too long compared to context
    const contextLength = context.documents.reduce((len, doc) => len + doc.content.length, 0)
    if (answer.length > contextLength * 1.5) {
      score -= 0.2
    }

    // Check for uncertainty patterns
    const uncertaintyPatterns = [
      /might/i, /possibly/i, /perhaps/i,
      /unclear/i, /unsure/i, /could/i
    ]

    for (const pattern of uncertaintyPatterns) {
      if (pattern.test(answer)) {
        score -= 0.1
      }
    }

    return Math.max(0, Math.min(1, score))
  }

  const generateAnswer = (
    question: Question,
    context: RAGContext,
    metrics?: ConfidenceMetrics
  ) =>
    Effect.gen(function* (_) {
      const startTime = Date.now()

      // Check context size
      if (context.totalTokens > config.maxContextTokens) {
        yield* _(Effect.fail(new ContextOverflowError({
          message: "Context exceeds maximum token limit",
          contextLength: context.totalTokens,
          maxLength: config.maxContextTokens,
          truncated: context.truncated
        })))
      }

      // Handle empty context
      if (!context.documents.length) {
        return new Answer({
          text: "I don't have enough information in the knowledge base to answer that question yet.",
          confidence: 0.3,
          context,
          model: config.completionModel,
          processingTimeMs: Date.now() - startTime,
          warnings: ["No documents matched the query"]
        })
      }

      // Build context summary
      const summary = context.documents
        .map((doc, index) => `(${index + 1}) ${doc.content}`)
        .join("\n\n")

      const prompt = [
        {
          role: "system" as const,
          content: `You are a precise technical assistant. Answer questions using ONLY the provided context. If the context lacks sufficient information, say so explicitly.`
        },
        {
          role: "user" as const,
          content: `Question: ${question.text}\n\nContext:\n${summary}\n\nInstructions:\n- Cite sources with [number] where possible.\n- Be concise and factual.\n- If unsure, say you are unsure.`
        }
      ]

      // Call OpenAI API
      const response = yield* _(
        Effect.tryPromise({
          try: async () => {
            const res = await client.createChatCompletion({
              model: config.completionModel,
              temperature: config.temperature,
              max_tokens: 700,
              messages: prompt
            })

            if (!res.ok) {
              if (res.status === 429) {
                const retryAfter = Number(res.headers.get("retry-after")) * 1000 || 60000
                throw new RateLimitError({
                  message: "Completion request rate limited",
                  retryAfter,
                  provider: "openai"
                })
              }

              const details = await res.json().catch(() => ({}))
              throw new InvalidResponseError({
                message: "Failed to generate completion",
                response: details,
                expectedFormat: "OpenAI chat completion response"
              })
            }

            return res.json()
          },
          catch: (error) => {
            if (error instanceof RateLimitError || error instanceof InvalidResponseError) {
              return error
            }

            if (error instanceof Error && error.name === "TypeError") {
              return new NetworkError({
                message: "Network error during completion request",
                cause: error
              })
            }

            return new InvalidResponseError({
              message: "Unexpected error generating completion",
              response: error,
              expectedFormat: "OpenAI chat completion response"
            })
          }
        })
      )

      const completionText = response?.choices?.[0]?.message?.content?.trim()

      if (!completionText) {
        yield* _(Effect.fail(new InvalidResponseError({
          message: "OpenAI returned an empty completion",
          response: response,
          expectedFormat: "Non-empty completion text"
        })))
      }

      // Validate answer
      const answerConfidence = validateAnswer(completionText, context)
      const overallConfidence = metrics
        ? Math.max(0, Math.min(1, metrics.overallConfidence * 0.6 + answerConfidence * 0.4))
        : answerConfidence

      // Check for hallucination
      if (overallConfidence < config.confidenceThreshold && detectHallucination(completionText, context)) {
        yield* _(Effect.fail(new HallucinationDetectedError({
          message: "Potential hallucination detected",
          response: completionText,
          confidenceScore: overallConfidence,
          reason: "Generated answer fell below confidence threshold"
        })))
      }

      // Extract citations
      const citationMatches = completionText.match(/\[(\d+)\]/g) ?? []
      const citations = citationMatches.map(entry => entry.replace(/[\[\]]/g, ""))

      // Build warnings
      const warnings: string[] = []
      if (context.truncated) {
        warnings.push("Context was truncated due to length limits")
      }
      if (overallConfidence < 0.6) {
        warnings.push("Confidence is below recommended threshold")
      }

      return new Answer({
        text: completionText,
        confidence: overallConfidence,
        context,
        model: config.completionModel,
        processingTimeMs: Date.now() - startTime,
        reasoning: overallConfidence < 0.8 ? "Confidence adjusted based on context coverage" : undefined,
        citations: citations.length > 0 ? citations : undefined,
        warnings: warnings.length > 0 ? warnings : undefined
      })
    })

  return {
    generateAnswer,
    validateAnswer
  } satisfies LLMService
})

// Service Layer
export const LLMServiceLive = Layer.effect(
  LLMService,
  makeLLMService
)

// Test implementation
export const LLMServiceTest = Layer.succeed(
  LLMService,
  {
    generateAnswer: (_question: Question, context: RAGContext) =>
      Effect.succeed(new Answer({
        text: "This is a test answer based on the provided context.",
        confidence: 0.9,
        context,
        model: "test-model",
        processingTimeMs: 100
      })),
    validateAnswer: (_answer: string, _context: RAGContext) => 0.85
  }
)