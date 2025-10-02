import { VectorSearchError } from "../errors"
import { Document, Embedding, SearchResult } from "@/lib/types"

type DocumentInit = ConstructorParameters<typeof Document>[0]

export interface VectorStoreService {
  index(documents: Document[]): Promise<void>
  search(embedding: Embedding, topK?: number): Promise<SearchResult>
  keywordSearch(query: string, topK?: number): Promise<SearchResult>
  hybridSearch(embedding: Embedding, query: string, topK?: number): Promise<SearchResult>
  deleteAll(): Promise<void>
}

const indexedDocuments: Document[] = []

const buildDocumentInit = (doc: Document): DocumentInit => {
  const init: DocumentInit = {
    id: doc.id,
    content: doc.content,
  }

  if (doc.metadata) {
    init.metadata = doc.metadata
  }

  if (doc.embedding) {
    init.embedding = doc.embedding
  }

  if (doc.score !== undefined) {
    init.score = doc.score
  }

  return init
}

const cosineSimilarity = (a: number[], b: number[]): number => {
  const length = Math.min(a.length, b.length)
  let dot = 0
  let magnitudeA = 0
  let magnitudeB = 0

  for (let i = 0; i < length; i++) {
    dot += a[i] * b[i]
    magnitudeA += a[i] * a[i]
    magnitudeB += b[i] * b[i]
  }

  const denom = Math.sqrt(magnitudeA) * Math.sqrt(magnitudeB) || 1
  return Math.max(0, Math.min(1, dot / denom))
}

const clampConfidence = (value: number) => Math.max(0, Math.min(1, value))

export const createVectorStoreService = (): VectorStoreService => {
  const index = async (documents: Document[]) => {
    for (const doc of documents) {
      const existingIndex = indexedDocuments.findIndex((item) => item.id === doc.id)
      if (existingIndex >= 0) {
        indexedDocuments[existingIndex] = new Document(buildDocumentInit(doc))
      } else {
        indexedDocuments.push(new Document(buildDocumentInit(doc)))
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

    const documents = scored.map((item) => {
      const init = buildDocumentInit(item.document)
      init.score = item.score
      return new Document(init)
    })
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
        const matches = terms.reduce((score, term) => (
          content.includes(term) ? score + 1 : score
        ), 0)

        return {
          document: doc,
          score: matches / (terms.length || 1),
        }
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, topK)

    const documents = scored.map((item) => {
      const init = buildDocumentInit(item.document)
      init.score = item.score
      return new Document(init)
    })
    const confidence = documents.length ? 0.6 : 0

    return new SearchResult({
      documents,
      query,
      totalResults: documents.length,
      searchType: "keyword",
      confidence,
    })
  }

  const hybridSearch = async (embedding: Embedding, query: string, topK = 10): Promise<SearchResult> => {
    const [vectorResults, keywordResults] = await Promise.allSettled([
      search(embedding, topK * 2),
      keywordSearch(query, topK * 2),
    ])

    const documents = new Map<string, Document>()
    let vectorConfidence = 0
    let keywordConfidence = 0

    if (vectorResults.status === "fulfilled") {
      vectorConfidence = vectorResults.value.confidence
      for (const doc of vectorResults.value.documents) {
        documents.set(doc.id, new Document(buildDocumentInit(doc)))
      }
    }

    if (keywordResults.status === "fulfilled") {
      keywordConfidence = keywordResults.value.confidence
      for (const doc of keywordResults.value.documents) {
        const existing = documents.get(doc.id)
        if (existing) {
          const combinedScore = ((existing.score ?? 0) + (doc.score ?? 0)) / 2
          const init = buildDocumentInit(doc)
          init.score = combinedScore
          documents.set(doc.id, new Document(init))
        } else {
          documents.set(doc.id, new Document(buildDocumentInit(doc)))
        }
      }
    }

    const merged = Array.from(documents.values())
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
      .slice(0, topK)

    const confidence = clampConfidence(vectorConfidence * 0.7 + keywordConfidence * 0.3)

    return new SearchResult({
      documents: merged,
      query,
      totalResults: merged.length,
      searchType: "hybrid",
      confidence,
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