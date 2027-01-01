# AGInt

AGInt is a local AI hub for one machine. A decision kernel classifies each request. PrismML Bonsai 2 writes the reply on an NVIDIA GPU. AGInt then compiles one answer in code. Chat, settings, and device pairing stay on the same hub.

This repository is the program. It is not a tutorial.

![AGInt hub chat screen with the conversation list and message box](docs/hub.png)

## Features

- Local chat on the AGInt hub at `http://127.0.0.1:8080/#chat`
- Typed routing: classify, chat, code, vision, tools, and long reasoning
- Decision kernel on CPU so the GPU stays on Bonsai 2
- Optional hosted classifier when you set a key
- Tool loop with file writers for spreadsheets, CSV, PDF, and text
- Hub LAN with TLS, device pairing, and mDNS at `https://agint.local`
- Settings UI for ports, context, autostart, and browser home
- Optional Home Assistant dashboard on `#home`
- Optional Tauri floating shell on Windows
- Agent skills for install, routing, hub UI, and mobile UI

## Requirements

- NVIDIA GPU and a working `nvidia-smi`
- Git
- About 12 GB of free disk
- Python 3.10, 3.11, or 3.12 for the decision kernel
- Node 22.12 or later, or Node 20.19 or later

Node 21 does not work. Vite 8 and oxlint need Node `^20.19.0` or `>=22.12.0`. The TypeScript scripts also need a current Node 22 build.

A CUDA toolkit is required only if you compile llama.cpp yourself.

## Install and run

Clone the repository, then run setup and deploy from the checkout.

Windows PowerShell:

```powershell
cd $env:USERPROFILE\Developer
git clone https://github.com/Springerstine/AGInt.git AGInt
cd AGInt
./setup
./deploy
```

Linux or WSL:

```bash
chmod +x setup deploy scripts/*.sh
cd ~/Developer/AGInt
./setup
./deploy
```

`./setup` reads the GPU, VRAM, RAM, disk, Node, Git, and Python. It writes `.env`. It downloads only what is missing: CUDA llama-server, PTQ1_0 weights, and the decision kernel (`pip install laya` and `convaiinnovations/laya` on CPU).

`./deploy` starts:

| Port | Service |
| --- | --- |
| `:8080` | AGInt hub. This is the product UI. |
| `:18081` | Decision kernel on CPU |
| `:18080` | Bonsai llama-server. Internal only. |

Open [http://127.0.0.1:8080/#chat](http://127.0.0.1:8080/#chat). Claim ownership once on the host. Invite phones from Settings, then Devices. Turn on Hub LAN for `https://agint.local`.

Change ports and other knobs with `./settings`.

On Windows Command Prompt, do not paste bash lines such as `BONSAI_SKIP_GGUF=1 ./setup.sh`. Setup for the vendor runtime uses `setup.ps1` inside `AGInt\bonsai-2`.

## Optional console build

The hub is the product UI. You can also build the Vite console:

```bash
npm ci
npm run build
npm run dev
```

`npm run dev` serves a docs and development mirror on `http://127.0.0.1:43173`.

Local checks:

```bash
npm ci
npm run lint
npm run build
npm run handoff:selftest
npm run eval
```

## How the parts fit

| Piece | Role |
| --- | --- |
| AGInt | Orchestrator. It asks the decision kernel, dispatches Bonsai 2, and compiles one reply. |
| Decision kernel | System 1 classifier on CPU `:18081`. Apache 2.0. See [NOTICE](NOTICE). |
| Bonsai `--agent` | Generation harness. Tool loop around Bonsai 2. |

Bonsai 2 is a ternary GGUF reasoner. It fits a 16 GB RTX 4080 Super. It does not run on stock llama.cpp, Ollama, or vLLM.

The llama.cpp page on `:18080` is Bonsai only. Use the hub on `:8080` for product chat.

## Safety on the LAN

Bonsai and the decision kernel listen on `127.0.0.1`. Hub LAN binds the front door for private RFC1918 clients with device pairing. Do not port-forward the hub on your router.

## Optional hosted classifier

Copy `.env.example` to `.env` if you want the optional hosted path. Set `HOSTED_CLASSIFIER_API_KEY` and `CLASSIFIER_BACKEND=hosted`. Without a key, `./deploy` uses the local decision kernel when `.venv-kernel` is present.

## Skills

```text
skills/run-bonsai2/SKILL.md
skills/kernel-bonsai-handoff/SKILL.md
skills/mobile-ui-agent/SKILL.md
skills/agint-loop-discover/SKILL.md
skills/agint-hub-ui/SKILL.md
skills/agint-ui-ux/SKILL.md
```

Operator notes: [docs/WALKTHROUGH.md](docs/WALKTHROUGH.md). Source list: [docs/SOURCES.md](docs/SOURCES.md). Third-party attribution: [NOTICE](NOTICE).

## Roadmap

Future Meldilorn backend plan: [docs/integration/README.md](docs/integration/README.md).

## What this repository does not include

This repository does not vendor model weights or the llama.cpp fork. `install-4080-super.sh` clones [PrismML-Eng/Bonsai-demo](https://github.com/PrismML-Eng/Bonsai-demo) into `AGInt/bonsai-2` and downloads public Hugging Face files.

## License

Copyright 2026-2027 Zachary Springer.

Licensed under the Apache License, Version 2.0. See [LICENSE](LICENSE).
