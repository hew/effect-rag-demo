import {
  HallucinationDetectedError,
  ContextOverflowError,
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

    const answerText = `Based on the retrieved documents, here is what I found:\n\n${summary}\n\nIn summary: ${question.text}`

    const answerConfidence = validateAnswer(answerText, context)
    const overallConfidence = confidenceMetrics
      ? Math.max(0, Math.min(1, confidenceMetrics.overallConfidence * 0.6 + answerConfidence * 0.4))
      : answerConfidence

    if (overallConfidence < config.confidenceThreshold && detectHallucination(answerText, context)) {
      throw new HallucinationDetectedError("Potential hallucination detected in response", {
        response: answerText,
        confidenceScore: overallConfidence,
        reason: "Generated answer fell below the configured confidence threshold",
      })
    }

    const citations = context.documents.map((_, index) => `${index + 1}`)
    const warnings: string[] = []
    if (context.truncated) {
      warnings.push("Context was truncated due to length limits")
    }
    if (overallConfidence < 0.6) {
      warnings.push("Confidence is below the recommended threshold")
    }

    const answerInit: AnswerInit = {
      text: answerText,
      confidence: overallConfidence,
      context,
      model: config.completionModel,
      processingTimeMs: Date.now() - start,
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
