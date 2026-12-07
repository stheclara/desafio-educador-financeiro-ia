
import type { ChatMessage, Simulation } from '../types/Simulation'

const KEY = 'finora-simulations'
const LOCK_NAME = 'finora-simulations-write'

type StorageResult =
  | {
      success: true
      simulations: Simulation[]
    }
  | {
      success: false
      reason: 'unavailable' | 'corrupted'
    }

type StorageUpdateResult =
  | {
      success: true
      simulations: Simulation[]
    }
  | {
      success: false
      reason:
        | 'unavailable'
        | 'corrupted'
        | 'invalid'
        | 'write-failed'
        | 'not-found'
        | 'lock-unavailable'
    }

type SimulationUpdater = (
  simulations: Simulation[],
) => Simulation[] | null

function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value)
  )
}

function isDate(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    Number.isFinite(Date.parse(value))
  )
}

function isMessage(value: unknown): value is ChatMessage {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    value.id.trim().length > 0 &&
    (value.role === 'user' ||
      value.role === 'assistant') &&
    typeof value.content === 'string' &&
    isDate(value.createdAt)
  )
}

function normalizeLegacySimulation(
  value: unknown,
): unknown {
  if (!isRecord(value)) {
    return value
  }

  return {
    ...value,
    profession:
      Object.hasOwn(value, 'profession')
        ? value.profession
        : '',
    hobbies:
      Object.hasOwn(value, 'hobbies')
        ? value.hobbies
        : '',
  }
}

function isSimulation(value: unknown): value is Simulation {
  if (!isRecord(value)) {
    return false
  }

  const fields = [
    'id',
    'profession',
    'hobbies',
    'monthlyIncome',
    'monthlyExpenses',
    'currentSavings',
    'financialGoal',
    'goalAmount',
  ]

  return (
    fields.every(
      (field) => typeof value[field] === 'string',
    ) &&
    typeof value.id === 'string' &&
    value.id.trim().length > 0 &&
    isDate(value.createdAt) &&
    (
      value.analysis === undefined ||
      typeof value.analysis === 'string'
    ) &&
    (
      value.chatHistory === undefined ||
      (
        Array.isArray(value.chatHistory) &&
        value.chatHistory.every(isMessage)
      )
    )
  )
}

function isValidSimulationList(
  value: unknown,
): value is Simulation[] {
  if (
    !Array.isArray(value) ||
    !value.every(isSimulation)
  ) {
    return false
  }

  const ids = new Set<string>()

  for (const simulation of value) {
    if (ids.has(simulation.id)) {
      return false
    }

    ids.add(simulation.id)
  }

  return true
}

export function readStoredSimulations(): StorageResult {
  let rawData: string | null

  try {
    rawData = localStorage.getItem(KEY)
  } catch {
    return {
      success: false,
      reason: 'unavailable',
    }
  }

  if (rawData === null) {
    return {
      success: true,
      simulations: [],
    }
  }

  try {
    const data: unknown = JSON.parse(rawData)

    if (!Array.isArray(data)) {
      return {
        success: false,
        reason: 'corrupted',
      }
    }

    const normalizedData = data.map(
      normalizeLegacySimulation,
    )

    if (!isValidSimulationList(normalizedData)) {
      return {
        success: false,
        reason: 'corrupted',
      }
    }

    return {
      success: true,
      simulations: normalizedData,
    }
  } catch {
    return {
      success: false,
      reason: 'corrupted',
    }
  }
}

function performStorageUpdate(
  updater: SimulationUpdater,
): StorageUpdateResult {
  const currentData = readStoredSimulations()

  if (!currentData.success) {
    return currentData
  }

  let updatedSimulations: Simulation[] | null

  try {
    updatedSimulations = updater(
      currentData.simulations,
    )
  } catch {
    return {
      success: false,
      reason: 'invalid',
    }
  }

  if (updatedSimulations === null) {
    return {
      success: false,
      reason: 'not-found',
    }
  }

  if (!isValidSimulationList(updatedSimulations)) {
    return {
      success: false,
      reason: 'invalid',
    }
  }

  try {
    localStorage.setItem(
      KEY,
      JSON.stringify(updatedSimulations),
    )

    return {
      success: true,
      simulations: updatedSimulations,
    }
  } catch {
    return {
      success: false,
      reason: 'write-failed',
    }
  }
}

export async function updateStoredSimulations(
  updater: SimulationUpdater,
): Promise<StorageUpdateResult> {
  try {
    if (
      typeof navigator === 'undefined' ||
      !navigator.locks ||
      typeof navigator.locks.request !== 'function'
    ) {
      return {
        success: false,
        reason: 'lock-unavailable',
      }
    }

    return await navigator.locks.request(
      LOCK_NAME,
      {
        mode: 'exclusive',
      },
      () => performStorageUpdate(updater),
    )
  } catch {
    return {
      success: false,
      reason: 'lock-unavailable',
    }
  }
}

export function notifyStorageError(
  reason?: Exclude<
    StorageUpdateResult,
    { success: true }
  >['reason'],
) {
  const result = readStoredSimulations()

  const errorReason =
    reason ??
    (
      !result.success
        ? result.reason
        : 'write-failed'
    )

  switch (errorReason) {
    case 'corrupted':
      window.alert(
        'Foram encontrados dados inválidos no histórico. ' +
        'As alterações foram bloqueadas para evitar a perda das informações existentes.',
      )
      return

    case 'unavailable':
      window.alert(
        'Não foi possível acessar o armazenamento do navegador. ' +
        'Verifique as permissões de armazenamento.',
      )
      return

    case 'not-found':
      window.alert(
        'Esta simulação não está mais disponível. ' +
        'Ela pode ter sido excluída em outra aba.',
      )
      return

    case 'lock-unavailable':
      window.alert(
        'Não foi possível garantir uma gravação segura. ' +
        'Utilize um navegador atualizado e uma conexão segura.',
      )
      return

    case 'invalid':
      window.alert(
        'Não foi possível salvar os dados porque foram encontradas informações inválidas.',
      )
      return

    default:
      window.alert(
        'Não foi possível salvar as alterações no navegador. ' +
        'Verifique os dados, o espaço disponível e as permissões de armazenamento.',
      )
  }
}
