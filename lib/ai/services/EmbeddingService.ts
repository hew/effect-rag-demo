import { Configuration, OpenAIApi } from "openai-edge"
import { EmbeddingError, NetworkError, RateLimitError } from "../errors"
import { Embedding, AIConfig } from "@/lib/types"

export interface EmbeddingService {
  embed(text: string): Promise<Embedding>
  embedBatch(texts: string[]): Promise<Embedding[]>
}

const parseRetryAfter = (headers: Headers) => {
  const retry = headers.get("retry-after")
  if (!retry) return 60000
  const parsed = Number(retry)
  return Number.isFinite(parsed) ? parsed * 1000 : 60000
}

export const createEmbeddingService = (config: AIConfig): EmbeddingService => {
  if (!config.openAiApiKey) {
    throw new Error("OPENAI_API_KEY is required to create the embedding service.")
  }

  const client = new OpenAIApi(new Configuration({ apiKey: config.openAiApiKey }))

  const embed = async (text: string): Promise<Embedding> => {
    if (!text.trim()) {
      throw new EmbeddingError("Cannot embed empty text", {
        input: text,
        model: config.embeddingModel,
      })
    }

    try {
      const response = await client.createEmbedding({
        model: config.embeddingModel,
        input: text,
      })

      if (!response.ok) {
        if (response.status === 429) {
          throw new RateLimitError("Embedding request rate limited", {
            retryAfter: parseRetryAfter(response.headers),
            provider: "openai",
          })
        }

        const details = await response.json().catch(() => ({}))
        throw new EmbeddingError("Failed to generate embedding", {
          input: text,
          model: config.embeddingModel,
          cause: details,
        })
      }

      const data = await response.json()

      const embeddingVector: number[] | undefined = data?.data?.[0]?.embedding
      if (!embeddingVector) {
        throw new EmbeddingError("OpenAI response did not include embedding data", {
          input: text,
          model: config.embeddingModel,
          cause: data,
        })
      }

      return new Embedding({
        vector: embeddingVector,
        text,
        model: config.embeddingModel,
        dimensions: embeddingVector.length,
        timestamp: new Date(),
      })
    } catch (error) {
      if (error instanceof RateLimitError || error instanceof EmbeddingError) {
        throw error
      }

      if (error instanceof Error && error.name === "TypeError") {
        throw new NetworkError("Network error while requesting embeddings", { cause: error })
      }

      throw new EmbeddingError("Unexpected error generating embedding", {
        input: text,
        model: config.embeddingModel,
        cause: error,
      })
    }
  }

  const embedBatch = async (texts: string[]): Promise<Embedding[]> => {
    const embeddings: Embedding[] = []
    for (const text of texts) {
      embeddings.push(await embed(text))
    }
    return embeddings
  }

  return {
    embed,
    embedBatch,
  }
}
