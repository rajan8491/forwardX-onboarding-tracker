import express from 'express'
import { fileURLToPath } from 'node:url'

const app = express()
const port = Number(process.env.PORT ?? 5000)

const customers = [
  { id: 1, name: 'Acme Retail', status: 'In progress' },
  { id: 2, name: 'Northstar Logistics', status: 'Completed' },
]

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok' })
})

app.get('/api/customers', (_req, res) => {
  res.json(customers)
})

const frontendDist = fileURLToPath(new URL('../frontend/dist/', import.meta.url))
app.use(express.static(frontendDist))

app.listen(port, () => {
  console.log(`Server running at http://localhost:${port}`)
})