import { GoogleGenAI } from '@google/genai'

const MAX_BODY_BYTES = 65536
const MAX_PROMPT_LENGTH = 12000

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

      rawBody += decoder.decode(value, { stream: true })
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
  let body

  try {
    body = JSON.parse(rawBody)
  } catch {
    return jsonResponse(
      { error: 'JSON inválido.' },
      400,
    )
  }

  const prompt = body?.prompt

  // Valida o conteúdo recebido.
  if (
    typeof prompt !== 'string' ||
    !prompt.trim() ||
    prompt.length > MAX_PROMPT_LENGTH
  ) {
    return jsonResponse(
      { error: 'Solicitação inválida.' },
      400,
    )
  }

  try {
    const ai = new GoogleGenAI({ apiKey })

    const response = await ai.models.generateContent({
      model: 'gemini-3.6-flash',
      contents: prompt,
      config: {
        maxOutputTokens: 2048,
      },
    })

    return jsonResponse({
      text: response.text ?? '',
    })
  } catch {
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