async function requestGemini(prompt: string): Promise<string> {
  const response = await fetch('/api/gemini', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ prompt }),
  })

  if (!response.ok) {
    throw new Error(
      'Não foi possível acessar o serviço de inteligência artificial.',
    )
  }

  const data = await response.json()

  return data.text ?? ''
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
