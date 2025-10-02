"use client"

import { useReducer } from "react"
import { AlertCircle, AlertTriangle, CheckCircle, Loader2 } from "lucide-react"
import { cn } from "@/lib/utils"

interface ConfidenceMetrics {
  embeddingConfidence: number
  searchConfidence: number
  contextRelevance: number
  answerConfidence: number
  overallConfidence: number
}

interface PipelineStep {
  name: string
  status: "pending" | "running" | "success" | "failure"
  duration?: number
  error?: string
}

interface ChatMessage {
  role: "user" | "assistant" | "system"
  content: string
  confidence?: number
  metrics?: ConfidenceMetrics
  warnings?: string[]
  error?: string
  steps?: PipelineStep[]
}

type SimulateError = "none" | "hallucination" | "rateLimit" | "network"

interface ChatState {
  messages: ChatMessage[]
  input: string
  isLoading: boolean
  showMetrics: boolean
  simulateError: SimulateError
}

type ChatAction =
  | { type: "setInput"; input: string }
  | { type: "setIsLoading"; isLoading: boolean }
  | { type: "setShowMetrics"; showMetrics: boolean }
  | { type: "setSimulateError"; simulateError: SimulateError }
  | { type: "addMessage"; message: ChatMessage }
  | { type: "replaceLastMessage"; message: ChatMessage }
  | { type: "updateLastSystemSteps"; steps: PipelineStep[] }

const initialState: ChatState = {
  messages: [],
  input: "",
  isLoading: false,
  showMetrics: false,
  simulateError: "none",
}

function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case "setInput":
      return { ...state, input: action.input }
    case "setIsLoading":
      return { ...state, isLoading: action.isLoading }
    case "setShowMetrics":
      return { ...state, showMetrics: action.showMetrics }
    case "setSimulateError":
      return { ...state, simulateError: action.simulateError }
    case "addMessage":
      return { ...state, messages: [...state.messages, action.message] }
    case "replaceLastMessage":
      if (state.messages.length === 0) return state
      return {
        ...state,
        messages: [...state.messages.slice(0, -1), action.message],
      }
    case "updateLastSystemSteps": {
      if (state.messages.length === 0) return state
      const updatedMessages = [...state.messages]
      const lastMessage = updatedMessages[updatedMessages.length - 1]
      if (lastMessage.role !== "system") return state
      updatedMessages[updatedMessages.length - 1] = {
        ...lastMessage,
        steps: action.steps,
      }
      return { ...state, messages: updatedMessages }
    }
    default:
      return state
  }
}

export default function EffectRAGChat() {
  const [state, dispatch] = useReducer(chatReducer, initialState)
  const { messages, input, isLoading, showMetrics, simulateError } = state

  const simulateOptions: Array<{ value: SimulateError; label: string }> = [
    { value: "none", label: "None" },
    { value: "hallucination", label: "Low Confidence" },
    { value: "rateLimit", label: "Rate Limit" },
    { value: "network", label: "Network" }
  ]

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!input.trim() || isLoading) return

    const userMessage: ChatMessage = {
      role: "user",
      content: input,
    }

    dispatch({ type: "addMessage", message: userMessage })
    dispatch({ type: "setInput", input: "" })
    dispatch({ type: "setIsLoading", isLoading: true })

    // Simulate pipeline steps
    const steps: PipelineStep[] = [
      { name: "Generating embedding", status: "pending" },
      { name: "Searching vector store", status: "pending" },
      { name: "Building context", status: "pending" },
      { name: "Generating answer", status: "pending" },
      { name: "Validating response", status: "pending" },
    ]

    const systemMessage: ChatMessage = {
      role: "system",
      content: "Processing through Effect.js pipeline",
      steps,
    }

    dispatch({ type: "addMessage", message: systemMessage })

    try {
      // Simulate step-by-step processing
      for (let i = 0; i < steps.length; i++) {
        await new Promise((resolve) => setTimeout(resolve, 500))

        steps[i].status = "running"
        dispatch({ type: "updateLastSystemSteps", steps: [...steps] })

        await new Promise((resolve) => setTimeout(resolve, 800))

        // Simulate errors based on selection
        if (simulateError === "rateLimit" && i === 0) {
          steps[i].status = "failure"
          steps[i].error = "Rate limit exceeded - retrying"
          await new Promise((resolve) => setTimeout(resolve, 1000))
          steps[i].status = "success"
          steps[i].duration = 1800
        } else if (simulateError === "network" && i === 1) {
          steps[i].status = "failure"
          steps[i].error = "Vector search failed"

          steps.splice(i + 1, 0, {
            name: "Fallback: Keyword search",
            status: "running",
          })

          dispatch({ type: "updateLastSystemSteps", steps: [...steps] })

          await new Promise((resolve) => setTimeout(resolve, 500))
          steps[i + 1].status = "success"
          steps[i + 1].duration = 300
        } else {
          steps[i].status = "success"
          steps[i].duration = Math.floor(Math.random() * 500) + 200
        }

        dispatch({ type: "updateLastSystemSteps", steps: [...steps] })
      }

      // Generate response
      const mockMetrics: ConfidenceMetrics = {
        embeddingConfidence: simulateError === "hallucination" ? 0.95 : 0.98,
        searchConfidence: simulateError === "network" ? 0.45 : 0.82,
        contextRelevance: simulateError === "hallucination" ? 0.55 : 0.75,
        answerConfidence: simulateError === "hallucination" ? 0.35 : 0.88,
        overallConfidence: simulateError === "hallucination" ? 0.42 : 0.81,
      }

      const warnings: string[] = []
      if (simulateError === "hallucination") {
        warnings.push("Low confidence - insufficient context")
      }
      if (simulateError === "network") {
        warnings.push("Using fallback search strategy")
      }

      const assistantMessage: ChatMessage = {
        role: "assistant",
        content: simulateError === "hallucination"
          ? "I don't have sufficient reliable information to answer this question accurately."
          : "Based on the context in my knowledge base: Effect.js provides powerful functional programming primitives for TypeScript, including railway-oriented programming patterns that make error handling explicit and composable. This enables building resilient AI applications with predictable failure modes.",
        confidence: mockMetrics.overallConfidence,
        metrics: mockMetrics,
        ...(warnings.length > 0 ? { warnings } : {}),
      }

      dispatch({ type: "replaceLastMessage", message: assistantMessage })
    } catch (error) {
      const errorMessage: ChatMessage = {
        role: "assistant",
        content: "An unexpected error occurred.",
        error: error instanceof Error ? error.message : "Unknown error",
      }
      dispatch({ type: "replaceLastMessage", message: errorMessage })
    } finally {
      dispatch({ type: "setIsLoading", isLoading: false })
    }
  }

  const getConfidenceColor = (confidence: number) => {
    if (confidence >= 0.8) return "text-green-700 dark:text-green-500"
    if (confidence >= 0.6) return "text-yellow-700 dark:text-yellow-500"
    return "text-red-700 dark:text-red-500"
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      {/* Error Simulation Controls - Clean, functional design */}
      <div className="border border-gray-200 dark:border-gray-800 rounded-lg p-4">
        <div className="flex items-center gap-4">
          <span className="text-sm font-medium">Simulate error:</span>
          <div className="flex gap-2">
            {simulateOptions.map((option) => (
              <button
                key={option.value}
                onClick={() => dispatch({ type: "setSimulateError", simulateError: option.value })}
                className={cn(
                  "px-3 py-1 text-sm rounded-md transition-colors",
                  simulateError === option.value
                    ? "bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900"
                    : "bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700"
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Chat Interface - Minimal, clear hierarchy */}
      <div className="border border-gray-200 dark:border-gray-800 rounded-lg">
        {/* Messages */}
        <div className="min-h-[400px] max-h-[600px] overflow-y-auto p-6 space-y-4">
          {messages.length === 0 && (
            <div className="text-center text-gray-500 dark:text-gray-400 py-12">
              <p className="text-sm">Ask a question to see the Effect.js pipeline in action</p>
            </div>
          )}

          {messages.map((message, idx) => (
            <div key={idx} className="space-y-3">
              {message.role === "user" && (
                <div className="flex justify-end">
                  <div className="bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900 px-4 py-2 rounded-lg max-w-[80%]">
                    <p className="text-sm">{message.content}</p>
                  </div>
                </div>
              )}

              {message.role === "system" && message.steps && (
                <div className="bg-gray-50 dark:bg-gray-900 rounded-lg p-4">
                  <p className="text-xs font-medium text-gray-600 dark:text-gray-400 mb-3">
                    {message.content}
                  </p>
                  <div className="space-y-2">
                    {message.steps.map((step, stepIdx) => (
                      <div key={stepIdx} className="flex items-center gap-2 text-xs">
                        {step.status === "pending" && (
                          <div className="w-2 h-2 rounded-full bg-gray-300 dark:bg-gray-600" />
                        )}
                        {step.status === "running" && (
                          <Loader2 className="w-3 h-3 animate-spin text-blue-600 dark:text-blue-400" />
                        )}
                        {step.status === "success" && (
                          <CheckCircle className="w-3 h-3 text-green-600 dark:text-green-400" />
                        )}
                        {step.status === "failure" && (
                          <AlertCircle className="w-3 h-3 text-red-600 dark:text-red-400" />
                        )}

                        <span className={cn(
                          "flex-1",
                          step.status === "running" && "font-medium text-gray-900 dark:text-gray-100",
                          step.status === "pending" && "text-gray-400 dark:text-gray-500",
                          step.status === "success" && "text-gray-700 dark:text-gray-300",
                          step.status === "failure" && "text-red-700 dark:text-red-400"
                        )}>
                          {step.name}
                        </span>

                        {step.duration && (
                          <span className="text-gray-400 dark:text-gray-500">
                            {step.duration}ms
                          </span>
                        )}

                        {step.error && (
                          <span className="text-xs text-red-600 dark:text-red-400">
                            {step.error}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {message.role === "assistant" && (
                <div className="space-y-2">
                  <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-lg p-4">
                    <p className="text-sm leading-relaxed">{message.content}</p>

                    {message.warnings && (
                      <div className="mt-3 pt-3 border-t border-gray-100 dark:border-gray-800">
                        {message.warnings.map((warning, wIdx) => (
                          <div key={wIdx} className="flex items-start gap-2 text-xs text-yellow-700 dark:text-yellow-500">
                            <AlertTriangle className="w-3 h-3 mt-0.5 flex-shrink-0" />
                            <span>{warning}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {showMetrics && message.metrics && (
                    <div className="bg-gray-50 dark:bg-gray-900 rounded-lg p-3 text-xs">
                      <div className="flex items-center justify-between mb-2 pb-2 border-b border-gray-200 dark:border-gray-800">
                        <span className="font-medium">Confidence</span>
                        <span className={cn("font-medium", getConfidenceColor(message.metrics.overallConfidence))}>
                          {(message.metrics.overallConfidence * 100).toFixed(0)}%
                        </span>
                      </div>

                      <div className="space-y-1.5 text-gray-600 dark:text-gray-400">
                        {[
                          { label: "Embedding", value: message.metrics.embeddingConfidence },
                          { label: "Search", value: message.metrics.searchConfidence },
                          { label: "Context", value: message.metrics.contextRelevance },
                          { label: "Answer", value: message.metrics.answerConfidence }
                        ].map((metric) => (
                          <div key={metric.label} className="flex justify-between">
                            <span>{metric.label}</span>
                            <span className={getConfidenceColor(metric.value)}>
                              {(metric.value * 100).toFixed(0)}%
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}

          {isLoading && messages.length === 1 && (
            <div className="flex justify-center py-4">
              <Loader2 className="w-5 h-5 animate-spin text-gray-400" />
            </div>
          )}
        </div>

        {/* Input Form - Clean, accessible */}
        <div className="border-t border-gray-200 dark:border-gray-800 p-4">
          <form onSubmit={handleSubmit} className="flex gap-2">
            <input
              type="text"
              value={input}
              onChange={(e) => dispatch({ type: "setInput", input: e.target.value })}
              placeholder="Ask about Effect.js..."
              className="flex-1 px-3 py-2 text-sm bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              disabled={isLoading}
            />
            <button
              type="submit"
              disabled={isLoading || !input.trim()}
              className="px-4 py-2 text-sm font-medium bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900 rounded-md hover:bg-gray-800 dark:hover:bg-gray-200 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Send"}
            </button>
          </form>

          {/* Metrics Toggle - Subtle, functional */}
          <div className="mt-3 flex items-center gap-2">
            <input
              type="checkbox"
              id="showMetrics"
              checked={showMetrics}
              onChange={(e) => dispatch({ type: "setShowMetrics", showMetrics: e.target.checked })}
              className="w-3.5 h-3.5 rounded border-gray-300 dark:border-gray-600 text-blue-600 focus:ring-blue-500"
            />
            <label htmlFor="showMetrics" className="text-xs text-gray-600 dark:text-gray-400">
              Show confidence metrics
            </label>
          </div>
        </div>
      </div>
    </div>
  )
}
