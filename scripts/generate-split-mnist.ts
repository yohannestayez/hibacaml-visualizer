import { writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { format, resolveConfig } from 'prettier'
import { makeTwentyColumnGraph } from './twenty-column-architecture.ts'

export function makeSplitMnistGraph() {
  return makeTwentyColumnGraph({
    id: 'split-mnist-class-il',
    label: 'Split-MNIST · Class-IL',
    supportLabels: ['Initial allocation', 'Reserve recruited'],
  })
}

if (import.meta.main) {
  const path = fileURLToPath(
    new URL('../src/model/fixtures/split-mnist-class-il.json', import.meta.url),
  )
  const settings = await resolveConfig(path)
  await writeFile(
    path,
    await format(JSON.stringify(makeSplitMnistGraph()), {
      ...settings,
      filepath: path,
    }),
  )
}
