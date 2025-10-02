import { Effect, Context, Layer, Ref } from "effect"
import { Document, Embedding, SearchResult } from "@/lib/types"
import { VectorSearchError } from "../errors/effect"

// Service interface
export interface VectorStoreService {
  readonly index: (documents: Document[]) => Effect.Effect<void>
  readonly search: (embedding: Embedding, limit?: number) => Effect.Effect<SearchResult, VectorSearchError>
  readonly hybridSearch: (embedding: Embedding, text: string, limit?: number) => Effect.Effect<SearchResult, VectorSearchError>
  readonly keywordSearch: (text: string, limit?: number) => Effect.Effect<SearchResult>
  readonly clear: () => Effect.Effect<void>
}

// Service tag for dependency injection
export const VectorStoreService = Context.GenericTag<VectorStoreService>("VectorStoreService")

// Cosine similarity calculation
const cosineSimilarity = (a: number[], b: number[]): number => {
  if (a.length !== b.length) return 0

  let dotProduct = 0
  let normA = 0
  let normB = 0

  for (let i = 0; i < a.length; i++) {
    dotProduct += a[i] * b[i]
    normA += a[i] * a[i]
    normB += b[i] * b[i]
  }

  if (normA === 0 || normB === 0) return 0
  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB))
}

// Keywords extraction
const extractKeywords = (text: string): string[] => {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .split(/\s+/)
    .filter(word => word.length > 3 && !["the", "and", "or", "but", "in", "on", "at", "to", "for", "of", "with", "from", "that", "this", "these", "those", "what", "when", "where", "which", "who", "whom", "whose", "why", "how"].includes(word))
}

// Implementation
const makeVectorStoreService = Effect.gen(function* (_) {
  // Internal state using Ref for thread-safe updates
  const documentsRef = yield* _(Ref.make<Document[]>([]))

  const index = (documents: Document[]) =>
    Ref.set(documentsRef, documents)

  const search = (embedding: Embedding, limit = 5) =>
    Effect.gen(function* (_) {
      const documents = yield* _(Ref.get(documentsRef))

      if (!documents.length) {
        return yield* _(Effect.fail(new VectorSearchError({
          message: "No documents indexed",
          threshold: 0
        })))
      }

      if (!embedding.vector || embedding.vector.length === 0) {
        return yield* _(Effect.fail(new VectorSearchError({
          message: "Invalid embedding vector",
          threshold: 0
        })))
      }

      const scored = documents
        .map(doc => {
          if (!doc.embedding?.vector) {
            return { document: doc, score: 0 }
          }

          const score = cosineSimilarity(embedding.vector, doc.embedding.vector)
          return { document: doc, score }
        })
        .filter(item => item.score > 0.3)
        .sort((a, b) => b.score - a.score)
        .slice(0, limit)

      if (scored.length === 0) {
        return yield* _(Effect.fail(new VectorSearchError({
          message: "No documents matched the similarity threshold",
          threshold: 0.3
        })))
      }

      const avgScore = scored.reduce((sum, item) => sum + item.score, 0) / scored.length

      return new SearchResult({
        documents: scored.map(item => new Document({
          ...item.document,
          score: item.score
        })),
        confidence: avgScore
      })
    })

  const keywordSearch = (text: string, limit = 5) =>
    Effect.gen(function* (_) {
      const documents = yield* _(Ref.get(documentsRef))
      const keywords = extractKeywords(text)

      if (!keywords.length) {
        return new SearchResult({
          documents: [],
          confidence: 0
        })
      }

      const scored = documents
        .map(doc => {
          const docKeywords = extractKeywords(doc.content)
          const matches = keywords.filter(kw => docKeywords.includes(kw))
          const score = matches.length / Math.max(keywords.length, 1)
          return { document: doc, score }
        })
        .filter(item => item.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, limit)

      const avgScore = scored.length > 0
        ? scored.reduce((sum, item) => sum + item.score, 0) / scored.length
        : 0

      return new SearchResult({
        documents: scored.map(item => new Document({
          ...item.document,
          score: item.score
        })),
        confidence: avgScore * 0.8 // Keyword search is less confident than vector search
      })
    })

  const hybridSearch = (embedding: Embedding, text: string, limit = 5) =>
    Effect.gen(function* (_) {
      // Try vector search first
      const vectorResult = yield* _(
        search(embedding, limit * 2),
        Effect.catchAll(() =>
          // Fall back to keyword search if vector search fails
          keywordSearch(text, limit)
        )
      )

      // Also do keyword search to boost relevance
      const keywordResult = yield* _(keywordSearch(text, limit * 2))

      // Combine and deduplicate results
      const combinedDocs = new Map<string, Document>()

      // Add vector results with higher weight
      vectorResult.documents.forEach(doc => {
        combinedDocs.set(doc.id, new Document({
          ...doc,
          score: (doc.score || 0) * 0.7
        }))
      })

      // Merge keyword results
      keywordResult.documents.forEach(doc => {
        const existing = combinedDocs.get(doc.id)
        if (existing) {
          combinedDocs.set(doc.id, new Document({
            ...existing,
            score: (existing.score || 0) + (doc.score || 0) * 0.3
          }))
        } else {
          combinedDocs.set(doc.id, new Document({
            ...doc,
            score: (doc.score || 0) * 0.3
          }))
        }
      })

      // Sort and limit final results
      const finalDocs = Array.from(combinedDocs.values())
        .sort((a, b) => (b.score || 0) - (a.score || 0))
        .slice(0, limit)

      const avgConfidence = (vectorResult.confidence * 0.7 + keywordResult.confidence * 0.3)

      return new SearchResult({
        documents: finalDocs,
        confidence: avgConfidence
      })
    })

  const clear = () => Ref.set(documentsRef, [])

  return {
    index,
    search,
    hybridSearch,
    keywordSearch,
    clear
  } satisfies VectorStoreService
})

// Service Layer
export const VectorStoreServiceLive = Layer.effect(
  VectorStoreService,
  makeVectorStoreService
)

// Test implementation
export const VectorStoreServiceTest = Layer.succeed(
  VectorStoreService,
  {
    index: (_documents: Document[]) => Effect.void,
    search: (_embedding: Embedding, _limit?: number) =>
      Effect.succeed(new SearchResult({
        documents: [],
        confidence: 0.8
      })),
    hybridSearch: (_embedding: Embedding, _text: string, _limit?: number) =>
      Effect.succeed(new SearchResult({
        documents: [],
        confidence: 0.9
      })),
    keywordSearch: (_text: string, _limit?: number) =>
      Effect.succeed(new SearchResult({
        documents: [],
        confidence: 0.7
      })),
    clear: () => Effect.void
  }
)