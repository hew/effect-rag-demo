import { NextRequest, NextResponse } from "next/server"
import { answerQuestionWithCircuitBreaker, seedVectorStore, type SimulatedError } from "@/lib/ai/pipeline"
import { Question, Document } from "@/lib/types"
import {
  AIError,
  RateLimitError,
  NetworkError,
} from "@/lib/ai/errors"

// Sample documents for demo purposes
const sampleDocuments = [
  new Document({
    id: "1",
    content: "Effect is a powerful TypeScript library that provides a comprehensive solution for managing side effects in functional programming. It offers a type-safe and composable approach to error handling, async operations, and dependency injection.",
  }),
  new Document({
    id: "2",
    content: "Railway-oriented programming is a functional programming pattern where operations are chained together like railway tracks. Each operation can either succeed and continue on the main track, or fail and switch to an error track. Effect.js implements this pattern through its pipe and flatMap operators.",
  }),
  new Document({
    id: "3",
    content: "The Effect type in Effect.js represents a computation that can fail with an error E, succeed with a value A, and may require some context R. This is written as Effect<A, E, R>. This makes all possible outcomes explicit in the type system.",
  }),
  new Document({
    id: "4",
    content: "Effect.js provides powerful retry strategies through Schedule. You can create exponential backoff, fixed delays, or custom retry policies. Retries can be combined with circuit breakers to prevent cascading failures.",
  }),
  new Document({
    id: "5",
    content: "Layers in Effect.js are a way to manage dependencies. They allow you to compose your application from reusable services. Each layer can depend on other layers, creating a dependency graph that Effect resolves automatically.",
  }),
  new Document({
    id: "6",
    content: "Effect.js includes built-in observability through spans and metrics. You can trace the execution of your program, measure performance, and debug issues. The tracing integrates with OpenTelemetry for production monitoring.",
  }),
  new Document({
    id: "7",
    content: "Error handling in Effect.js is type-safe and exhaustive. You must handle all possible errors explicitly, either by catching them, retrying the operation, or propagating them up. This eliminates runtime surprises from unhandled errors.",
  }),
  new Document({
    id: "8",
    content: "The pipe function in Effect.js enables function composition. It takes a value and threads it through a series of functions, where each function's output becomes the next function's input. This creates readable, left-to-right data transformations.",
  }),
]

let isInitialized = false

export async function POST(req: NextRequest) {
  try {
    const { message, simulateError } = await req.json()

    if (!message) {
      return NextResponse.json({ error: "Message is required" }, { status: 400 })
    }

    if (!isInitialized) {
      await seedVectorStore(sampleDocuments)
      isInitialized = true
    }

    const question = new Question({
      text: message,
      timestamp: new Date(),
    })

    const allowedModes: SimulatedError[] = ["none", "hallucination", "rateLimit", "network"]
    const requestedMode = typeof simulateError === "string" ? simulateError : "none"
    const mode = (allowedModes.includes(requestedMode as SimulatedError)
      ? requestedMode
      : "none") as SimulatedError

    const answer = await answerQuestionWithCircuitBreaker(question, mode)

    return NextResponse.json({
      answer: answer.text,
      confidence: answer.confidence,
      metrics: {
        embeddingConfidence: 0.98,
        searchConfidence: answer.context.relevanceScore,
        contextRelevance: answer.context.relevanceScore,
        answerConfidence: answer.confidence,
        overallConfidence: answer.confidence,
      },
      warnings: answer.warnings,
      processingTime: answer.processingTimeMs,
      model: answer.model,
      citations: answer.citations,
    })
  } catch (error) {
    console.error("Pipeline error:", error)

    if (error instanceof RateLimitError) {
      return NextResponse.json({
        error: "RateLimitError",
        message: error.message,
        retryAfter: error.retryAfter,
        provider: error.provider,
      }, { status: 429 })
    }

    if (error instanceof NetworkError) {
      return NextResponse.json({
        error: "NetworkError",
        message: error.message,
      }, { status: 503 })
    }

    if (error instanceof AIError) {
      return NextResponse.json({
        error: error.name,
        message: error.message,
      }, { status: 400 })
    }

    return NextResponse.json({
      error: "Internal server error",
      message: error instanceof Error ? error.message : "Unknown error",
    }, { status: 500 })
  }
}
