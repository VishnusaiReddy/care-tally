import { createServer } from 'node:http'
import { handleApiRequest } from './server.js'

const port = process.env.PORT === undefined ? 3000 : Number(process.env.PORT)
createServer(handleApiRequest).listen(port, '0.0.0.0')
