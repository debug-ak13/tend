# Phase 6: GPU evaluation

## Hardware: no NVIDIA GPU

| Item                                                 | Observed                                                                                                 |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| GPU                                                  | AMD Radeon(TM) Graphics (integrated), driver 31.0.14046.0 (`Win32_VideoController`)                      |
| CPU                                                  | AMD Ryzen 7 5700G                                                                                        |
| Memory                                               | 63.4 GB                                                                                                  |
| `nvidia-smi`                                         | not present                                                                                              |
| `docker run --rm --gpus all ollama/ollama --version` | fails: `nvidia-container-cli: initialization error: WSL environment detected but no adapters were found` |

The evaluation script uses Ollama with NVIDIA's container runtime. There is no compatible GPU,
so **no GPU result exists**, and none is reported.

Re-checked at 13:36 +02:00 the same day: `Get-Command nvidia-smi` finds nothing and
`C:\Windows\System32\nvidia-smi.exe` does not exist; `Win32_VideoController` lists only the AMD
Radeon; `docker info` still lists an `nvidia` runtime. `bash scripts/eval-gpu.sh` again exited 2
with "Docker could not give the container a GPU (error above). This needs an NVIDIA GPU." and
left no container. Docker did create the empty `tend-eval-ollama` volume, which the script keeps
on purpose for model downloads; it held nothing and was removed by hand. **X3 is not applicable on this machine**: it needs an NVIDIA GPU, and none was
bought, rented or emulated.

## What was verified instead

- **CPU evaluation:** the full 13-case evaluation of `qwen2.5:7b-instruct` ran on this CPU on
  2026-12-11 ([EVALUATION.md](../../EVALUATION.md), run 4): category 13/13, language 13/13,
  duplicates found 1 of 4.
- **The script itself** (`scripts/eval-gpu.sh`):
  - `bash -n`: syntax OK.
  - `shellcheck` (Docker image `koalaman/shellcheck:stable`): one warning, SC1007, an empty
    assignment written as `TEND_LLM_API_KEY= \`. **Fixed** (`TEND_LLM_API_KEY='' \`); shellcheck
    now exits 0.
  - Run on this machine: Docker Desktop lists an `nvidia` runtime even without an NVIDIA GPU,
    so the script's first check passed, then `docker run --gpus all` failed and left a stopped
    container behind. **Fixed:** the script now removes the container and exits with code 2 and
    "Docker could not give the container a GPU (error above). This needs an NVIDIA GPU." Re-run:
    exit 2 with that message, no container left. The container and empty volume from the first
    attempt were removed.
  - The script's guard against CPU results presented as GPU results was read, not run: after
    loading the model it stops with exit 3 if Ollama reports `size_vram` 0.

## Procedure on a GPU machine

Needs an NVIDIA GPU. The model took 5.1 GB when Ollama loaded it on this CPU, so a GPU with
8 GB should be enough (an estimate, not tested), Docker
with the NVIDIA Container Toolkit, Node 22 and `npm ci`.

```sh
scripts/eval-gpu.sh                      # qwen2.5:7b-instruct by default
```

It prints the GPU name and memory (`nvidia-smi` in the container) and the model's GPU memory,
then runs `npm run eval`; results go to `eval/results/`. Record the GPU, total time and the
per-case table in EVALUATION.md as run 5. Run it twice to check the results repeat. Tend asks for temperature 0.2
(`providers.ts`), so small differences between runs are possible; compare categories and
languages case by case. Afterwards:
`docker rm -f tend-eval-ollama`.
