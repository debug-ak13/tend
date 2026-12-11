#!/usr/bin/env sh
# SPDX-License-Identifier: MPL-2.0
#
# Run Tend's model evaluation against Ollama on an NVIDIA GPU.
#
#   scripts/eval-gpu.sh [model]        # default qwen2.5:7b-instruct
#
# Needs Docker with the NVIDIA Container Toolkit, and Node 22 with `npm ci` already run.
# Results go to eval/results/, like `npm run eval`. Stop the container afterwards with
# `docker rm -f tend-eval-ollama`; the model download stays in the `tend-eval-ollama` volume.

set -eu
MODEL="${1:-qwen2.5:7b-instruct}"
PORT=11435
NAME=tend-eval-ollama

if ! docker info --format '{{json .Runtimes}}' | grep -q nvidia; then
  echo "Docker has no NVIDIA runtime. Install the NVIDIA Container Toolkit first." >&2
  exit 2
fi

docker rm -f "$NAME" >/dev/null 2>&1 || true
# Docker Desktop lists the nvidia runtime even on machines without an NVIDIA GPU, so the
# check above is not enough: starting the container is the real test.
if ! docker run -d --name "$NAME" --gpus all -p "127.0.0.1:$PORT:11434" \
  -v tend-eval-ollama:/root/.ollama ollama/ollama >/dev/null; then
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  echo "Docker could not give the container a GPU (error above). This needs an NVIDIA GPU." >&2
  exit 2
fi
echo "Waiting for Ollama on port $PORT..."
until curl -fs "http://127.0.0.1:$PORT/api/tags" >/dev/null; do sleep 1; done

echo "Pulling $MODEL (once per volume)..."
docker exec "$NAME" ollama pull "$MODEL"

# Load the model and check that it sits in GPU memory, so the result is a real GPU run.
curl -fs "http://127.0.0.1:$PORT/api/generate" \
  -d "{\"model\":\"$MODEL\",\"prompt\":\"ok\",\"stream\":false}" >/dev/null
VRAM=$(curl -fs "http://127.0.0.1:$PORT/api/ps" | node -e \
  'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const m=JSON.parse(s).models??[];console.log(m.reduce((n,x)=>n+(x.size_vram||0),0))})')
if [ "$VRAM" = "0" ]; then
  echo "Ollama loaded $MODEL but not on the GPU (size_vram 0). Not running the evaluation." >&2
  exit 3
fi
echo "Model in GPU memory: $VRAM bytes"
docker exec "$NAME" nvidia-smi --query-gpu=name,memory.total --format=csv,noheader || true

TEND_LLM_PROVIDER=openai-compatible \
TEND_LLM_BASE_URL="http://127.0.0.1:$PORT/v1" \
TEND_LLM_MODEL="$MODEL" \
TEND_LLM_API_KEY='' \
  npm run eval
