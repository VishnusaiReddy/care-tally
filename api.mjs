import { createServer } from 'node:http'
import { handleApiRequest } from './server.js'

createServer(handleApiRequest).listen(3000, '0.0.0.0')
