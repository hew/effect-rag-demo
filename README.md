# Effect RAG (Local Demo)

This repository contains a fully local Retrieval-Augmented Generation demo. All “ML” work happens on your machine: embeddings are deterministic vectors derived from text, search happens in an in-memory vector store, and the response generator produces summaries without calling any external LLM APIs. The goal is to show the shape of a RAG pipeline without requiring real credentials.

## Features

- 🔄 In-memory retrieval pipeline with toy embeddings and keyword fallback
- 📊 Confidence metrics, pipeline step tracing, and warning surfacing
- 🚨 Error simulation toggles (hallucination, network, rate limit) to explore resilience patterns
- 🧪 Pure TypeScript services you can swap for real providers when needed
- 💻 Runs entirely offline—no API keys, no network calls

## Quick Start

```bash
git clone https://github.com/hew/effect-rag
cd effect-rag
npm install
npm run dev
# visit http://localhost:3000
```

## Contributing & License

Contributions are welcome—open an issue or PR with improvements. Licensed under the MIT License.
