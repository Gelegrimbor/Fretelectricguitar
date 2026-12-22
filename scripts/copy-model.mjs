// Puts model files where the build expects them. The Android app carries the listening models natively;
// the browser version ("web") needs its own copies.
import fs from 'node:fs'
fs.rmSync('public', { recursive: true, force: true })
fs.cpSync('node_modules/@spotify/basic-pitch/model', 'public/model', { recursive: true })
if (process.argv[2] === 'web') fs.cpSync('models', 'public/models', { recursive: true, filter: f => !f.endsWith('split.onnx') })
fs.mkdirSync('android/app/src/main/assets/models', { recursive: true })
for (const f of ['btc.onnx', 'beat.onnx', 'split.onnx']) fs.copyFileSync(`models/${f}`, `android/app/src/main/assets/models/${f}`)
