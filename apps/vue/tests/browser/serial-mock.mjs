export function serialMock() {
  let incoming, hold = false
  const position = { X: 0, Y: 0, Z: 0 }
  const t = window.trial = { writes: [], closed: false }
  const reply = line => {
    const bytes = new TextEncoder().encode(line + '\n')
    incoming.enqueue(bytes.slice(0, 2))
    incoming.enqueue(bytes.slice(2))
  }
  const port = {
    async open(options) { t.baud = options.baudRate },
    async setSignals(options) { t.signals = options },
    async close() {
      if (port.readable.locked || port.writable.locked) throw Error('locked')
      t.closed = true
    },
    readable: new ReadableStream({ start(c) { incoming = c } }),
    writable: new WritableStream({
      async write(chunk) {
        const line = new TextDecoder().decode(chunk).trim()
        t.writes.push(line)
        if (line === '?') return reply('<' + (hold ? 'Hold:0' : 'Idle') + '|WPos:' + Object.values(position).map(n => n.toFixed(3)).join(',') + '|Pn:XY>')
        if (line === '$I') return reply((t.machine?'[MSG:Using machine:'+t.machine+']\n':'')+'[VER:' + (t.wrong ? '0.9' : t.version??'1.3a.20221114') + ':]\nok')
        if (line === '$$') return reply('$3=7\n$5=1\n$13=0\n$20=0\n$21=0\n$22=0\n$100=80\n$101=80\n$102='+(t.steps??100)+'\nok')
        if (line === '!') { hold = true; return }
        if (line === '\x18') { hold = false; return reply('Grbl 1.3a') }
        if (line === 'G4 P0') return reply('ok')
        if (!/^G(21 G90 G94 G)?1 /.test(line)) throw Error('Unexpected command ' + line)
        if(t.slow)await new Promise(resolve=>setTimeout(resolve,14))
        if (t.fail) throw Error('write failed')
        if (t.disconnect || (t.dropRight && line.includes("Z2.2"))) return incoming.error(Error('unplugged'))
        for (const [, axis, value] of line.matchAll(/([XYZ])(-?[\d.]+)/g)) position[axis] = Number(value)
        if (t.badPark && ((position.X === -13 && (position.Y === 8 || position.Y === 10.5)) || (position.X === 0 && position.Y === 0 && / [XY]/.test(line)))) {
          t.missedPark = true
          position.X += 2
        }
        reply('ok')
      }
    })
  }
  const mock = { requestPort: async () => { if(t.denied)throw new DOMException('denied','SecurityError');if(t.cancel)throw new DOMException('cancel','NotFoundError');return port } }
  Object.defineProperty(navigator, 'serial', { value: mock })
  t.mock = navigator.serial === mock
}
