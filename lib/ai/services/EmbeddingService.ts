import { EmbeddingError } from "../errors"
import { Embedding, AIConfig } from "@/lib/types"

export interface EmbeddingService {
  embed(text: string): Promise<Embedding>
  embedBatch(texts: string[]): Promise<Embedding[]>
}

const DEFAULT_DIMENSIONS = 64

const buildVectorFromText = (text: string, dimensions = DEFAULT_DIMENSIONS): number[] => {
  const vector = new Array(dimensions).fill(0)

  for (let i = 0; i < text.length; i++) {
    const charCode = text.charCodeAt(i)
    const index = i % dimensions
    vector[index] += charCode / 255
  }

  const magnitude = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0)) || 1
  return vector.map((value) => value / magnitude)
}

export const createEmbeddingService = (config: AIConfig = new AIConfig()): EmbeddingService => {
  const embed = async (text: string): Promise<Embedding> => {
    if (!text.trim()) {
      throw new EmbeddingError("Cannot embed empty text", {
        input: text,
        model: config.embeddingModel,
      })
    }

    const vector = buildVectorFromText(text)

    return new Embedding({
      vector,
      text,
      model: config.embeddingModel,
      dimensions: vector.length,
      timestamp: new Date(),
    })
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
