import { env } from '../../config/env.js'
import { AppError, unavailable } from '../../utils/errors.js'
import { logger } from '../../utils/logger.js'

/**
 * SMS for OTPs. The provider is chosen with SMS_PROVIDER:
 *  - console:     development only. Prints the code to the server log. Refused in production.
 *  - smsindiahub: live SMS via SMSIndiaHub; credentials are read from env (.env), never hardcoded.
 *  - disabled:    login by OTP is switched off (only OTP_TEST_NUMBERS work).
 */
const providers = {
  console: async (phone, code) => {
    logger.warn({ phone }, '[DEV SMS] OTP for +91' + phone + ' is ' + code)
  },
  smsindiahub: async (phone, code) => {
    const payload = {
      APIKey: env.SMSINDIAHUB_API_KEY,
      senderid: env.SMSINDIAHUB_SENDER_ID,
      channel: env.SMSINDIAHUB_CHANNEL,
      DCS: '0',
      flashsms: '0',
      number: '91' + phone,
      text: env.SMSINDIAHUB_OTP_TEMPLATE.replaceAll('{otp}', code),
      DLTTemplateId: env.SMSINDIAHUB_DLT_TEMPLATE_ID,
      ...(env.SMSINDIAHUB_PE_ID ? { PEId: env.SMSINDIAHUB_PE_ID } : {}),
    }
    let res
    try {
      res = await fetch(env.SMSINDIAHUB_API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000),
      })
    } catch (e) {
      logger.warn({ phone, err: e.message }, 'SMSIndiaHub unreachable')
      throw new AppError(502, 'SMS_UNREACHABLE', 'Could not reach the SMS service. Please try again.')
    }
    const json = await res.json().catch(() => ({}))
    if (!res.ok || String(json?.ErrorCode ?? '') !== '000') {
      logger.warn({ phone, status: res.status, errorCode: json?.ErrorCode, errorMessage: json?.ErrorMessage }, 'SMSIndiaHub error')
      throw new AppError(502, 'SMS_GATEWAY_ERROR', 'Could not send OTP right now. Please try again.')
    }
  },
  disabled: async () => {
    throw unavailable('OTP login is switched off', 'SMS_DISABLED')
  },
}

let override = null
/** Tests capture codes instead of printing them. */
export const setSmsSender = (fn) => (override = fn)

export function sendOtpSms(phone, code) {
  return (override ?? providers[env.SMS_PROVIDER])(phone, code)
}
