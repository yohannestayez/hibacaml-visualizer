# HiBaCaML Architecture Visualizer

The React Flow graph, 3D scene, and Inspector explain a schematic 20-column HiBaCaML architecture. The workspace uses named dimensions and illustrative supports. ELK lays out both views from the same graph. The [graph schema](docs/graph-schema.md) documents the JSON contract and how to regenerate the graph.

## Run locally

Use Node.js 26 and npm 12.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. Switch **Example support** between **Adaptive allocation** and **Reserve inclusion**. Five columns are active in either example. All 20 physical columns stay in place. Select a tower in **Network** to see its lateral links. Open **Column** to inspect its B, K₁, K₂, and L microcolumns and feature pool in the same canvas.

The desktop workspace opens with the graph beside the model. Selecting a component opens the Inspector. On small screens, open either drawer with **Graph** or **Inspector**. Drag to orbit or scroll to zoom. **Training** reveals the teacher and auxiliary heads.

In **Column**, click B, K₁, K₂, or L in the scene or use the chevron on its graph card to open it in place. **Anatomy** shows the kernel and three tiers with representative neurons. **Computation** shows the four parallel projections, plus the recurrence or skip paths where applicable. Select a shell in the scene or inspector to see its symbolic width. Click the open block, use the close button, or press **Escape** to collapse it.

Hover a block to preview its output shape and highlight its connections. Select it to focus the camera. **Frame view** returns to the workspace overview. In an open cutaway, zoom in to pick a representative neuron or use the **Neuron** selector in the Inspector. The markers are schematic. **How parameters scale** explains the dimensions of weights, biases, and precision parameters for the selected operation, shell, or neuron.

Shapes and formulas use locally bundled KaTeX fonts and include MathML. Hover or focus a graph card for its full tensor shape, and open **Computation** in a microcolumn cutaway for the shell equation.

## Computational graph

- Drag the graph background to pan. Scroll or use the toolbar to zoom. **Fit graph** frames the current 2D view. The graph remembers its own viewport for the network and each column.
- Click a card to select it in both views and open its details in the Inspector. Hover and keyboard focus highlight the corresponding component. Use **Tab** to reach cards and chevrons and **Enter** to select or expand.
- In **Network**, the column bank starts expanded, with columns grouped by role. Use a column's chevron to open that physical column in both views. Selecting a column shows bundles of its incident lateral connections. Switching the example support updates active coloring at the same coordinates.
- In **Training**, expand the **Training teacher** to follow its six steps through support commitment. Collapsing the teacher or the bank keeps the selected leaf in the Inspector and highlights the visible group in the graph.
- In **Column**, expand a microcolumn to inspect its four parallel branches. K stages show prior-state loops. L shows the lateral sum and local skip merge. The number on a bundled connection is its dependency count.

## Inference playback

Switch to **Inference** and press **Play** to loop the 16-second illustrative forward pass at **1×**. The graph and scene share the same playhead. Press **Pause** to freeze the current position or choose a chapter, step, or scrub to pause at a different position. Choosing a different **Example support** returns to **Input** and pauses until you press **Play**. Opening a column or shell keeps the current position. Camera controls stay manual. Reduced motion shows the same phases with static highlights.

Watch the Router and classifier token branches in parallel. The mask then applies the example support to the fixed bank. Cyan follows input-driven dependencies, violet carries control or saved context, and dashed muted lateral paths indicate possible input-independent offsets.

During the lateral phase, the overview groups incoming K₂ dependencies by column role for the five supported destinations. Its counts are 20 input-driven paths and 75 possible offset paths. Select any column to inspect its 19 incoming paths. A supported destination gets four input-driven inputs and 15 possible offsets. An outside-support destination gets five and 14. Each count describes dependency structure, and playback uses authored shapes and example supports.

## Training playback

Switch to **Training** for an illustrative teacher-first run. The timeline follows support search, three epochs, prototype acquisition, and a routing preview. Play loops from Task A’s saved checkpoint. Use the chapter buttons to jump between stages or scrub backward to reconstruct the earlier state.

Open **Training details** to inspect the search score terms, select any support and shell-setting pair in the rollout matrix, or replay a batch or shell edit. A detail pauses the main run and has its own controls. Cyan marks forward signals, dashed coral marks backward gradients, amber marks writes, and violet outlines indicate a candidate or routing preview. Trial previews leave the committed support intact.

The teacher commits a support at the task boundary. Each training batch reuses that mask until an accepted support revision. The two hierarchy heads read the same mean of the active features in parallel. Expand **Training objective** at the loss step to see how their losses and agreement enter the objective.

For each candidate support, the three illustrated settings share the first optimizer update. The example promotion gap of 0.09 clears the baseline margin of 0.08 and falls below the raised margin of 0.10. The demotion threshold affects a separate audit, so the baseline and demotion-threshold rows reuse a trajectory with separate penalties.

In **Audit a one-column swap**, the proposal previews Column 12 in place of 09. The replay shows the revised mask at commitment. Closing the detail restores the main cursor. The outward exchange audit instead tests neuron pairs on copies under a fixed support. Specificity determines eligibility, and only the best gain strictly above the margin permits a live exchange.

At the end, the Router fits a deterministic toy point cloud, saves prototypes under Task B’s final support, and compares a fresh sample with both saved supports. The training example does not alter the Inference support chooser or the guided tour.

## Neuron weights

Open a microcolumn and choose **Inspect weights** below **Anatomy** and **Computation**. The weight panel uses the Inspector’s space. Closing it restores the preceding panel arrangement. The view uses your selected neuron or starts with the first representative neuron in the current shell. The dense matrix shows representative input features and destination neurons. Its selected column fans out into the neuron’s incoming connections. K stages also have a separate **Recurrent** view. Switch between **Weight** and **Change** to compare signed values on a fixed scale.

In Training, the weight view follows the current event or trial detail. It shows the before, after, and change for an input weight, bias, log precision, and precision gate. Accepted shell exchanges can be inspected from either partner. The values are deterministic and illustrative. The schematic dimensions remain symbolic.

## Feature-pool projections

In **Column**, select **Feature pool** in the scene or graph and choose **Inspect projections**. The four cards correspond to the learned matrices from B, K₁, K₂, and L. Pick a card to highlight that connection in both views and inspect its schematic matrix. Hover or focus a matrix cell to preview a coefficient, then select it to pin the comparison. **Weight** and **Change** use fixed scales across the four cards.

During Training, scrub from the optimizer proposal to the applied update to see the difference between a proposed and applied change. Outside-support columns stay fixed. Shell edits can change the input reaching the pool while its own projection weights remain fixed at that event. Trial detail follows the trial copy, and leaving it restores the live run’s values.

## Guided tour

Choose **Walk me through it** for 30 stops across five chapters. The tour starts with the selected inference example, follows one physical column into its shells and weights, then opens the teacher search, three training epochs, and Router prototype acquisition. Use the chapter picker to jump ahead, **Back** and **Next** to move one stop at a time, and **More detail** for the equations and algorithm details.

**Play this step** replays the current demonstration once. Where a stop has multiple demonstrations, choose a cue such as **Anatomy** or **Computation** before playing. The camera, graph, Inspector, and weight workbenches follow the active demonstration. **Done**, **Exit tour**, and **Escape** leave the workspace paused where you were. Changing the mode, support, view, or open microcolumn, or scrubbing manually, exits the tour and applies the selected control.

The tour continues with the graph, Inspector, and timeline if 3D is unavailable. With reduced motion, it uses immediate framing and static phase highlights.

## Static hosting

Run `npm run build`, then use `npm run preview` to verify the production app locally. Serve the complete `dist/` directory over HTTP or HTTPS, including its `assets/` directory. Asset paths are relative, so the same build works at the site root or at a subdirectory URL ending in a slash. Keep `index.html` fresh on deployment and serve the hashed assets with their generated names. The build includes its 3D and graph chunks, layout engine, and KaTeX fonts.

## Codebase

| Path                                 | Responsibility                                                      |
| ------------------------------------ | ------------------------------------------------------------------- |
| `src/model/`                         | Versioned graph schema, validation, loader, and the bundled example |
| `src/store/`                         | Shared graph, navigation, selection, timeline, and panel state      |
| `src/scene/` and `src/scene/blocks/` | Canvas, camera, lighting, and preview geometry                      |
| `src/panels/`                        | React Flow graph, inspector, and timeline                           |
| `src/components/ui/`                 | shadcn/ui primitives                                                |
| `src/data/`                          | Illustrative step sequences and, in later rounds, snapshot loaders  |
| `src/layout/`                        | Network and column projections, ELK routing, and scene positions    |
| `src/scene/flow/` and `src/tour/`    | Locations for upcoming flow and guided tour work                    |
| `tests/`                             | Graph, layout, and store checks using Node's built-in runner        |

Edit [the schematic profile](scripts/generate-architecture.ts) and run `npm run graph:generate` to update the [default graph](src/model/fixtures/hibacaml-architecture.json). The [shared topology](scripts/twenty-column-architecture.ts) also generates the [Split-MNIST regression fixture](src/model/fixtures/split-mnist-class-il.json) through `npm run graph:generate:split-mnist`.

The scene’s cables show operation dependencies. The two weight panels show illustrative coefficients and event-by-event changes. **How the prediction is combined** in the Inspector explains the base readout, bounded top-k composer attention, and final class probabilities.

## Checks

```sh
npm test
npm run lint
npm run typecheck
npm run format:check
npm run build
```

Use `npm run preview` to serve the production build locally after building it.
