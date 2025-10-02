import { Configuration, OpenAIApi } from "openai-edge"
import {
  HallucinationDetectedError,
  ContextOverflowError,
  InvalidResponseError,
  NetworkError,
  RateLimitError,
} from "../errors"
import { Answer, Context as RAGContext, Question, AIConfig, ConfidenceMetrics } from "@/lib/types"

type AnswerInit = ConstructorParameters<typeof Answer>[0]

export interface LLMService {
  generateAnswer(
    question: Question,
    context: RAGContext,
    confidenceMetrics?: ConfidenceMetrics
  ): Promise<Answer>
  validateAnswer(answer: string, context: RAGContext): number
}

const hallucinationPatterns = [
  /as of my last update/i,
  /i don't have access to/i,
  /i cannot provide real-time/i,
  /hypothetically speaking/i,
  /in general terms/i,
]

const detectHallucination = (text: string, context: RAGContext): boolean => {
  for (const pattern of hallucinationPatterns) {
    if (pattern.test(text)) {
      return true
    }
  }

  const contextContent = context.documents.map((d) => d.content.toLowerCase()).join(" ")
  const sentences = text.split(/[.!?]/).map((sentence) => sentence.trim()).filter(Boolean)

  let unsupported = 0
  for (const sentence of sentences) {
    const keywords = sentence
      .toLowerCase()
      .split(/\s+/)
      .filter((word) => word.length > 4)

    if (!keywords.length) continue

    const matches = keywords.filter((keyword) => contextContent.includes(keyword))
    if (matches.length < Math.max(1, Math.floor(keywords.length * 0.3))) {
      unsupported++
    }
  }

  return unsupported > Math.floor(sentences.length / 2)
}

export const createLLMService = (config: AIConfig = new AIConfig()): LLMService => {
  if (!config.openAiApiKey) {
    throw new Error("OPENAI_API_KEY is required to create the LLM service.")
  }

  const client = new OpenAIApi(new Configuration({ apiKey: config.openAiApiKey }))

  const validateAnswer = (answer: string, context: RAGContext): number => {
    let score = 1

    if (detectHallucination(answer, context)) {
      score -= 0.5
    }

    if (answer.length > context.documents.reduce((len, doc) => len + doc.content.length, 0) * 1.5) {
      score -= 0.2
    }

    const uncertaintyPatterns = [
      /might/i,
      /possibly/i,
      /perhaps/i,
      /unclear/i,
      /unsure/i,
      /could/i,
    ]

    for (const pattern of uncertaintyPatterns) {
      if (pattern.test(answer)) {
        score -= 0.1
      }
    }

    return Math.max(0, Math.min(1, score))
  }

  const generateAnswer = async (
    question: Question,
    context: RAGContext,
    confidenceMetrics?: ConfidenceMetrics
  ): Promise<Answer> => {
    const start = Date.now()

    if (context.totalTokens > config.maxContextTokens) {
      throw new ContextOverflowError("Context exceeds maximum token limit", {
        contextLength: context.totalTokens,
        maxLength: config.maxContextTokens,
        truncated: context.truncated,
      })
    }

    if (!context.documents.length) {
      return new Answer({
        text: "I don't have enough information in the knowledge base to answer that question yet.",
        confidence: 0.3,
        context,
        model: config.completionModel,
        processingTimeMs: Date.now() - start,
        warnings: ["No documents matched the query"],
      })
    }

    const summary = context.documents
      .map((doc, index) => `(${index + 1}) ${doc.content}`)
      .join("\n\n")

    const prompt = [
      {
        role: "system" as const,
        content: `You are a precise technical assistant. Answer questions using ONLY the provided context. If the context lacks sufficient information, say so explicitly.`,
      },
      {
        role: "user" as const,
        content: `Question: ${question.text}\n\nContext:\n${summary}\n\nInstructions:\n- Cite sources with [number] where possible.\n- Be concise and factual.\n- If unsure, say you are unsure.`,
      },
    ]

    let completionText: string | undefined

    try {
      const response = await client.createChatCompletion({
        model: config.completionModel,
        temperature: config.temperature,
        max_tokens: 700,
        messages: prompt,
      })

      if (!response.ok) {
        if (response.status === 429) {
          throw new RateLimitError("Completion request rate limited", {
            retryAfter: Number(response.headers.get("retry-after")) * 1000 || 60000,
            provider: "openai",
          })
        }

        const details = await response.json().catch(() => ({}))
        throw new InvalidResponseError("Failed to generate completion", {
          response: details,
          expectedFormat: "OpenAI chat completion response",
        })
      }

      const data = await response.json()
      completionText = data?.choices?.[0]?.message?.content?.trim()

      if (!completionText) {
        throw new InvalidResponseError("OpenAI returned an empty completion", {
          response: data,
          expectedFormat: "Non-empty completion text",
        })
      }
    } catch (error) {
      if (error instanceof RateLimitError || error instanceof InvalidResponseError) {
        throw error
      }

      if (error instanceof Error && error.name === "TypeError") {
        throw new NetworkError("Network error during completion request", { cause: error })
      }

      throw new InvalidResponseError("Unexpected error generating completion", {
        response: error,
        expectedFormat: "OpenAI chat completion response",
      })
    }

    const answerConfidence = validateAnswer(completionText, context)
    const overallConfidence = confidenceMetrics
      ? Math.max(0, Math.min(1, confidenceMetrics.overallConfidence * 0.6 + answerConfidence * 0.4))
      : answerConfidence

    if (overallConfidence < config.confidenceThreshold && detectHallucination(completionText, context)) {
      throw new HallucinationDetectedError("Potential hallucination detected in response", {
        response: completionText,
        confidenceScore: overallConfidence,
        reason: "Generated answer fell below the configured confidence threshold",
      })
    }

    const citationMatches = completionText.match(/\[(\d+)\]/g) ?? []
    const citations = citationMatches.map((entry) => entry.replace(/[\[\]]/g, ""))

    const answerInit: AnswerInit = {
      text: completionText,
      confidence: overallConfidence,
      context,
      model: config.completionModel,
      processingTimeMs: Date.now() - start,
    }

    const warnings: string[] = []
    if (context.truncated) {
      warnings.push("Context was truncated due to length limits")
    }
    if (overallConfidence < 0.6) {
      warnings.push("Confidence is below the recommended threshold")
    }

    if (overallConfidence < 0.8) {
      answerInit.reasoning = "Confidence adjusted based on context coverage"
    }

    if (citations.length) {
      answerInit.citations = citations
    }

    if (warnings.length) {
      answerInit.warnings = warnings
    }

    return new Answer(answerInit)
  }

  return {
    generateAnswer,
    validateAnswer,
  }
}
