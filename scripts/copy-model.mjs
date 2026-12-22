// Ships the Basic Pitch model (Apache-2.0) inside the app so it works offline.
import fs from 'node:fs'
fs.cpSync('node_modules/@spotify/basic-pitch/model', 'public/model', { recursive: true })
