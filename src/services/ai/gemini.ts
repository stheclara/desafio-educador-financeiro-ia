
const REQUEST_TIMEOUT_MS = 60000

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

async function requestGemini(
  prompt: string,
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
      body: JSON.stringify({ prompt }),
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
  prompt: string,
) {
  return requestGemini(prompt)
}

export async function generateChatResponse(
  prompt: string,
) {
  return requestGemini(prompt)
}
