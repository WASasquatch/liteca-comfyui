# LiteCa Feature Cache for ComfyUI

Faster sampling for MiniMax H3, Qwen-Image, FLUX.1, FLUX.2, HunyuanVideo and Wan. Some steps run
through the whole transformer; the rest are rebuilt from low-rank feature caches of those steps,
re-weighted against the model's own output at every full step. It is a ComfyUI port of
[LiteCa](https://github.com/samynhn/LiteCa) (arXiv [2612.06318](https://arxiv.org/abs/2612.06318)),
built on ComfyUI's own sampler wrappers and block patches, with no monkeypatching.


| 389.56s @ 50 Steps (Spark Only) | 189.2s @ 50 Steps (Spark + LiteCa) |
| :---: | :---: |
| https://github.com/user-attachments/assets/cf50fdc1-1f92-4897-a3f3-da332c91ba03 | https://github.com/user-attachments/assets/8863d955-da35-44ee-a916-353920ffefb6 |


## Install

Clone into `ComfyUI/custom_nodes` and restart ComfyUI:

```sh
cd ComfyUI/custom_nodes
git clone https://github.com/WASasquatch/liteca-comfyui
```

There are no dependencies beyond ComfyUI.

## Use

Put **LiteCa Feature Cache** (under `sampling/LiteCa`) between the model and the sampler, after
every LoRA loader and every node that patches the model's blocks. Pick a `speed` and sample.

| `speed` | Full steps | 8 steps | 12 steps | 20 steps | 50 steps |
|---|---|---|---|---|---|
| `quality` | The first 15% and the last, then 1 cached step at a time, 2 at 50 steps | `■■□■□■□■` 1.60x | `■■□■□■□■□■□■` 1.71x | 1.67x | 2.27x |
| `balanced` | As `quality` under 20 steps, then up to 2 cached steps in a row, 3 at 50 steps | `■■□■□■□■` 1.60x | `■■□■□■□■□■□■` 1.71x | 2.22x | 2.63x |
| `fast` | As `quality` under 20 steps, then up to 3 cached steps in a row, 5 at 50 steps | `■■□■□■□■` 1.60x | `■■□■□■□■□■□■` 1.71x | 2.50x | 3.33x |
| `custom` | The warm-up and refresh interval set on the node | | | | |

`start_percent` (default `0.15`) and `end_percent` (default `1.0`) set where the cached steps may
fall: every step before `start_percent` and after `end_percent` runs in full, and the speed plans its
cached steps between them. `end_percent` `0.7` keeps the final 30% full, where fine detail and speech
form; it also applies under `custom`.

■ is a step run in full and □ a step from the cache. The figure is how many fewer transformer
passes the run makes, shown for a model with forecast order 1 (MiniMax H3, HunyuanVideo, Wan);
order 2 (Qwen-Image, FLUX) holds one more warm-up step on short runs. The speeds take each model's
published rank and forecast order.

### Measured

MiniMax H3 at 1344x768, 124 frames, on an RTX 4090. Whole prompt time, decoding included; 8 and
12 steps with an 8-step turbo LoRA, 20 and 50 steps without.

| Steps | LiteCa off | `quality` | `balanced` | `fast` |
|---|---|---|---|---|
| 8 | 108 s | 67 s | 67 s | 67 s |
| 12 | 136 s | 92 s | 92 s | 92 s |
| 20 | 228 s | 143 s | 107 s | 96 s |
| 50 | 518 s | 241 s | 213 s | 172 s |

`custom` shows six more values, set to the paper's MiniMax H3 values:

| Value | What it sets | Published for 50 steps |
|---|---|---|
| `gate_rank` | Feature caches kept beside the residual cache; 0 is plain residual caching | H3 3, others 1 |
| `warmup_steps` | Leading steps that all run in full | H3 and Wan 8, Qwen-Image and HunyuanVideo 5, FLUX 3 |
| `refresh_interval` | Steps from one full step to the next after the warm-up | H3, HunyuanVideo and Wan 5, Qwen-Image and FLUX 6 |
| `max_order` | Highest derivative the forecast uses | H3, HunyuanVideo and Wan 1, Qwen-Image and FLUX 2 |
| `forecast` | `taylor` (TaylorSeer), `hermite` (HiCache), `ema` or `reuse` | `taylor` |
| `correction` | `ttc` re-weights the caches at every full step; `fixed` keeps every weight at 1 | `ttc` |

The last step always runs in full, whatever the speed.

### Advanced inputs

| Input | What it sets |
|---|---|
| `anchor_steps` | The full steps as a list counting from 0, such as `0, 1, 4, 8, 11`. Replaces the speed's plan |
| `schedule`, `threshold` | `fixed` follows the speed. `cg-taylor`, `dicache`, `rcs`, `seacache` and, on FLUX.1, `teacache` watch the first block each step and run a full step once it has drifted by `threshold` (0 takes each one's own) |
| `cache_device` | `system memory` keeps the cached steps in RAM and brings them to the card a chunk at a time, leaving the card to the model's weights. `pinned memory` does the same in page-locked RAM, within ComfyUI's pinned-memory budget, and reads them back faster. `gpu` keeps them on the card, for cards with room to spare |
| `capture_device` | `gpu` adds up a full step's feature caches on the card. `system memory` adds them up in RAM while the card runs on, for cards with no room for them; full steps that record caches run slower. Needs `cache_device` set to `system memory` or `pinned memory` |
| `cache_precision` | `model` keeps the caches in the model's number format; `float32` doubles their memory; `int8` halves it, read back with one scale per token |
| `rank_policy`, `rank_tolerance`, `rank_scope`, `basis_scope`, `stream_ranks`, `ridge`, `bound_low`, `bound_high`, `fit_min_gap`, `ema_alpha` | The paper's rank selection and correction fit. Each input's tooltip states its values |

## What it shows

The node's panel shows the last run: how many steps ran in full, the step map, the cache's size,
the correction weights, and how far the cached features sit from the model's own output. The
console prints the step map when sampling starts, and a warning when a run leaves no step to cache.

## Works with

- Any sampler and scheduler. On samplers that add fresh noise each step (er_sde, lcm, ancestral, SDE), a speed caches from 45% of the run, the forecast goes no higher than order 1, and each cached step is a deterministic Euler step while the full steps run the chosen sampler. The panel names the change.
- LoRAs, quantised models (fp8, int8) and ComfyUI's dynamic VRAM.
- Attention patches such as Block Sparse Attention, placed before LiteCa.
- One LiteCa node per model. [WAS Node Suite](https://github.com/WASasquatch/was-node-suite-comfyui)
  carries the same node; a model holding one refuses the other.

## Example

[`example_workflows/liteca_qwen_image.json`](example_workflows/liteca_qwen_image.json) samples one
Qwen-Image prompt twice on the same seed, 50 steps in full and with LiteCa at `balanced`. Its
model files link to Comfy-Org's Qwen-Image repository.

## Troubleshooting

| What happens | What to do |
|---|---|
| "leave no step to cache" in the console | The run is too short for the `custom` warm-up and interval. Pick a speed, or lower `warmup_steps` |
| An error naming a node that patches the blocks | Move LiteCa Feature Cache after that node |
| "This model already has a LiteCa cache" | Keep one LiteCa node on the model |
| Fewer cached steps than the speed's table on er_sde or an ancestral or SDE sampler | Those samplers cache from 45% of the run. For the speed's full plan, sample with euler, res_multistep or another sampler that adds no noise |

## Credits

LiteCa is by Mian-Heng Shan, Cheng-De Fan, Cheng-Yu Yang, Cheng-Kuan Lin, Yu-Chee Tseng and
Yu-Lun Liu. [`NOTICE.md`](NOTICE.md) lists what was taken from their code and what was changed.

## Licence

Apache-2.0, in [`LICENSE`](LICENSE).
