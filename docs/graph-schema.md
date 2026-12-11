# Graph schema

The visualizer loads a versioned JSON graph. The [20-column schematic](../src/model/fixtures/hibacaml-architecture.json) is the app’s default. The [Split-MNIST fixture](../src/model/fixtures/split-mnist-class-il.json) preserves a numeric research configuration for regression checks. The Zod schema in [graph-schema.ts](../src/model/graph-schema.ts) is the executable contract.

## Document

| Field           | Meaning                                                                                                          |
| --------------- | ---------------------------------------------------------------------------------------------------------------- |
| `schemaVersion` | Format version. Use `1`.                                                                                         |
| `id`            | Stable graph identifier.                                                                                         |
| `label`         | Display name, such as `Example graph`.                                                                           |
| `nodes`         | The operations and containment groups in the graph.                                                              |
| `stateLinks`    | Optional cross-step relationships with `from` and `to` node IDs and an optional `label`.                         |
| `columnBank`    | Optional physical column order and roles, nonshared support size, illustrative supports, and default support ID. |

## Nodes

| Field         | Meaning                                                                                                                                                     |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`          | A unique, nonempty identifier used by references, selection, and future snapshots.                                                                          |
| `type`        | The operation kind. Use `input` and `output` for graph endpoints and `group` for containment. Other kinds are open strings, such as `bridge` or `composer`. |
| `label`       | Display name.                                                                                                                                               |
| `inputs`      | Ordered IDs of operations that supply values in the current step.                                                                                           |
| `inputKinds`  | Optional ordered list aligned with `inputs`. Use `data`, `control`, `skip`, or `lateral`. Omitted entries default to data when the whole field is absent.   |
| `outputShape` | A sequence of positive integers and named dimensions, such as `["batch", "T", "D_col"]`. Use `[]` for a scalar.                                             |
| `params`      | JSON object for operation metadata. Use `{}` when there are no parameters to describe.                                                                      |
| `description` | Optional description used as Inspector fallback text.                                                                                                       |
| `group`       | Optional parent group ID. A node can have one direct parent.                                                                                                |
| `children`    | Optional list of a group’s direct members. If supplied, list each node that declares this group as its parent exactly once.                                 |
| `visual`      | A six-digit hex `color` and a `visualStyle` of `slab`, `grid`, or `custom`. For `custom`, include a nonempty `customComponent` key for a renderer.          |

## Connections and containment

A concrete fixture can declare `parameterTensors` as a list of numeric shapes with labels and an optional `shell` key. Use `[]` for a scalar tensor shape. The schematic Inspector uses symbolic scaling relationships for trainable tensors. Saved certificates and prototypes are stored state.

- **Skip connection.** In the fixture, `lateral.inputs` includes local `bridge`, `kernel`, and `kernel-2` skips, plus the final K output from the other two columns.
- **Recurrent state.** Use `{"from":"kernel","to":"kernel","label":"Previous latent state"}` in `stateLinks` for a value carried across iterations. The DAG only covers within-step dependencies declared in `inputs`.
- **Nested group.** The fixture’s `kernel` belongs to `microcolumn`, which belongs to `column`. The two groups’ optional `children` lists mirror those memberships. Containment has its own cycle check.

## Column bank and support examples

The order of `columnBank.columns` defines the physical indices. Each entry has a group node `id` and a `role` of `shared`, `adaptive`, or `reserve`. A support entry has an `id`, `label`, and `nonshared` list of physical column IDs. The list must contain exactly `nonsharedCount` distinct adaptive or reserve columns. The visualizer adds all shared columns to the support. `defaultSupportId` must reference a declared support.

In the schematic, the left rail shows the physical bank and the 3D view highlights its current example support. Each lateral sum has 19 final-K inputs. The overview draws the edges incident to the selected column, including links from outside support. The graph retains all 380. The focused view shows local skips, four feature-pool inputs, and the two recurrent K state links.

The support router compares the input’s routing representation with the prototypes for saved supports. The encoder, distance rule, and prototype count depend on the configuration. The teacher’s committed training support is represented as a cross-boundary state link.

Regenerate the schematic from the shared topology with `npm run graph:generate`. Use `npm run graph:generate:split-mnist` for the concrete fixture.

## Microcolumn cutaways

Use the custom visual keys `microcolumn-bridge`, `microcolumn-kernel`, and `microcolumn-lateral` with node types `bridge`, `kernel`, and `lateral`. Set `params.kernelWidth` and the three `params.tierWidths` as either all positive integers or all dimension names. For numeric widths, their sum must match the last output dimension. For symbolic widths, the last output dimension must be a name representing that sum.

The cutaway addresses shells by `kernel`, `tier1`, `tier2`, and `tier3`. Symbolic shells display selectable representative neurons. The markers illustrate the computation and their internal selection indexes carry no model channel counts. Expanding a microcolumn changes its layout footprint and preserves its node and edge IDs.

## Dimension symbols

| Symbol                          | Meaning                                             |
| ------------------------------- | --------------------------------------------------- |
| `T`, `D_in`                     | Tokens per sample, features per input token         |
| `d_kernel`, `d_1`, `d_2`, `d_3` | Neurons in each shell                               |
| `D_col`                         | Sum of the shell widths per token                   |
| `D_feat`, `C`                   | Pooled column features, output classes              |
| `D_route`, `P`                  | Routing feature width, prototypes per saved support |
| `D_ctx`, `D_hidden`             | Composer context width, attention scorer width      |

For a B shell with width `d_s`, incoming weights scale as `D_in × d_s`; bias and log precision each scale with `d_s`. A K shell can also use `d_s × d_s` shell-local recurrent weights.

The loader reports malformed JSON and invalid graph structure inside the workspace. For example, a bad dependency on the `output` node reports its path in `nodes` with the message `Unknown input node "missing"`. For a forward cycle, the message includes the node IDs in cycle order. The graph must have at least one input and one output.

## Computational graph projection

React Flow cards use the graph's authored node IDs for selection. The node's containing group can represent it when folded. The bank's role frames and the four shell branches are visual subflows. Shell IDs are local to their authored microcolumn, so shell selection still reaches the same node and shell in the 3D scene and Inspector.

A connection can summarize several dependencies when they share visible endpoints and connection kind. Each bundle retains its original source and target IDs and the index in the target's ordered inputs or in `stateLinks`. For example, Column 02's lateral input represents the 19 other columns' K₂ outputs, and its L merge has three local skip inputs from B, K₁, and K₂. The Network view bundles the bank’s lateral traffic during inference playback and can focus it on the selected column. The schematic retains all 380 physical lateral edges.

ELK orders the forward graph from top to bottom. Recurrent and training state links are rendered as overlays, along with the Network lateral bundles. The prior-state loops displayed inside K₁ and K₂ are four shell views of the authored recurrent link.
