
import { GoogleGenAI } from '@google/genai'
import process from 'node:process'

import { checkGlobalRateLimit } from './_lib/rateLimit.js'

import {
  buildFinancialPrompt,
  FINANCIAL_SYSTEM_INSTRUCTION,
} from '../src/services/ai/buildFinancialPrompt.js'

import {
  buildChatPrompt,
  CHAT_SYSTEM_INSTRUCTION,
} from '../src/services/ai/buildChatPrompt.js'

import type { Simulation, ChatMessage } from '../src/types/Simulation.js'

const MAX_BODY_BYTES = 65536
const MAX_QUESTION_LENGTH = 1000
const MAX_HISTORY_MESSAGES = 4
const MAX_HISTORY_MESSAGE_LENGTH = 1500
const MAX_ANALYSIS_LENGTH = 3000
const MAX_AMOUNT_IN_CENTS = 99_999_999_999
const MAX_OUTPUT_TOKENS = 2048
const GEMINI_TIMEOUT_MS = 30000

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function validText(value: unknown, min: number, max: number): value is string {
  return typeof value === 'string' && value.length <= max && value.trim().length >= min
}

function validProfileText(value: unknown, max: number): value is string {
  return validText(value, 0, max) && (value.trim().length === 0 || value.trim().length >= 2)
}

function validMoney(value: unknown, allowZero: boolean): value is string {
  if (
    typeof value !== 'string' ||
    value.length > 20 ||
    !/^R\$[ \u00a0]?(?:0|[1-9]\d{0,2}(?:\.\d{3}){0,2}),\d{2}$/.test(value)
  ) {
    return false
  }

  const cents = Number(value.replace(/\D/g, ''))

  return Number.isSafeInteger(cents) &&
    cents <= MAX_AMOUNT_IN_CENTS &&
    (allowZero ? cents >= 0 : cents > 0)
}

function parsePayload(body: unknown) {
  if (!isRecord(body) || !isRecord(body.simulation)) return null

  const s = body.simulation
  const profession = s.profession === undefined ? '' : s.profession
  const hobbies = s.hobbies === undefined ? '' : s.hobbies

  if (
    !validProfileText(profession, 100) ||
    !validProfileText(hobbies, 300) ||
    !validText(s.financialGoal, 3, 500) ||
    !validMoney(s.monthlyIncome, false) ||
    !validMoney(s.monthlyExpenses, false) ||
    !validMoney(s.currentSavings, true) ||
    !validMoney(s.goalAmount, false)
  ) return null

  const simulation: Simulation = {
    id: '',
    createdAt: '',
    profession: profession.trim(),
    hobbies: hobbies.trim(),
    financialGoal: s.financialGoal.trim(),
    monthlyIncome: s.monthlyIncome,
    monthlyExpenses: s.monthlyExpenses,
    currentSavings: s.currentSavings,
    goalAmount: s.goalAmount,
  }

  if (body.operation === 'analysis') {
    return {
      instruction: FINANCIAL_SYSTEM_INSTRUCTION,
      contents: buildFinancialPrompt(simulation),
    }
  }

  if (
    body.operation !== 'chat' ||
    !validText(body.question, 1, MAX_QUESTION_LENGTH) ||
    !validText(body.analysis, 0, MAX_ANALYSIS_LENGTH) ||
    !Array.isArray(body.chatHistory) ||
    body.chatHistory.length > MAX_HISTORY_MESSAGES
  ) return null

  const chatHistory: ChatMessage[] = []

  for (const message of body.chatHistory) {
    if (
      !isRecord(message) ||
      (message.role !== 'user' && message.role !== 'assistant') ||
      !validText(
        message.content,
        1,
        message.role === 'user'
          ? MAX_QUESTION_LENGTH
          : MAX_HISTORY_MESSAGE_LENGTH,
      )
    ) return null

    chatHistory.push({
      id: '',
      createdAt: '',
      role: message.role,
      content: message.content,
    })
  }

  simulation.analysis = body.analysis

  return {
    instruction: CHAT_SYSTEM_INSTRUCTION,
    contents: buildChatPrompt(
      simulation,
      body.question.trim(),
      chatHistory,
    ),
  }
}

function jsonResponse(
  data: Record<string, unknown>,
  status = 200,
  headers: Record<string, string> = {},
) {
  return Response.json(data, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...headers,
    },
  })
}

export async function POST(request: Request) {
  if (request.method !== 'POST') {
    return jsonResponse(
      { error: 'Método não permitido.' },
      405,
      { Allow: 'POST' },
    )
  }

  // Permite desativar a inteligência artificial.
  if (process.env.GEMINI_ENABLED !== 'true') {
    return jsonResponse(
      { error: 'Serviço temporariamente indisponível.' },
      503,
    )
  }

  const apiKey = process.env.GEMINI_API_KEY

  if (!apiKey) {
    return jsonResponse(
      { error: 'Serviço indisponível.' },
      503,
    )
  }

  // Aceita somente requisições JSON.
  const contentType = request.headers
    .get('content-type')
    ?.split(';')[0]
    .trim()
    .toLowerCase()

  if (contentType !== 'application/json') {
    return jsonResponse(
      { error: 'Formato de requisição inválido.' },
      415,
    )
  }

  // Limita o tamanho total da requisição.
  const reader = request.body?.getReader()

  if (!reader) {
    return jsonResponse(
      { error: 'Solicitação inválida.' },
      400,
    )
  }

  const decoder = new TextDecoder()
  let rawBody = ''
  let totalBytes = 0

  try {
    while (true) {
      const { done, value } = await reader.read()

      if (done) break

      totalBytes += value.byteLength

      if (totalBytes > MAX_BODY_BYTES) {
        await reader.cancel()

        return jsonResponse(
          { error: 'Solicitação muito grande.' },
          413,
        )
      }

      rawBody += decoder.decode(value, {
        stream: true,
      })
    }

    rawBody += decoder.decode()
  } catch {
    return jsonResponse(
      { error: 'Não foi possível ler a solicitação.' },
      400,
    )
  } finally {
    reader.releaseLock()
  }

  // Trata JSON inválido.
  let body: unknown

  try {
    body = JSON.parse(rawBody)
  } catch {
    return jsonResponse(
      { error: 'JSON inválido.' },
      400,
    )
  }

  // Valida os dados antes de consumir a cota.
  const payload = parsePayload(body)

  if (!payload) {
    return jsonResponse(
      { error: 'Solicitação inválida.' },
      400,
    )
  }

  if (request.signal.aborted) {
    return jsonResponse(
      { error: 'Solicitação cancelada.' },
      408,
    )
  }

  // Verifica o limite global de consumo no Redis.
  try {
    const rateLimit = await checkGlobalRateLimit()

    if (rateLimit.allowed === false) {
      if (rateLimit.reason === 'unavailable') {
        return jsonResponse(
          { error: 'Serviço temporariamente indisponível.' },
          503,
        )
      }

      const retryAfter = rateLimit.retryAfter ?? 60

      return jsonResponse(
        {
          error: 'Limite de solicitações atingido.',
        },
        429,
        {
          'Retry-After': String(retryAfter),
        },
      )
    }
  } catch {
    return jsonResponse(
      { error: 'Serviço temporariamente indisponível.' },
      503,
    )
  }

  // Não inicia a chamada ao Gemini se a solicitação foi cancelada.
  if (request.signal.aborted) {
    return jsonResponse(
      { error: 'Solicitação cancelada.' },
      408,
    )
  }

  // Limita o tempo da chamada ao Gemini.
  const timeoutSignal = AbortSignal.timeout(GEMINI_TIMEOUT_MS)

  const signal = AbortSignal.any([
    timeoutSignal,
    request.signal,
  ])

  try {
    const ai = new GoogleGenAI({ apiKey })

    const response = await ai.models.generateContent({
      model: 'gemini-3.6-flash',
      contents: payload.contents,

      config: {
        systemInstruction: payload.instruction,
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        abortSignal: signal,

        httpOptions: {
          timeout: GEMINI_TIMEOUT_MS,
          retryOptions: {
            attempts: 1,
          },
        },
      },
    })

    const text = response.text

    if (typeof text !== 'string' || !text.trim()) {
      return jsonResponse(
        { error: 'Resposta inválida da inteligência artificial.' },
        502,
      )
    }

    return jsonResponse({ text })
  } catch (error) {
    if (
      timeoutSignal.aborted ||
      (error instanceof Error && error.name === 'TimeoutError')
    ) {
      return jsonResponse(
        { error: 'O serviço demorou muito para responder.' },
        504,
      )
    }

    if (request.signal.aborted) {
      return jsonResponse(
        { error: 'Solicitação cancelada.' },
        408,
      )
    }

    return jsonResponse(
      { error: 'Não foi possível processar a solicitação.' },
      500,
    )
  }
}

export function GET() {
  return jsonResponse(
    { error: 'Método não permitido.' },
    405,
    { Allow: 'POST' },
  )
}
