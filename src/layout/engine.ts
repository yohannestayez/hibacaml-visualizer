type Engine = InstanceType<typeof import('elkjs/lib/elk.bundled.js').default>

let engine: Promise<Engine> | undefined

export function layoutEngine() {
  if (!engine) {
    engine = import('elkjs/lib/elk.bundled.js').then(
      ({ default: ELK }) => new ELK(),
    )
    void engine.catch(() => {
      engine = undefined
    })
  }
  return engine
}
