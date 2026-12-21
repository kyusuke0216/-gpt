// Downmixing is handled by the mono AudioWorkletNode. Emit 100 ms of PCM16.
class VoicePCM extends AudioWorkletProcessor {
  constructor(){
    super()
    this.block = new Int16Array(1600)
    this.offset = 0
  }
  process(inputs){
    const samples = inputs[0]?.[0]
    if (!samples) return true
    for (const sample of samples) {
      this.block[this.offset++] = Math.min(32767, Math.max(-32768, sample * 32768))
      if (this.offset === this.block.length) {
        this.port.postMessage(this.block, [this.block.buffer])
        this.block = new Int16Array(1600)
        this.offset = 0
      }
    }
    return true
  }
}
registerProcessor('voice-pcm', VoicePCM)
