/**
 * Read-only money check: every paid payment re-calculated with the pricing rules, every wallet
 * against its ledger. Changes nothing; safe on the live server at any time.
 *
 *   npm run check:money
 */
import { env } from '../src/config/env.js'
import { connectDb, disconnectDb } from '../src/config/db.js'
import { checkMoney } from '../src/modules/payments/moneyCheck.js'

await connectDb(env.MONGODB_URI)
try {
  const { payments, wallets, problems } = await checkMoney()
  console.log('Checked ' + payments + ' paid payments and ' + wallets + ' wallets.')
  if (problems.length) {
    console.log('\n' + problems.length + ' problem(s):')
    for (const p of problems) console.log('  ✗ ' + p)
    process.exitCode = 1
  } else {
    console.log('✓ Every amount matches the pricing rules and the ledger.')
  }
} finally {
  await disconnectDb()
}
