export const LINKS = {
  demo: "https://github.com/PrismML-Eng/Bonsai-demo",
  agentsMd: "https://github.com/PrismML-Eng/Bonsai-demo/blob/main/AGENTS.md",
  fork: "https://github.com/PrismML-Eng/llama.cpp",
  releases: "https://github.com/PrismML-Eng/llama.cpp/releases/latest",
  gguf: "https://huggingface.co/prism-ml/Ternary-Bonsai-2-27B-gguf",
  docs: "https://docs.prismml.com/bonsai-2-27b",
  quickstart: "https://docs.prismml.com/get-started/quickstart",
  llamacpp: "https://docs.prismml.com/run/llamacpp",
  server: "https://docs.prismml.com/run/server",
  formats: "https://docs.prismml.com/download/formats",
  troubleshooting: "https://docs.prismml.com/resources/troubleshooting",
  whitepaper: "https://prismml.com",
  kernel: "https://huggingface.co/convaiinnovations/laya",
  kernelGithub: "https://github.com/NandhaKishorM/laya",
  solPi: "https://arxiv.org/abs/2609.20519",
  solPiCode: "https://github.com/NVlabs/SoL-Pi",
  solPiPage: "https://nvlabs.github.io/SoL-Pi/",
} as const

export const FILES = {
  pq2: "Ternary-Bonsai-2-27B-PQ2_0.gguf",
  ptq1: "Ternary-Bonsai-2-27B-PTQ1_0.gguf",
  mmproj: "Ternary-Bonsai-2-27B-mmproj-Q8_0.gguf",
  repo: "prism-ml/Ternary-Bonsai-2-27B-gguf",
} as const

export const PACKINGS = {
  PTQ1_0: {
    id: "PTQ1_0" as const,
    label: "PTQ1_0",
    file: FILES.ptq1,
    gb: 5.95,
    bpw: 1.75,
    why: "Dense trit packing. Fastest decode on Ada GPUs, including the 4080 Super, and the smallest resident footprint.",
    adaDecodeWin: true,
  },
  PQ2_0: {
    id: "PQ2_0" as const,
    label: "PQ2_0",
    file: FILES.pq2,
    gb: 7.21,
    bpw: 2.13,
    why: "2-bit slots that unpack cheaply. Faster prompt processing on every GPU. This is what the official demo downloads.",
    adaDecodeWin: false,
  },
}

export type SkillCard = {
  name: string
  repo: string
  url: string
  takeaway: string
}

export const GITHUB_SKILLS: SkillCard[] = [
  {
    name: "huggingface-local-models",
    repo: "huggingface/skills",
    url: "https://github.com/huggingface/skills/blob/main/skills/huggingface-local-models/SKILL.md",
    takeaway:
      "Treat Hub filenames as source of truth. Confirm exact .gguf paths via the tree API. Never invent quant labels.",
  },
  {
    name: "run-llms",
    repo: "av/harbor",
    url: "https://github.com/av/harbor/blob/main/skills/run-llms/SKILL.md",
    takeaway:
      "Start with a backend decision tree. Ollama is easiest for ordinary GGUFs, llama.cpp for direct serving, vLLM for dense HF weights. Bonsai 2 is none of those defaults.",
  },
  {
    name: "llama-cpp",
    repo: "NousResearch/hermes-agent",
    url: "https://github.com/NousResearch/hermes-agent/blob/main/skills/mlops/inference/llama-cpp/SKILL.md",
    takeaway:
      "URL-first Hub discovery, then llama-server. Useful for ordinary GGUFs. Do not point stock llama-server at Bonsai 2.",
  },
  {
    name: "llama-cpp",
    repo: "joecastelino/jay-skill-pack",
    url: "https://github.com/joecastelino/jay-skill-pack/blob/main/skills/mlops/inference/llama-cpp/SKILL.md",
    takeaway:
      "Offload every layer that fits (-ngl 99). Size context to VRAM. Flash attention on. Q4_K_M is the usual default — not for this model.",
  },
  {
    name: "local-llm-deployment",
    repo: "tangzheng202202/hermes-skills",
    url: "https://github.com/tangzheng202202/hermes-skills/blob/main/03-mlops/mlops/local-llm-deployment/SKILL.md",
    takeaway:
      "Detect GPU/VRAM first, then pick size and runtime. Generate a deployment script instead of improvising flags.",
  },
  {
    name: "AGENTS.md",
    repo: "PrismML-Eng/Bonsai-demo",
    url: "https://github.com/PrismML-Eng/Bonsai-demo/blob/main/AGENTS.md",
    takeaway:
      "The vendor agent guide. Hardware knobs, thinking budgets, KV4, speculative decoding, and the stock-binary gibberish warning.",
  },
  {
    name: "cursor-setup",
    repo: "addyosmani/agent-skills",
    url: "https://github.com/addyosmani/agent-skills/blob/HEAD/docs/cursor-setup.md",
    takeaway:
      "Put workflows in .cursor/skills/<name>/SKILL.md with YAML name + description. Keep always-on rules thin.",
  },
]

/** iOS / mobile UI packs from https://x.com/jaimintf/status/2101017883870667052 */
export const MOBILE_UI_SKILLS: SkillCard[] = [
  {
    name: "expo-overview (+ leaf skills)",
    repo: "expo/skills",
    url: "https://github.com/expo/skills",
    takeaway:
      "Best practices router: confirm Expo/EAS, map the goal to a leaf skill, prefer @expo/ui natives before rebuilding controls.",
  },
  {
    name: "appllama-app-design-skill",
    repo: "Appllama/appllama-skills",
    url: "https://github.com/Appllama/appllama-skills",
    takeaway:
      "App design bar: study top-grossing screens first, semantic colors, anti-slop, navigation grammar, simulator-verified motion.",
  },
  {
    name: "animate-expo",
    repo: "emilkowalski/skills",
    url: "https://github.com/emilkowalski/skills",
    takeaway:
      "Animations: frequency gate first, UI-thread Reanimated, springs for gestures, tabs never slide.",
  },
  {
    name: "react-native-skills",
    repo: "vercel-labs/agent-skills",
    url: "https://github.com/vercel-labs/agent-skills/tree/main/skills/react-native-skills",
    takeaway:
      "Performance: FlashList, memoized items, transform/opacity only, native stack/tabs, expo-image.",
  },
  {
    name: "swiftui-pro",
    repo: "twostraws/SwiftUI-Agent-Skill",
    url: "https://github.com/twostraws/SwiftUI-Agent-Skill",
    takeaway:
      "SwiftUI: modern APIs, accessibility, genuine findings only — not Expo. Use when the stack is Xcode/SwiftUI.",
  },
]
