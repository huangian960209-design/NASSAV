import assert from 'node:assert/strict'
import fs from 'node:fs'
import { describe, it } from 'node:test'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const workletUrl = new URL('../public/reel-pitch-worklet.js', import.meta.url)
const code = fs.readFileSync(fileURLToPath(workletUrl), 'utf8')
const sandbox = {
  AudioWorkletProcessor: class {},
  registerProcessor() {},
}
vm.runInNewContext(`${code}\nglobalThis.ReelPitchShift = ReelPitchShift`, sandbox)
const { ReelPitchShift } = sandbox

function render(rate, seconds, frequency) {
  const sampleRate = 48000
  const total = Math.floor(sampleRate * seconds)
  const block = 128
  const input = new Float32Array(total)
  const output = new Float32Array(total)
  for (let i = 0; i < total; i += 1) {
    input[i] = Math.sin((2 * Math.PI * frequency * i) / sampleRate)
  }
  const shifter = new ReelPitchShift()
  shifter.setPlaybackRate(rate)
  const right = new Float32Array(block)
  for (let offset = 0; offset < total; offset += block) {
    const size = Math.min(block, total - offset)
    shifter.process(input.subarray(offset, offset + size), right, output.subarray(offset, offset + size), right)
  }
  return { input, output, sampleRate }
}

function positiveCrossings(samples, start) {
  let count = 0
  for (let i = start + 1; i < samples.length; i += 1) {
    if (samples[i - 1] <= 0 && samples[i] > 0) count += 1
  }
  return count
}

describe('reel pitch shift', () => {
  it('keeps a 1x signal aligned with the source', () => {
    const { input, output } = render(1, 0.5, 440)
    let best = 0
    for (let lag = 3000; lag <= 6000; lag += 1) {
      let dot = 0
      let energy = 0
      const start = 8000
      const end = input.length - lag
      for (let i = start; i < end; i += 1) {
        dot += input[i] * output[i + lag]
        energy += output[i + lag] * output[i + lag]
      }
      const corr = energy > 0 ? dot / energy : 0
      if (corr > best) best = corr
    }
    assert.ok(best > 0.95, `correlation ${best}`)
  })

  it('drops the pitch by an octave at 2x so the original tone remains', () => {
    const { output, sampleRate } = render(2, 0.6, 880)
    const start = Math.floor(sampleRate * 0.2)
    const hz = positiveCrossings(output, start) / ((output.length - start) / sampleRate)
    assert.ok(Math.abs(hz - 440) < 25, `heard ${hz} Hz`)
  })
})
