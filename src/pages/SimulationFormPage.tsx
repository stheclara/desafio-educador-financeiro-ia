
import {
  updateStoredSimulations,
  notifyStorageError,
} from '../services/simulationStorage'
import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'

import { Button } from '../components/Button'
import { FormStep } from '../components/FormStep'
import { Input } from '../components/Input'
import { ProgressBar } from '../components/ProgressBar'
import type { SimulationData } from '../types/Simulation'
import { formatCurrency } from '../utils/formatCurrency'

const TOTAL_STEPS = 7
const MAX_AMOUNT_IN_CENTS = 99_999_999_999

const TEXT_LIMITS = {
  profession: 100,
  hobbies: 300,
  financialGoal: 500,
} as const

const initialData: SimulationData = {
  profession: '',
  hobbies: '',
  monthlyIncome: '',
  monthlyExpenses: '',
  currentSavings: '',
  financialGoal: '',
  goalAmount: '',
}

export function SimulationFormPage() {
  const [currentStep, setCurrentStep] = useState(1)

  const [formData, setFormData] =
    useState<SimulationData>(initialData)

  const [isSaving, setIsSaving] = useState(false)

  const savingRef = useRef(false)

  const navigate = useNavigate()

  function handleNextStep() {
    if (
      currentStep < TOTAL_STEPS &&
      isCurrentStepValid()
    ) {
      setCurrentStep((step) => step + 1)
    }
  }

  function handlePreviousStep() {
    if (currentStep > 1 && !savingRef.current) {
      setCurrentStep((step) => step - 1)
    }
  }

  function handleCurrencyChange(
    field: keyof SimulationData,
    value: string,
  ) {
    if (savingRef.current) {
      return
    }

    setFormData((currentData) => ({
      ...currentData,
      [field]: formatCurrency(value),
    }))
  }

  function handleTextChange(
    field: keyof typeof TEXT_LIMITS,
    value: string,
  ) {
    if (savingRef.current) {
      return
    }

    setFormData((currentData) => ({
      ...currentData,
      [field]: value.slice(0, TEXT_LIMITS[field]),
    }))
  }

  function currencyHasValue(
    value: string,
    allowZero = false,
  ) {
    if (!value || formatCurrency(value) !== value) {
      return false
    }

    const cents = Number(value.replace(/\D/g, ''))

    return (
      Number.isSafeInteger(cents) &&
      cents >= (allowZero ? 0 : 1) &&
      cents <= MAX_AMOUNT_IN_CENTS
    )
  }

  function isCurrentStepValid(step = currentStep) {
    switch (step) {
      case 1:
        return (
          formData.profession.trim().length >= 2 &&
          formData.profession.length <= TEXT_LIMITS.profession
        )

      case 2:
        return (
          formData.hobbies.trim().length >= 2 &&
          formData.hobbies.length <= TEXT_LIMITS.hobbies
        )

      case 3:
        return currencyHasValue(formData.monthlyIncome)

      case 4:
        return currencyHasValue(formData.monthlyExpenses)

      case 5:
        return currencyHasValue(
          formData.currentSavings,
          true,
        )

      case 6:
        return (
          formData.financialGoal.trim().length >= 3 &&
          formData.financialGoal.length <= TEXT_LIMITS.financialGoal
        )

      case 7:
        return currencyHasValue(formData.goalAmount)

      default:
        return false
    }
  }

  async function handleFinish() {
    if (savingRef.current) {
      return
    }

    for (let step = 1; step <= TOTAL_STEPS; step++) {
      if (!isCurrentStepValid(step)) {
        setCurrentStep(step)
        return
      }
    }

    savingRef.current = true
    setIsSaving(true)

    try {
      const simulation = {
        ...formData,
        profession: formData.profession.trim(),
        hobbies: formData.hobbies.trim(),
        financialGoal: formData.financialGoal.trim(),
        id: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
      }

      const storageResult =
        await updateStoredSimulations(
          (currentSimulations) => [
            ...currentSimulations,
            simulation,
          ],
        )

      if (!storageResult.success) {
        notifyStorageError(storageResult.reason)
        return
      }

      navigate(
        `/resultado/${simulation.id}`,
      )
    } catch {
      notifyStorageError('write-failed')
    } finally {
      savingRef.current = false
      setIsSaving(false)
    }
  }

  function renderCurrentStep() {
    switch (currentStep) {
      case 1:
        return (
          <Input
            id="profession"
            maxLength={TEXT_LIMITS.profession}
            label="Qual é a sua profissão?"
            type="text"
            placeholder="Ex.: Designer, estudante, vendedora..."
            value={formData.profession}
            disabled={isSaving}
            onChange={(event) =>
              handleTextChange(
                'profession',
                event.target.value,
              )
            }
          />
        )

      case 2:
        return (
          <Input
            id="hobbies"
            maxLength={TEXT_LIMITS.hobbies}
            label="Quais são seus hobbies?"
            type="text"
            placeholder="Ex.: jogos, leitura, viagens... ou nenhum"
            value={formData.hobbies}
            disabled={isSaving}
            onChange={(event) =>
              handleTextChange(
                'hobbies',
                event.target.value,
              )
            }
          />
        )

      case 3:
        return (
          <Input
            id="monthly-income"
            label="Qual é a sua renda mensal?"
            type="text"
            inputMode="numeric"
            placeholder="R$ 0,00"
            value={formData.monthlyIncome}
            disabled={isSaving}
            onChange={(event) =>
              handleCurrencyChange(
                'monthlyIncome',
                event.target.value,
              )
            }
          />
        )

      case 4:
        return (
          <Input
            id="monthly-expenses"
            label="Quanto você gasta por mês?"
            type="text"
            inputMode="numeric"
            placeholder="R$ 0,00"
            value={formData.monthlyExpenses}
            disabled={isSaving}
            onChange={(event) =>
              handleCurrencyChange(
                'monthlyExpenses',
                event.target.value,
              )
            }
          />
        )

      case 5:
        return (
          <Input
            id="current-savings"
            label="Quanto você já possui guardado?"
            type="text"
            inputMode="numeric"
            placeholder="R$ 0,00"
            value={formData.currentSavings}
            disabled={isSaving}
            onChange={(event) =>
              handleCurrencyChange(
                'currentSavings',
                event.target.value,
              )
            }
          />
        )

      case 6:
        return (
          <Input
            id="financial-goal"
            maxLength={TEXT_LIMITS.financialGoal}
            label="Qual é o seu principal objetivo financeiro?"
            type="text"
            placeholder="Ex.: montar uma reserva de emergência"
            value={formData.financialGoal}
            disabled={isSaving}
            onChange={(event) =>
              handleTextChange(
                'financialGoal',
                event.target.value,
              )
            }
          />
        )

      case 7:
        return (
          <Input
            id="goal-amount"
            label="Quanto você precisa para realizar esse objetivo?"
            type="text"
            inputMode="numeric"
            placeholder="R$ 0,00"
            value={formData.goalAmount}
            disabled={isSaving}
            onChange={(event) =>
              handleCurrencyChange(
                'goalAmount',
                event.target.value,
              )
            }
          />
        )

      default:
        return null
    }
  }

  return (
    <main className="mx-auto max-w-xl px-4 py-10 sm:py-14">
      <h1 className="text-3xl font-semibold text-foreground sm:text-4xl">
        Vamos planejar seu futuro
      </h1>

      <p className="mt-2 text-sm text-muted-foreground">
        Responda algumas questões para
        receber insights financeiros
        personalizados.
      </p>

      <p className="mt-3 text-xs text-muted-foreground">
        Seus dados ficam salvos neste navegador e podem ser
        enviados ao serviço de IA quando ativo. Não informe
        senhas, CPF ou dados bancários. Evite dispositivos
        compartilhados.
      </p>

      <div className="mt-8">
        <ProgressBar
          currentStep={currentStep}
          totalSteps={TOTAL_STEPS}
        />
      </div>

      <div className="mt-8">
        <FormStep
          title={`Etapa ${currentStep}`}
          description="Preencha as informações desta etapa."
        >
          {renderCurrentStep()}

          <div className="mt-6 flex items-center justify-between">
            <Button
              type="button"
              onClick={handlePreviousStep}
              disabled={currentStep === 1 || isSaving}
            >
              Voltar
            </Button>

            {currentStep < TOTAL_STEPS ? (
              <Button
                type="button"
                onClick={handleNextStep}
                disabled={!isCurrentStepValid() || isSaving}
              >
                Continuar
              </Button>
            ) : (
              <Button
                type="button"
                onClick={handleFinish}
                disabled={!isCurrentStepValid() || isSaving}
              >
                {isSaving
                  ? 'Salvando...'
                  : 'Finalizar simulação'}
              </Button>
            )}
          </div>
        </FormStep>
      </div>
    </main>
  )
}
