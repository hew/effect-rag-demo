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

const isPipelineStatus = (value: unknown): PipelineStep["status"] | undefined => {
  if (value === "pending" || value === "running" || value === "success" || value === "failure") {
    return value
  }
  return undefined
}

const normalizeTraceSteps = (raw: unknown): PipelineStep[] => {
  if (!Array.isArray(raw)) return []
  const steps: PipelineStep[] = []

  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue
    const record = entry as Record<string, unknown>
    const name = typeof record.name === "string" ? record.name : undefined
    const status = isPipelineStatus(record.status)
    if (!name || !status) continue

    const step: PipelineStep = { name, status }

    if (typeof record.startTime === "string" && typeof record.endTime === "string") {
      const start = Date.parse(record.startTime)
      const end = Date.parse(record.endTime)
      if (Number.isFinite(start) && Number.isFinite(end) && end >= start) {
        step.duration = end - start
      }
    }

    if (typeof record.error === "string" && record.error.length > 0) {
      step.error = record.error
    }

    steps.push(step)
  }

  return steps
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

interface ChatState {
  messages: ChatMessage[]
  input: string
  isLoading: boolean
  showMetrics: boolean
}

type ChatAction =
  | { type: "setInput"; input: string }
  | { type: "setIsLoading"; isLoading: boolean }
  | { type: "setShowMetrics"; showMetrics: boolean }
  | { type: "addMessage"; message: ChatMessage }
  | { type: "replaceLastMessage"; message: ChatMessage }
  | { type: "updateLastSystemSteps"; steps: PipelineStep[] }

const initialState: ChatState = {
  messages: [],
  input: "",
  isLoading: false,
  showMetrics: false,
}

function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case "setInput":
      return { ...state, input: action.input }
    case "setIsLoading":
      return { ...state, isLoading: action.isLoading }
    case "setShowMetrics":
      return { ...state, showMetrics: action.showMetrics }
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
  const { messages, input, isLoading, showMetrics } = state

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

    const steps: PipelineStep[] = [
      { name: "Generate embedding", status: "running" },
      { name: "Search knowledge base", status: "pending" },
      { name: "Build context", status: "pending" },
      { name: "Generate answer", status: "pending" },
      { name: "Safeguard fallback", status: "pending" },
    ]

    const systemMessage: ChatMessage = {
      role: "system",
      content: "Processing through the Effect RAG pipeline",
      steps,
    }

    dispatch({ type: "addMessage", message: systemMessage })

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ message: input }),
      })

      const payload = await response.json().catch(() => ({}))

      if (!response.ok) {
        const traceSteps = normalizeTraceSteps(payload?.trace?.steps)

        if (traceSteps.length > 0) {
          dispatch({ type: "updateLastSystemSteps", steps: traceSteps })
        }

        const errorMessage = typeof payload?.message === "string"
          ? payload.message
          : "The pipeline was unable to complete your request."

        const errorChatMessage: ChatMessage = {
          role: "assistant",
          content: errorMessage,
          error: payload?.error,
        }

        dispatch({ type: "addMessage", message: errorChatMessage })
        return
      }

      const traceSteps = normalizeTraceSteps(payload?.trace?.steps)

      if (traceSteps.length > 0) {
        dispatch({ type: "updateLastSystemSteps", steps: traceSteps })
      }

      const assistantMessage: ChatMessage = {
        role: "assistant",
        content: payload.answer,
        confidence: payload.confidence,
        metrics: payload.metrics,
        warnings: payload.warnings ?? undefined,
      }

      dispatch({ type: "addMessage", message: assistantMessage })
    } catch (error) {
      const errorMessage: ChatMessage = {
        role: "assistant",
        content: "An unexpected error occurred while running the pipeline.",
        error: error instanceof Error ? error.message : "Unknown error",
      }
      dispatch({ type: "addMessage", message: errorMessage })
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
                    <p className="text-sm leading-relaxed text-gray-900 dark:text-gray-100">{message.content}</p>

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
              className="flex-1 px-3 py-2 text-sm text-gray-900 dark:text-gray-100 placeholder-gray-500 dark:placeholder-gray-400 bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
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
