class ReelPitchShift {
  constructor() {
    this.hop = 1024
    this.win = 2048
    this.latency = this.win * 2
    this.ringSize = 32768
    this.mask = this.ringSize - 1
    this.ringL = new Float32Array(this.ringSize)
    this.ringR = new Float32Array(this.ringSize)
    this.write = 0
    this.grainPos = 0
    this.started = false
    this.pending = 0
    this.ratio = 1
    this.olaSize = this.win * 4
    this.olaL = new Float32Array(this.olaSize)
    this.olaR = new Float32Array(this.olaSize)
    this.olaRead = 0
  }

  setPlaybackRate(rate) {
    const safe = Math.min(2, Math.max(0.5, Number(rate) || 1))
    this.ratio = 1 / safe
  }

  process(inputL, inputR, outputL, outputR) {
    const frames = inputL.length
    const right = inputR || inputL
    for (let i = 0; i < frames; i += 1) {
      this.ringL[this.write & this.mask] = inputL[i]
      this.ringR[this.write & this.mask] = right[i]
      this.write += 1
      if (!this.started && this.write >= this.latency) {
        this.started = true
        this.grainPos = this.write - this.latency
        this.pending = 0
      }
      if (this.started && this.pending <= 0) {
        this.emit()
        this.pending = this.hop
      }
      if (this.started) this.pending -= 1
      outputL[i] = this.olaL[this.olaRead]
      outputR[i] = this.olaR[this.olaRead]
      this.olaL[this.olaRead] = 0
      this.olaR[this.olaRead] = 0
      this.olaRead = (this.olaRead + 1) % this.olaSize
    }
  }

  emit() {
    const ratio = this.ratio
    const start = this.grainPos
    const needed = (this.win - 1) * ratio + 1
    if (this.write - start < needed) {
      this.grainPos += this.hop
      return
    }
    for (let n = 0; n < this.win; n += 1) {
      const src = start + n * ratio
      const i0 = Math.floor(src)
      const frac = src - i0
      const l0 = this.ringL[i0 & this.mask]
      const l1 = this.ringL[(i0 + 1) & this.mask]
      const r0 = this.ringR[i0 & this.mask]
      const r1 = this.ringR[(i0 + 1) & this.mask]
      const window = 0.5 * (1 - Math.cos((2 * Math.PI * n) / this.win))
      const dest = (this.olaRead + n) % this.olaSize
      this.olaL[dest] += (l0 + (l1 - l0) * frac) * window
      this.olaR[dest] += (r0 + (r1 - r0) * frac) * window
    }
    this.grainPos += this.hop
  }
}

class ReelPitchProcessor extends AudioWorkletProcessor {
  constructor() {
    super()
    this.shifter = new ReelPitchShift()
    this.port.onmessage = (event) => {
      this.shifter.setPlaybackRate(event.data?.rate)
    }
  }

  process(inputs, outputs) {
    const input = inputs[0]
    const output = outputs[0]
    if (!input?.[0] || !output?.[0]) return true
    const rightIn = input[1] || input[0]
    const rightOut = output[1] || output[0]
    this.shifter.process(input[0], rightIn, output[0], rightOut)
    return true
  }
}

registerProcessor('reel-pitch', ReelPitchProcessor)
