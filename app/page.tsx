import EffectRAGChat from "@/components/EffectRAGChat"

export default function Home() {
  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
      <div className="max-w-5xl mx-auto px-4 py-12">
        <header className="text-center mb-12">
          <h1 className="text-4xl font-bold text-gray-900 dark:text-white mb-4">
            Unbreakable AI with Effect.js
          </h1>
          <p className="text-lg text-gray-600 dark:text-gray-400">
            Railway-oriented programming for resilient AI applications
          </p>
        </header>

        <main>
          <EffectRAGChat />
        </main>

        <footer className="mt-16 pt-8 border-t border-gray-200 dark:border-gray-800">
          <div className="grid md:grid-cols-2 gap-8 text-sm">
            <div>
              <h3 className="font-semibold text-gray-900 dark:text-white mb-3">
                Core Capabilities
              </h3>
              <ul className="space-y-2 text-gray-600 dark:text-gray-400">
                <li className="flex items-start">
                  <span className="text-green-500 mr-2">✓</span>
                  Type-safe error handling with exhaustive pattern matching
                </li>
                <li className="flex items-start">
                  <span className="text-green-500 mr-2">✓</span>
                  Automatic retries with exponential backoff
                </li>
                <li className="flex items-start">
                  <span className="text-green-500 mr-2">✓</span>
                  Graceful fallbacks when services fail
                </li>
              </ul>
            </div>
            <div>
              <h3 className="font-semibold text-gray-900 dark:text-white mb-3">
                Observability
              </h3>
              <ul className="space-y-2 text-gray-600 dark:text-gray-400">
                <li className="flex items-start">
                  <span className="text-blue-500 mr-2">→</span>
                  Real-time confidence scoring through the pipeline
                </li>
                <li className="flex items-start">
                  <span className="text-blue-500 mr-2">→</span>
                  Built-in observability and tracing
                </li>
                <li className="flex items-start">
                  <span className="text-blue-500 mr-2">→</span>
                  Hallucination detection and prevention
                </li>
              </ul>
            </div>
          </div>
        </footer>
      </div>
    </div>
  )
}