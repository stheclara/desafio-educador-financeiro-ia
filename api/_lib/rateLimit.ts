
import { Redis } from '@upstash/redis'
import process from 'node:process'

const MINUTE_LIMIT = 10
const DAILY_LIMIT = 100
const MINUTE_SECONDS = 60
const DAILY_SECONDS = 86400

type RateLimitResult =
  | {
      allowed: true
    }
  | {
      allowed: false
      reason: 'minute-limit' | 'daily-limit' | 'unavailable'
      retryAfter?: number
    }

const RATE_LIMIT_SCRIPT = `
  local minuteKey = KEYS[1]
  local dailyKey = KEYS[2]

  local minuteLimit = tonumber(ARGV[1])
  local dailyLimit = tonumber(ARGV[2])
  local minuteSeconds = tonumber(ARGV[3])
  local dailySeconds = tonumber(ARGV[4])

  local minuteCount = tonumber(redis.call('GET', minuteKey) or '0')
  local dailyCount = tonumber(redis.call('GET', dailyKey) or '0')

  if dailyCount >= dailyLimit then
    return {0, 2, redis.call('TTL', dailyKey)}
  end

  if minuteCount >= minuteLimit then
    return {0, 1, redis.call('TTL', minuteKey)}
  end

  local newMinuteCount = redis.call('INCR', minuteKey)
  local newDailyCount = redis.call('INCR', dailyKey)

  if newMinuteCount == 1 then
    redis.call('EXPIRE', minuteKey, minuteSeconds)
  end

  if newDailyCount == 1 then
    redis.call('EXPIRE', dailyKey, dailySeconds)
  end

  return {1, 0, 0}
`

export async function checkGlobalRateLimit(): Promise<RateLimitResult> {
  const url = process.env.UPSTASH_REDIS_REST_URL
  const token = process.env.UPSTASH_REDIS_REST_TOKEN

  if (!url || !token) {
    return {
      allowed: false,
      reason: 'unavailable',
    }
  }

  try {
    const redis = new Redis({
      url,
      token,
      retry: false,
      signal: AbortSignal.timeout(5000),
    })

    const result = await redis.eval<unknown[]>(
      RATE_LIMIT_SCRIPT,
      [
        'finora:gemini:global:minute',
        'finora:gemini:global:daily',
      ],
      [
        MINUTE_LIMIT,
        DAILY_LIMIT,
        MINUTE_SECONDS,
        DAILY_SECONDS,
      ],
    )

    if (
      !Array.isArray(result) ||
      result.length !== 3 ||
      !result.every(
        (value) => typeof value === 'number' &&
          Number.isSafeInteger(value),
      )
    ) {
      return {
        allowed: false,
        reason: 'unavailable',
      }
    }

    const [allowed, reason, retryAfter] = result

    if (allowed === 1 && reason === 0) {
      return {
        allowed: true,
      }
    }

    if (allowed === 0 && reason === 1) {
      return {
        allowed: false,
        reason: 'minute-limit',
        retryAfter: Math.max(1, retryAfter),
      }
    }

    if (allowed === 0 && reason === 2) {
      return {
        allowed: false,
        reason: 'daily-limit',
        retryAfter: Math.max(1, retryAfter),
      }
    }

    return {
      allowed: false,
      reason: 'unavailable',
    }
  } catch {
    return {
      allowed: false,
      reason: 'unavailable',
    }
  }
}
