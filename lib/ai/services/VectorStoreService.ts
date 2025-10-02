import { VectorSearchError } from "../errors"
import { Document, Embedding, SearchResult } from "@/lib/types"

export interface VectorStoreService {
  index(documents: Document[]): Promise<void>
  search(embedding: Embedding, topK?: number): Promise<SearchResult>
  keywordSearch(query: string, topK?: number): Promise<SearchResult>
  hybridSearch(embedding: Embedding, query: string, topK?: number): Promise<SearchResult>
  deleteAll(): Promise<void>
}

type DocumentInit = ConstructorParameters<typeof Document>[0]

const indexedDocuments: Document[] = []

const toDocumentInit = (doc: Document, overrides: Partial<DocumentInit> = {}): DocumentInit => {
  const init: DocumentInit = {
    id: doc.id,
    content: doc.content,
  }

  if (doc.metadata) init.metadata = doc.metadata
  if (doc.embedding) init.embedding = doc.embedding
  if (doc.score !== undefined) init.score = doc.score

  return { ...init, ...overrides }
}

const cosineSimilarity = (a: number[], b: number[]): number => {
  const dimension = Math.min(a.length, b.length)
  let dot = 0
  let magA = 0
  let magB = 0

  for (let i = 0; i < dimension; i++) {
    dot += a[i] * b[i]
    magA += a[i] * a[i]
    magB += b[i] * b[i]
  }

  const denominator = Math.sqrt(magA) * Math.sqrt(magB)
  if (!Number.isFinite(denominator) || denominator === 0) return 0
  return Math.max(0, Math.min(1, dot / denominator))
}

const clampConfidence = (value: number) => Math.max(0, Math.min(1, value))

export const createVectorStoreService = (): VectorStoreService => {
  const index = async (documents: Document[]) => {
    for (const doc of documents) {
      const existingIdx = indexedDocuments.findIndex((item) => item.id === doc.id)
      const clone = new Document(toDocumentInit(doc))

      if (existingIdx >= 0) {
        indexedDocuments[existingIdx] = clone
      } else {
        indexedDocuments.push(clone)
      }
    }
  }

  const search = async (embedding: Embedding, topK = 10): Promise<SearchResult> => {
    if (!indexedDocuments.length) {
      throw new VectorSearchError("Vector store is empty", { query: embedding.text })
    }

    const scored = indexedDocuments
      .filter((doc) => doc.embedding)
      .map((doc) => ({
        document: doc,
        score: cosineSimilarity(embedding.vector, doc.embedding!.vector),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, topK)

    const documents = scored.map(({ document, score }) => new Document(toDocumentInit(document, { score })))
    const averageScore = scored.reduce((sum, item) => sum + item.score, 0) / (scored.length || 1)

    return new SearchResult({
      documents,
      query: embedding.text,
      totalResults: documents.length,
      searchType: "vector",
      confidence: clampConfidence(averageScore),
    })
  }

  const keywordSearch = async (query: string, topK = 10): Promise<SearchResult> => {
    if (!indexedDocuments.length) {
      throw new VectorSearchError("Vector store is empty", { query })
    }

    const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
    const scored = indexedDocuments
      .map((doc) => {
        const content = doc.content.toLowerCase()
        let score = 0
        for (const term of terms) {
          if (content.includes(term)) score += 1
        }
        return { doc, score: terms.length ? score / terms.length : 0 }
      })
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, topK)

    const documents = scored.map(({ doc, score }) => new Document(toDocumentInit(doc, { score })))

    return new SearchResult({
      documents,
      query,
      totalResults: documents.length,
      searchType: "keyword",
      confidence: documents.length ? 0.5 : 0,
    })
  }

  const hybridSearch = async (embedding: Embedding, query: string, topK = 10): Promise<SearchResult> => {
    const [vectorResult, keywordResult] = await Promise.allSettled([
      search(embedding, topK * 2),
      keywordSearch(query, topK * 2),
    ])

    const merged = new Map<string, Document>()
    let vectorConfidence = 0
    let keywordConfidence = 0

    if (vectorResult.status === "fulfilled") {
      vectorConfidence = vectorResult.value.confidence
      for (const doc of vectorResult.value.documents) {
        merged.set(doc.id, doc)
      }
    }

    if (keywordResult.status === "fulfilled") {
      keywordConfidence = keywordResult.value.confidence
      for (const doc of keywordResult.value.documents) {
        const existing = merged.get(doc.id)
        if (existing) {
          const nextScore = ((existing.score ?? 0) + (doc.score ?? 0)) / 2
          merged.set(doc.id, new Document(toDocumentInit(existing, { score: nextScore })))
        } else {
          merged.set(doc.id, doc)
        }
      }
    }

    const documents = Array.from(merged.values())
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
      .slice(0, topK)

    return new SearchResult({
      documents,
      query,
      totalResults: documents.length,
      searchType: "hybrid",
      confidence: clampConfidence(vectorConfidence * 0.7 + keywordConfidence * 0.3),
    })
  }

  const deleteAll = async () => {
    indexedDocuments.splice(0, indexedDocuments.length)
  }

  return {
    index,
    search,
    keywordSearch,
    hybridSearch,
    deleteAll,
  }
}