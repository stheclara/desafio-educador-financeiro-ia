const MAX_AMOUNT_IN_CENTS = 99_999_999_999

export function formatCurrency(value: string) {
  const numericValue = value.replace(/\D/g, '')

  if (!numericValue) {
    return ''
  }

  const cents = Number(numericValue)

  if (
    !Number.isSafeInteger(cents) ||
    cents < 0 ||
    cents > MAX_AMOUNT_IN_CENTS
  ) {
    return ''
  }

  const amount = cents / 100

  return amount.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  })
}