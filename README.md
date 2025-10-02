# Effect RAG Demo 

Effect RAG is a fully wired Retrieval-Augmented Generation demo that uses OpenAI for both embeddings and responses. It showcases a resilient pipeline with confidence tracking, typed error handling, and a visual trace of each pipeline stage.

## Prerequisites

- Node.js 18+
- An OpenAI API key with access to the selected chat + embedding models

## Quick Start

```bash
git clone https://github.com/hew/effect-rag
cd effect-rag
npm install

# Configure your OpenAI credentials
cp .env.example .env
echo "OPENAI_API_KEY=sk-..." >> .env

npm run dev
# visit http://localhost:3000
```

## How It Works

1. **Embeddings** – `lib/ai/services/EmbeddingService.ts` calls OpenAI to embed user questions and source documents.
2. **Vector Store** – `lib/ai/services/VectorStoreService.ts` indexes embeddings with Vectra and provides hybrid (vector + keyword) search.
3. **LLM Response** – `lib/ai/services/LLMService.ts` sends the top documents to OpenAI, validates the answer, and flags low-confidence outputs.
4. **Pipeline Orchestration** – `lib/ai/pipeline/index.ts` coordinates the steps, computes confidence metrics, and emits a detailed trace.
5. **API Route** – `app/api/chat/route.ts` seeds example documents, invokes the pipeline, and returns the answer, metrics, and trace to the UI.
6. **UI** – `components/EffectRAGChat.tsx` displays the conversation, warnings, confidence scores, and the recorded pipeline steps.

## Configuration

Environment variables (see `.env.example`):

| Name            | Required | Description                                   |
|-----------------|----------|-----------------------------------------------|
| `OPENAI_API_KEY`| ✅       | Used for both embeddings and chat completions |
| `LLM_MODEL`     | ❌       | Override the default `gpt-4o-mini` model     |

Models can be swapped out easily in `lib/ai/services/LLMService.ts` and `lib/types/index.ts` (AIConfig defaults).

## Contributing & License

Issues and pull requests are welcome! Licensed under the MIT License.
