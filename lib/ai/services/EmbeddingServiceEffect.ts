import { Effect, Context, Layer, pipe } from "effect"
import { Configuration, OpenAIApi } from "openai-edge"
import { Embedding, AIConfig } from "@/lib/types"
import {
  RateLimitError,
  NetworkError,
  EmbeddingError,
  ConfigurationError,
} from "../errors/effect"

// Service interface
export interface EmbeddingService {
  readonly embed: (text: string) => Effect.Effect<Embedding, EmbeddingError | RateLimitError | NetworkError>
  readonly embedBatch: (texts: string[]) => Effect.Effect<Embedding[], EmbeddingError | RateLimitError | NetworkError>
}

// Service tag for dependency injection
export const EmbeddingService = Context.GenericTag<EmbeddingService>("EmbeddingService")

// Configuration service
export const ConfigService = Context.GenericTag<AIConfig>("AIConfig")

// Implementation
const makeEmbeddingService = Effect.gen(function* (_) {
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

  const embed = (text: string) =>
    Effect.tryPromise({
      try: async () => {
        const response = await client.createEmbedding({
          model: config.embeddingModel || "text-embedding-3-small",
          input: text,
          dimensions: config.embeddingDimensions,
        })

        if (!response.ok) {
          if (response.status === 429) {
            const retryAfter = Number(response.headers.get("retry-after")) * 1000 || 60000
            throw new RateLimitError({
              message: "Embedding API rate limited",
              retryAfter,
              provider: "openai"
            })
          }

          const error = await response.json().catch(() => ({}))
          throw new EmbeddingError({
            message: `Embedding API error: ${response.status}`,
            input: text.substring(0, 100),
            model: config.embeddingModel
          })
        }

        const data = await response.json()
        const vector = data?.data?.[0]?.embedding

        if (!vector || !Array.isArray(vector)) {
          throw new EmbeddingError({
            message: "Invalid embedding response format",
            input: text.substring(0, 100),
            model: config.embeddingModel
          })
        }

        return new Embedding({
          vector,
          model: config.embeddingModel || "text-embedding-3-small",
          dimensions: vector.length
        })
      },
      catch: (error) => {
        if (error instanceof RateLimitError || error instanceof EmbeddingError) {
          return error
        }

        if (error instanceof Error && error.name === "TypeError") {
          return new NetworkError({
            message: "Network error during embedding request",
            cause: error
          })
        }

        return new EmbeddingError({
          message: "Unexpected error generating embedding",
          input: text.substring(0, 100),
          model: config.embeddingModel
        })
      }
    })

  const embedBatch = (texts: string[]) =>
    Effect.all(texts.map(embed), {
      concurrency: config.maxConcurrentEmbeddings || 3
    })

  return {
    embed,
    embedBatch
  } satisfies EmbeddingService
})

// Service Layer
export const EmbeddingServiceLive = Layer.effect(
  EmbeddingService,
  makeEmbeddingService
)

// Test implementation for development
export const EmbeddingServiceTest = Layer.succeed(
  EmbeddingService,
  {
    embed: (_text: string) =>
      Effect.succeed(new Embedding({
        vector: Array(1536).fill(0).map(() => Math.random()),
        model: "test-model",
        dimensions: 1536
      })),
    embedBatch: (texts: string[]) =>
      Effect.succeed(
        texts.map(() => new Embedding({
          vector: Array(1536).fill(0).map(() => Math.random()),
          model: "test-model",
          dimensions: 1536
        }))
      )
  }
)