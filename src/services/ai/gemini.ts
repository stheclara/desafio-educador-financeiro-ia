import type {
  ChatMessage,
  Simulation,
  SimulationData,
} from '../../types/Simulation'

const REQUEST_TIMEOUT_MS = 60000
const MAX_QUESTION_LENGTH = 1000
const MAX_HISTORY_MESSAGES = 4
const MAX_HISTORY_MESSAGE_LENGTH = 1500
const MAX_ANALYSIS_LENGTH = 3000

type AnalysisRequest = {
  operation: 'analysis'
  simulation: SimulationData
}

type ChatRequest = {
  operation: 'chat'
  simulation: SimulationData
  question: string
  analysis: string
  chatHistory: {
    role: 'user' | 'assistant'
    content: string
  }[]
}

export class GeminiError extends Error {
  public readonly status: number

  constructor(
    message: string,
    status: number,
  ) {
    super(message)
    this.name = 'GeminiError'
    this.status = status
  }
}

function getSimulationData(
  simulation: Simulation,
): SimulationData {
  return {
    profession: simulation.profession,
    hobbies: simulation.hobbies,
    monthlyIncome: simulation.monthlyIncome,
    monthlyExpenses: simulation.monthlyExpenses,
    currentSavings: simulation.currentSavings,
    financialGoal: simulation.financialGoal,
    goalAmount: simulation.goalAmount,
  }
}

async function requestGemini(
  payload: AnalysisRequest | ChatRequest,
): Promise<string> {
  const controller = new AbortController()

  const timeout = setTimeout(() => {
    controller.abort()
  }, REQUEST_TIMEOUT_MS)

  try {
    const response = await fetch('/api/gemini', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    })

    if (!response.ok) {
      switch (response.status) {
        case 503:
          throw new GeminiError(
            'A inteligência artificial está temporariamente indisponível.',
            503,
          )

        case 429:
          throw new GeminiError(
            'Limite de solicitações atingido. Aguarde um momento antes de tentar novamente.',
            429,
          )

        case 400:
        case 413:
        case 415:
          throw new GeminiError(
            'Não foi possível processar os dados enviados.',
            response.status,
          )

        case 408:
        case 504:
          throw new GeminiError(
            'O serviço demorou muito para responder. Tente novamente mais tarde.',
            response.status,
          )

        default:
          throw new GeminiError(
            'Não foi possível acessar o serviço de inteligência artificial.',
            response.status,
          )
      }
    }

    const data = await response.json()

    if (
      typeof data?.text !== 'string' ||
      !data.text.trim()
    ) {
      throw new GeminiError(
        'A inteligência artificial retornou uma resposta inválida.',
        502,
      )
    }

    return data.text
  } catch (error) {
    if (error instanceof GeminiError) {
      throw error
    }

    if (controller.signal.aborted) {
      throw new GeminiError(
        'O serviço demorou muito para responder. Tente novamente mais tarde.',
        408,
      )
    }

    if (error instanceof SyntaxError) {
      throw new GeminiError(
        'O serviço retornou uma resposta inválida.',
        502,
      )
    }

    throw new GeminiError(
      'Não foi possível estabelecer comunicação com o serviço. Verifique sua conexão.',
      0,
    )
  } finally {
    clearTimeout(timeout)
  }
}

export async function generateFinancialAnalysis(
  simulation: Simulation,
) {
  return requestGemini({
    operation: 'analysis',
    simulation: getSimulationData(simulation),
  })
}

export async function generateChatResponse(
  simulation: Simulation,
  question: string,
  chatHistory: ChatMessage[] = [],
) {
  const trimmedQuestion = question.trim()

  if (
    !trimmedQuestion ||
    trimmedQuestion.length > MAX_QUESTION_LENGTH
  ) {
    throw new GeminiError(
      'A pergunta deve conter entre 1 e 1.000 caracteres.',
      400,
    )
  }

  return requestGemini({
    operation: 'chat',

    simulation: getSimulationData(simulation),

    question: trimmedQuestion,

    analysis: (simulation.analysis ?? '').slice(
      0,
      MAX_ANALYSIS_LENGTH,
    ),

    chatHistory: chatHistory
      .slice(-MAX_HISTORY_MESSAGES)
      .map((message) => ({
        role: message.role,
        content: message.content.trim().slice(
          0,
          message.role === 'user'
            ? MAX_QUESTION_LENGTH
            : MAX_HISTORY_MESSAGE_LENGTH,
        ),
      }))
      .filter((message) => message.content.trim().length > 0),
  })
}