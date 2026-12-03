import { openDatabase } from '@inkcube/store'

const database = openDatabase()
try {
  const stats = database.assertSchema()
  console.log(
    `schema OK: ${stats.tables} tables / ${stats.indexes} explicit indexes / ${stats.ledgerTables} ledger tables`,
  )
} finally {
  database.close()
}
