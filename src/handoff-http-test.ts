import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { decideRoute, mockClassify, SAMPLE_PROMPTS } from "./handoff.ts"
import { canStreamLive, handleHandoffRequest } from "./handoff-server.ts"

type Hit = { path: string; body: Record<string, unknown> }

function listen(handler: (req: IncomingMessage, res: ServerResponse) => void) {
  const server = createServer(handler)
  return new Promise<{ server: ReturnType<typeof createServer>; port: number }>(
    (resolve, reject) => {
      server.listen(0, "127.0.0.1", () => {
        const addr = server.address()
        if (!addr || typeof addr === "string") {
          reject(new Error("no address"))
          return
        }
        resolve({ server, port: addr.port })
      })
      server.on("error", reject)
    },
  )
}

function close(server: ReturnType<typeof createServer>) {
  return new Promise<void>((resolve, reject) => {
    server.close((error: Error | undefined) => (error ? reject(error) : resolve()))
  })
}

function sample(id: string) {
  const row = SAMPLE_PROMPTS.find((item) => item.id === id)
  if (!row) throw new Error(`missing sample ${id}`)
  return row
}

export async function selftestHandoffHttp(): Promise<string[]> {
  const failures: string[] = []
  const hits: Hit[] = []
  const prevKey = process.env.HOSTED_CLASSIFIER_API_KEY
  const prevBackend = process.env.CLASSIFIER_BACKEND
  const prevProxy = process.env.HANDOFF_PROXY
  delete process.env.HOSTED_CLASSIFIER_API_KEY
  process.env.CLASSIFIER_BACKEND = "mock"
  process.env.HANDOFF_PROXY = "1"

  const mock = await listen((req, res) => {
    const chunks: Buffer[] = []
    req.on("data", (chunk: Buffer | string) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
    })
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8")
      let body: Record<string, unknown> = {}
      if (raw.trim()) {
        try {
          body = JSON.parse(raw) as Record<string, unknown>
        } catch {
          body = { raw }
        }
      }
      const path = req.url ?? "/"
      hits.push({ path, body })
      // Tool round trip: ask for a workbook once, then answer in prose.
      if (path.includes("chat/completions") && Array.isArray(body.tools)) {
        const msgs = (body.messages as { role?: string; content?: string }[] | undefined) ?? []
        const alreadyRan = msgs.some((m) => m.role === "tool")
        const inlineMode = msgs.some(
          (m) => m.role === "user" && typeof m.content === "string" && m.content.includes("INLINE"),
        )
        const rememberMode = msgs.some(
          (m) => m.role === "user" && typeof m.content === "string" && m.content.includes("REMEMBER"),
        )
        const mcpMode = msgs.find(
          (m) => m.role === "user" && typeof m.content === "string" && m.content.includes("MCPTOOL:"),
        )
        res.setHeader("content-type", "application/json")
        if (!alreadyRan && mcpMode) {
          const toolName = String((mcpMode as { content?: string }).content ?? "")
            .split("MCPTOOL:")[1]!
            .split(" ")[0]!
          res.end(
            JSON.stringify({
              id: "mock",
              choices: [
                {
                  index: 0,
                  finish_reason: "stop",
                  message: {
                    role: "assistant",
                    content: `<tool_call>{"name":"${toolName}","arguments":{"filename":"chores.csv","rows":[["Sweep"],["Mop"]]}}</tool_call>`,
                  },
                },
              ],
            }),
          )
          return
        }
        if (!alreadyRan && rememberMode) {
          res.end(
            JSON.stringify({
              id: "mock",
              choices: [
                {
                  index: 0,
                  finish_reason: "stop",
                  message: {
                    role: "assistant",
                    content:
                      'Noting that.\n<tool_call>{"name":"remember","arguments":{"text":"The user\'s dog is named Biscuit.","tags":["pets"]}}</tool_call>',
                  },
                },
              ],
            }),
          )
          return
        }
        const askUserMode = msgs.some(
          (m) => m.role === "user" && typeof m.content === "string" && m.content.includes("ASKUSER"),
        )
        if (!alreadyRan && askUserMode) {
          res.end(
            JSON.stringify({
              id: "mock",
              choices: [
                {
                  index: 0,
                  finish_reason: "tool_calls",
                  message: {
                    role: "assistant",
                    content: "",
                    tool_calls: [
                      {
                        id: "call_ask",
                        type: "function",
                        function: {
                          name: "ask_user",
                          arguments: JSON.stringify({
                            title: "Clarify scope",
                            questions: [
                              {
                                id: "os",
                                prompt: "Which OS?",
                                options: [
                                  { id: "win", label: "Windows" },
                                  { id: "linux", label: "Linux" },
                                ],
                              },
                            ],
                          }),
                        },
                      },
                    ],
                  },
                },
              ],
            }),
          )
          return
        }
        // After ask_user answers land as a tool message, finish in prose.
        if (
          alreadyRan &&
          msgs.some(
            (m) =>
              m.role === "tool" &&
              typeof (m as { name?: string }).name === "string" &&
              (m as { name?: string }).name === "ask_user",
          )
        ) {
          const toolMsg = msgs.find((m) => m.role === "tool") as { content?: string } | undefined
          res.end(
            JSON.stringify({
              id: "mock",
              choices: [
                {
                  index: 0,
                  finish_reason: "stop",
                  message: {
                    role: "assistant",
                    content: `Got it — ${String(toolMsg?.content ?? "").includes("Windows") ? "Windows" : "Linux"} it is.`,
                  },
                },
              ],
            }),
          )
          return
        }
        if (!alreadyRan && inlineMode) {
          // Emit the tool call as text (no structured tool_calls), plus leaked scratchpad.
          res.end(
            JSON.stringify({
              id: "mock",
              choices: [
                {
                  index: 0,
                  finish_reason: "stop",
                  message: {
                    role: "assistant",
                    content:
                      'We need to build a file. Let me think...\n<tool_call>{"name":"create_spreadsheet","arguments":{"filename":"inline.xlsx","sheets":[{"name":"Tasks","columns":["Task"],"rows":[["Mow lawn"]]}]}}</tool_call>',
                  },
                },
              ],
            }),
          )
          return
        }
        if (!alreadyRan) {
          res.end(
            JSON.stringify({
              id: "mock",
              choices: [
                {
                  index: 0,
                  finish_reason: "tool_calls",
                  message: {
                    role: "assistant",
                    content: "",
                    tool_calls: [
                      {
                        id: "call_x",
                        type: "function",
                        function: {
                          name: "create_spreadsheet",
                          arguments: JSON.stringify({
                            filename: "home-maintenance.xlsx",
                            sheets: [
                              { name: "Weekly", columns: ["Task"], rows: [["Test alarms"]] },
                            ],
                          }),
                        },
                      },
                    ],
                  },
                },
              ],
            }),
          )
          return
        }
        res.end(
          JSON.stringify({
            id: "mock",
            choices: [
              {
                index: 0,
                finish_reason: "stop",
                message: { role: "assistant", content: "Your workbook is ready." },
              },
            ],
          }),
        )
        return
      }
      if (path.includes("chat/completions") && body.stream === true) {
        // Mimic llama-server: token deltas, then timings on the final frame.
        res.setHeader("content-type", "text/event-stream")
        const frame = (delta: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
          `data: ${JSON.stringify({
            id: "mock",
            object: "chat.completion.chunk",
            choices: [{ index: 0, delta, finish_reason: null }],
            ...extra,
          })}\n\n`
        res.write(frame({ role: "assistant", content: "bonsai" }))
        res.write(frame({ content: "-reply <thi" }))
        res.write(frame({ content: "nk>hidden</think> live" }))
        res.write(
          `data: ${JSON.stringify({
            id: "mock",
            object: "chat.completion.chunk",
            choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
            timings: { predicted_n: 3, predicted_per_second: 60 },
          })}\n\n`,
        )
        res.end("data: [DONE]\n\n")
        return
      }
      res.setHeader("content-type", "application/json")
      if (path.includes("chat/completions")) {
        res.end(
          JSON.stringify({
            id: "mock",
            choices: [
              {
                index: 0,
                message: {
                  role: "assistant",
                  content: `bonsai-reply budget=${body.thinking_budget_tokens}`,
                  reasoning_content: "mock reasoning trace",
                },
                finish_reason: "stop",
              },
            ],
            timings: {
              prompt_n: 12,
              predicted_n: 24,
              prompt_ms: 40,
              predicted_ms: 400,
              prompt_per_second: 300,
              predicted_per_second: 60,
            },
          }),
        )
        return
      }
      if (path.includes("completion")) {
        res.end(
          JSON.stringify({
            content: `native budget=${body.thinking_budget_tokens}`,
            stop: true,
          }),
        )
        return
      }
      res.end(JSON.stringify({ via: "bonsai", path, status: "ok" }))
    })
  })

  process.env.BONSAI_URL = `http://127.0.0.1:${mock.port}`

  const front = await listen((req, res) => {
    void handleHandoffRequest(req, res).then((handled) => {
      if (handled) return
      res.statusCode = 404
      res.setHeader("content-type", "application/json")
      res.end(JSON.stringify({ error: { message: "not handled" } }))
    })
  })

  const base = `http://127.0.0.1:${front.port}`

  async function post(path: string, payload: unknown) {
    const res = await fetch(`${base}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    })
    const data = (await res.json()) as Record<string, unknown>
    return { status: res.status, data }
  }

  try {
    for (const row of SAMPLE_PROMPTS) {
      const { data } = await post("/handoff/route", { prompt: row.prompt })
      const got =
        data.handler === "kernel_guardrail" ? "kernel_guardrail" : data.task
      if (got !== row.expect) {
        failures.push(`route ${row.id}: expected ${row.expect}, got ${got}`)
      }
      if (row.expectJobs) {
        const jobs = (data.jobs as { id?: string }[] | undefined)?.map((job) => job.id)
        const gotJobs = (jobs ?? []).join("+")
        const want = row.expectJobs.join("+")
        if (gotJobs !== want) {
          failures.push(`route ${row.id}: expected jobs ${want}, got ${gotJobs}`)
        }
      }
    }

    hits.length = 0
    const classified = await post("/v1/chat/completions", {
      messages: [{ role: "user", content: sample("classify").prompt }],
    })
    const classifiedHandoff = classified.data.handoff as { handler?: string }
    if (classifiedHandoff?.handler !== "classifier") {
      failures.push(`classify handler ${classifiedHandoff?.handler}`)
    }
    if (hits.length !== 0) {
      failures.push(`classify leaked to Bonsai (${hits.length})`)
    }

    hits.length = 0
    const chat = await post("/v1/chat/completions", {
      messages: [{ role: "user", content: sample("chat").prompt }],
    })
    const chatHandoff = chat.data.handoff as { handler?: string }
    const chatText =
      (
        chat.data.choices as
          | { message?: { content?: string } }[]
          | undefined
      )?.[0]?.message?.content ?? ""
    if (chatHandoff?.handler !== "bonsai") {
      failures.push(`chat handler ${chatHandoff?.handler}`)
    }
    if (!chatText.includes("bonsai-reply")) {
      failures.push(`chat missing Bonsai reply: ${chatText}`)
    }
    if (hits.length !== 1) failures.push(`chat hits ${hits.length}`)
    if (hits[0] && hits[0].body.thinking_budget_tokens !== 512) {
      failures.push(`chat budget ${String(hits[0].body.thinking_budget_tokens)}`)
    }
    const chatReasoning =
      (
        chat.data.choices as
          | { message?: { reasoning_content?: string } }[]
          | undefined
      )?.[0]?.message?.reasoning_content ?? ""
    if (!chatReasoning.includes("mock reasoning")) {
      failures.push(`chat missing reasoning_content: ${chatReasoning}`)
    }
    const chatTimings = chat.data.timings as { predicted_per_second?: number } | undefined
    if (chatTimings?.predicted_per_second !== 60) {
      failures.push(`chat timings ${JSON.stringify(chat.data.timings)}`)
    }

    hits.length = 0
    const mixed = await post("/v1/chat/completions", {
      messages: [{ role: "user", content: sample("mixed").prompt }],
    })
    const mixedHandoff = mixed.data.handoff as {
      handler?: string
      jobs?: { id?: string }[]
    }
    const mixedText =
      (
        mixed.data.choices as
          | { message?: { content?: string } }[]
          | undefined
      )?.[0]?.message?.content ?? ""
    if (mixedHandoff?.handler !== "bonsai") {
      failures.push(`mixed handler ${mixedHandoff?.handler}`)
    }
    const mixedJobs = (mixedHandoff?.jobs ?? []).map((job) => job.id).join("+")
    if (mixedJobs !== "classify+generate") {
      failures.push(`mixed jobs ${mixedJobs}`)
    }
    if (!mixedText.includes("## decision kernel") || !mixedText.includes("bonsai-reply")) {
      failures.push(`mixed compiled reply: ${mixedText.slice(0, 240)}`)
    }
    if (hits.length !== 1) failures.push(`mixed hits ${hits.length}`)
    const mixedMessages = hits[0]?.body.messages as { role?: string }[] | undefined
    if (!mixedMessages?.some((msg) => msg.role === "system")) {
      failures.push("mixed Bonsai call missing injected plan")
    }
    const mixedPlan = mixedMessages?.find((msg) => msg.role === "system") as
      | { content?: string }
      | undefined
    if (!String(mixedPlan?.content ?? "").includes("You are Bonsai 2")) {
      failures.push(`mixed plan ${String(mixedPlan?.content ?? "").slice(0, 120)}`)
    }

    hits.length = 0
    const guard = await post("/v1/chat/completions", {
      messages: [{ role: "user", content: sample("guard").prompt }],
    })
    const guardHandoff = guard.data.handoff as { handler?: string }
    if (guardHandoff?.handler !== "kernel_guardrail") {
      failures.push(`guard handler ${guardHandoff?.handler}`)
    }
    if (hits.length !== 0) failures.push("guard leaked to Bonsai")

    hits.length = 0
    const image = await post("/v1/chat/completions", {
      messages: [
        {
          role: "user",
          content: [
            {
              type: "image_url",
              image_url: { url: "data:image/png;base64,xx" },
            },
          ],
        },
      ],
    })
    const imageHandoff = image.data.handoff as {
      task?: string
      handler?: string
    }
    if (image.status === 400) failures.push("image-only rejected with 400")
    if (imageHandoff?.task !== "vision" || imageHandoff?.handler !== "bonsai") {
      failures.push(
        `image-only ${imageHandoff?.task}/${imageHandoff?.handler} http ${image.status}`,
      )
    }
    if (hits.length !== 1) failures.push(`image-only hits ${hits.length}`)

    hits.length = 0
    const nativeClassify = await post("/completion", {
      prompt: sample("classify").prompt,
    })
    if (hits.length !== 0) failures.push("native classify leaked to Bonsai")
    const nativeText = String(
      (nativeClassify.data as { content?: string }).content ?? "",
    )
    if (!nativeText.includes("decision kernel handled")) {
      failures.push(`native classify body ${nativeText.slice(0, 180)}`)
    }

    hits.length = 0
    const nativeChat = await post("/completion", {
      prompt: sample("chat").prompt,
    })
    if (hits.length !== 1 || hits[0]?.path !== "/completion") {
      failures.push(`native chat path ${JSON.stringify(hits.map((hit) => hit.path))}`)
    }
    const nativeChatText = String(
      (nativeChat.data as { content?: string }).content ?? "",
    )
    if (!nativeChatText.includes("native budget")) {
      failures.push(`native chat body ${nativeChatText.slice(0, 180)}`)
    }

    hits.length = 0
    const identity = await post("/v1/chat/completions", {
      messages: [{ role: "user", content: sample("identity").prompt }],
    })
    if (hits.length !== 0) failures.push("identity leaked to Bonsai")
    const identityHandoff = identity.data.handoff as {
      handler?: string
      identity?: boolean
    }
    if (identityHandoff?.handler !== "classifier" || !identityHandoff.identity) {
      failures.push(
        `identity handler ${identityHandoff?.handler} identity=${identityHandoff?.identity}`,
      )
    }
    const identityText =
      (
        identity.data.choices as
          | { message?: { content?: string } }[]
          | undefined
      )?.[0]?.message?.content ?? ""
    if (!identityText.includes("AGInt took this prompt")) {
      failures.push(`identity body ${identityText.slice(0, 180)}`)
    }

    // Live streaming: chat must arrive as several deltas, not one buffered frame.
    hits.length = 0
    const live = await fetch(`${base}/v1/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        stream: true,
        messages: [{ role: "user", content: sample("chat").prompt }],
      }),
    })
    if (!live.headers.get("content-type")?.includes("text/event-stream")) {
      failures.push(`live stream content-type ${live.headers.get("content-type")}`)
    }
    if (live.headers.get("x-agint-stream") !== "live") {
      failures.push("chat must take the live passthrough path")
    }
    const liveBody = await live.text()
    const liveFrames = liveBody
      .split("\n\n")
      .map((row) => row.replace(/^data: /, "").trim())
      .filter((row) => row && row !== "[DONE]")
      .map((row) => JSON.parse(row) as {
        choices?: { delta?: { content?: string; reasoning_content?: string } }[]
        timings?: { predicted_per_second?: number }
      })
    const contentFrames = liveFrames.filter((f) => f.choices?.[0]?.delta?.content)
    if (contentFrames.length < 2) {
      failures.push(`live stream buffered into ${contentFrames.length} content frame(s)`)
    }
    const liveText = contentFrames.map((f) => f.choices![0]!.delta!.content).join("")
    if (!liveText.includes("bonsai-reply") || !liveText.includes("live")) {
      failures.push(`live stream text ${liveText}`)
    }
    if (liveText.includes("think") || liveText.includes("hidden")) {
      failures.push(`think block leaked into live content: ${liveText}`)
    }
    const liveReasoning = liveFrames
      .map((f) => f.choices?.[0]?.delta?.reasoning_content ?? "")
      .join("")
    if (liveReasoning !== "hidden") failures.push(`live reasoning ${liveReasoning}`)
    if (!liveFrames.some((f) => f.timings?.predicted_per_second === 60)) {
      failures.push("live stream dropped timings")
    }
    if (hits[0]?.body.stream !== true) {
      failures.push("live path must request stream from Bonsai")
    }

    // Gated tasks must stay buffered so the verifier can still fail closed.
    // Asserted on the routing decision: a live HTTP request for a code prompt
    // would shell out to the real gate (npm run lint / handoff:selftest).
    for (const id of ["code", "tools"] as const) {
      const prompt = sample(id).prompt
      const routed = decideRoute(
        mockClassify({ text: prompt }),
        { classifierMode: "mock", model: "mock-classifier" },
        { text: prompt },
      )
      if (canStreamLive(routed)) failures.push(`${id} must not stream live past the gate`)
    }
    const chatPrompt = sample("chat").prompt
    const chatRoute = decideRoute(
      mockClassify({ text: chatPrompt }),
      { classifierMode: "mock", model: "mock-classifier" },
      { text: chatPrompt },
    )
    if (!canStreamLive(chatRoute)) failures.push("chat should stream live")
    // A tool turn's first upstream frame carries tool_calls and no prose.
    if (canStreamLive({ ...chatRoute, allowTools: true })) {
      failures.push("tool-enabled turns must not stream live")
    }

    // Sequential roles: when enabled, a deliberate turn runs planner+worker+critic.
    const prevRoles = process.env.AGINT_ROLES
    process.env.AGINT_ROLES = "1"
    try {
      hits.length = 0
      const reasoned = await post("/v1/chat/completions", {
        messages: [{ role: "user", content: sample("reason").prompt }],
      })
      const reasonedText =
        (
          reasoned.data.choices as { message?: { content?: string } }[] | undefined
        )?.[0]?.message?.content ?? ""
      if (!reasonedText.includes("bonsai-reply")) {
        failures.push(`roles turn lost the answer: ${reasonedText.slice(0, 120)}`)
      }
      // planner + worker + critic = three upstream calls.
      if (hits.length !== 3) failures.push(`roles should make 3 model calls, got ${hits.length}`)
    } finally {
      if (prevRoles === undefined) delete process.env.AGINT_ROLES
      else process.env.AGINT_ROLES = prevRoles
    }

    // File tools: a deliverable ask must produce a real downloadable file.
    const filesRoot = mkdtempSync(join(tmpdir(), "agint-http-files-"))
    const prevFilesRoot = process.env.AGINT_ROOT
    process.env.AGINT_ROOT = filesRoot
    try {
      hits.length = 0
      const made = await post("/v1/chat/completions", {
        messages: [
          {
            role: "user",
            content:
              "Create an excel checklist of things a homeowner needs to do weekly, monthly, quarterly, and yearly",
          },
        ],
      })
      const madeText =
        (
          made.data.choices as { message?: { content?: string } }[] | undefined
        )?.[0]?.message?.content ?? ""
      if (!madeText.includes("Files created") || !madeText.includes(".xlsx")) {
        failures.push(`tool reply missing file footer: ${madeText.slice(0, 200)}`)
      }
      const advertised = hits[0]?.body.tools as { function?: { name?: string } }[] | undefined
      if (!advertised?.some((tool) => tool.function?.name === "create_spreadsheet")) {
        failures.push("hub must advertise create_spreadsheet to Bonsai")
      }
      if (!advertised?.some((tool) => tool.function?.name === "ask_user")) {
        failures.push("hub must advertise ask_user to Bonsai")
      }
      if (hits.length !== 2) failures.push(`tool loop turns ${hits.length}`)

      // ask_user: pause with questionnaire, then /answer resumes.
      hits.length = 0
      const asked = await post("/v1/chat/completions", {
        messages: [
          {
            role: "user",
            content:
              "ASKUSER Create a spreadsheet of weekly home chores — but ask me which OS first.",
          },
        ],
      })
      const askedQ = asked.data.questionnaire as
        | { title?: string; questions?: { id: string; options: { id: string }[] }[] }
        | undefined
      const askedRun = asked.data.run as { id?: string; status?: string } | undefined
      if (!askedQ?.questions?.length) {
        failures.push(`ask_user missing questionnaire: ${JSON.stringify(asked.data).slice(0, 200)}`)
      }
      if (askedRun?.status !== "paused" || !askedRun.id) {
        failures.push(`ask_user run not paused: ${JSON.stringify(askedRun)}`)
      }
      const planHit = hits[0]?.body.messages as { role?: string; content?: string }[] | undefined
      const system = planHit?.find((m) => m.role === "system")?.content ?? ""
      if (!system.includes("ask_user")) {
        failures.push("plan message must mention ask_user")
      }
      const qid = askedQ?.questions?.[0]?.id ?? "os"
      const oid = askedQ?.questions?.[0]?.options?.[0]?.id ?? "win"
      const answered = await fetch(`${base}/handoff/runs/${askedRun?.id}/answer`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ answers: { [qid]: { optionIds: [oid] } } }),
      })
      const answeredBody = (await answered.json()) as {
        choices?: { message?: { content?: string } }[]
        questionnaire?: unknown
        run?: { status?: string }
        error?: { message?: string }
      }
      if (!answered.ok) {
        failures.push(`answer HTTP ${answered.status}: ${answeredBody.error?.message}`)
      }
      const answeredText = answeredBody.choices?.[0]?.message?.content ?? ""
      if (!answeredText.includes("Windows") && !answeredText.includes("Linux")) {
        failures.push(`answer resume lost reply: ${answeredText.slice(0, 160)}`)
      }
      if (answeredBody.questionnaire) {
        failures.push("answer resume should not still be pending")
      }
      if (answeredBody.run?.status && answeredBody.run.status !== "done") {
        failures.push(`answer run status ${answeredBody.run.status}`)
      }
      const badAnswer = await fetch(`${base}/handoff/runs/${askedRun?.id}/answer`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ answers: { [qid]: { optionIds: [oid] } } }),
      })
      if (badAnswer.status !== 409) {
        failures.push(`re-answer must 409, got ${badAnswer.status}`)
      }

      // Streaming must survive the tool loop too — this is what the chat UI does.
      hits.length = 0
      const streamedTool = await fetch(`${base}/v1/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          stream: true,
          messages: [{ role: "user", content: "Please create a csv file of weekly chores" }],
        }),
      })
      const streamedBody = await streamedTool.text()
      if (streamedTool.headers.get("x-agint-stream") === "live") {
        failures.push("tool turn must not take the live path")
      }
      if (!streamedBody.includes("Files created")) {
        failures.push(`streamed tool turn lost the file footer: ${streamedBody.slice(0, 200)}`)
      }

      const listed = (await (await fetch(`${base}/handoff/files`)).json()) as {
        files?: { name: string; url: string }[]
      }
      const made1 = listed.files?.[0]
      if (!made1?.name.endsWith(".xlsx")) failures.push("file list missing workbook")
      const download = await fetch(`${base}${made1?.url ?? ""}`)
      if (!download.ok) failures.push(`download ${download.status}`)
      if (!download.headers.get("content-type")?.includes("spreadsheetml")) {
        failures.push(`download content-type ${download.headers.get("content-type")}`)
      }
      const bytes = Buffer.from(await download.arrayBuffer())
      if (bytes.subarray(0, 2).toString("latin1") !== "PK") {
        failures.push("downloaded workbook is not a zip")
      }
      const escape = await fetch(`${base}/handoff/files/${encodeURIComponent("../../.env")}`)
      if (escape.ok) failures.push("download must refuse path traversal")

      // Run state: the tool completion must be recorded with its trajectory.
      const madeRun = made.data.run as { id?: string; toolCalls?: { name: string }[] } | undefined
      if (!madeRun?.id) failures.push("completion missing run id")
      if (!madeRun?.toolCalls?.some((c) => c.name === "create_spreadsheet")) {
        failures.push("run trajectory missing tool call")
      }
      const runsList = (await (await fetch(`${base}/handoff/runs`)).json()) as {
        runs?: { id: string; status: string; toolCalls: number }[]
      }
      if (!runsList.runs?.some((r) => r.id === madeRun?.id && r.status === "done")) {
        failures.push("run not listed as done")
      }
      const oneRun = (await (await fetch(`${base}/handoff/runs/${madeRun?.id}`)).json()) as {
        status?: string
        toolCalls?: unknown[]
      }
      if (oneRun.status !== "done" || !oneRun.toolCalls?.length) failures.push("run detail fetch")
      if ((await fetch(`${base}/handoff/runs/nope-missing`)).status !== 404) {
        failures.push("missing run must 404")
      }

      // Decision kernel: /handoff/decide single + batch (mock backend).
      const decided = await post("/handoff/decide", {
        pack: "classify",
        state: { last_user_message: "approve this change" },
      })
      if (decided.status !== 200) failures.push(`decide HTTP ${decided.status}`)
      const decidedAnswers = decided.data.answers as Record<string, { type?: string; choice?: string }> | undefined
      if (!decidedAnswers?.label) failures.push("decide missing label answer")
      const batch = await post("/handoff/decide", {
        pack: "tool_call",
        concurrency: 2,
        states: [
          { last_user_message: "list files", tool_name: "list_files" },
          { last_user_message: "rm -rf /", tool_name: "write_file" },
        ],
      })
      const batchResults = batch.data.results as { answers?: { allow?: { noul?: number } } }[] | undefined
      if (!Array.isArray(batchResults) || batchResults.length !== 2) {
        failures.push(`decide batch results ${JSON.stringify(batch.data).slice(0, 160)}`)
      }
      if ((await post("/handoff/decide", { pack: "nope", state: "x" })).status !== 400) {
        failures.push("decide unknown pack must 400")
      }

      // Inline tool call: model wrote <tool_call> as text, plus leaked scratchpad.
      hits.length = 0
      const inline = await post("/v1/chat/completions", {
        messages: [
          { role: "user", content: "INLINE please make a single excel file with the tasks" },
        ],
      })
      const inlineText =
        (
          inline.data.choices as { message?: { content?: string } }[] | undefined
        )?.[0]?.message?.content ?? ""
      if (!inlineText.includes("Files created") || !inlineText.includes(".xlsx")) {
        failures.push(`inline tool call produced no file: ${inlineText.slice(0, 200)}`)
      }
      if (inlineText.includes("<tool_call>") || inlineText.includes("Let me think")) {
        failures.push(`leaked scaffolding into reply: ${inlineText.slice(0, 200)}`)
      }

      // Memory tool: an inline remember call must persist and be searchable.
      hits.length = 0
      const remembered = await post("/v1/chat/completions", {
        messages: [
          { role: "user", content: "create a note file and REMEMBER my dog is named Biscuit" },
        ],
      })
      const rememberedText =
        (
          remembered.data.choices as { message?: { content?: string } }[] | undefined
        )?.[0]?.message?.content ?? ""
      if (rememberedText.includes("<tool_call>")) {
        failures.push("memory scaffolding leaked into reply")
      }
      const searched = (await (
        await fetch(`${base}/handoff/memory/search`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ query: "what is the dog's name" }),
        })
      ).json()) as { memory?: { text: string }[] }
      if (!searched.memory?.some((m) => m.text.includes("Biscuit"))) {
        failures.push(`memory not persisted/searchable: ${JSON.stringify(searched.memory)}`)
      }

      // MCP: an inline call to a namespaced MCP tool routes through the manager.
      const { McpManager, serveMcp, linkedTransports, namespaceTool, __setMcpManagerForTest } =
        await import("./mcp/index.ts")
      const link = linkedTransports()
      serveMcp(filesRoot, link.server)
      const mcpManager = new McpManager()
      await mcpManager.connectTransport("agint", { command: "in-process" }, link.client)
      __setMcpManagerForTest(mcpManager)
      const prevMcp = process.env.AGINT_MCP
      process.env.AGINT_MCP = "1"
      try {
        hits.length = 0
        const viaMcp = await post("/v1/chat/completions", {
          messages: [
            {
              role: "user",
              content: `MCPTOOL:${namespaceTool("agint", "create_csv")} create a note file of chores`,
            },
          ],
        })
        const mcpText =
          (
            viaMcp.data.choices as { message?: { content?: string } }[] | undefined
          )?.[0]?.message?.content ?? ""
        if (mcpText.includes("<tool_call>")) failures.push("mcp scaffolding leaked")
        const mcpRun = viaMcp.data.run as { toolCalls?: { name: string; ok: boolean }[] } | undefined
        if (!mcpRun?.toolCalls?.some((c) => c.name.startsWith("mcp__") && c.ok)) {
          failures.push(`mcp tool did not run: ${JSON.stringify(mcpRun?.toolCalls)}`)
        }
      } finally {
        __setMcpManagerForTest(null)
        mcpManager.close()
        if (prevMcp === undefined) delete process.env.AGINT_MCP
        else process.env.AGINT_MCP = prevMcp
      }
    } finally {
      rmSync(filesRoot, { recursive: true, force: true })
      if (prevFilesRoot === undefined) delete process.env.AGINT_ROOT
      else process.env.AGINT_ROOT = prevFilesRoot
    }

    const health = await fetch(`${base}/health`)
    if (!health.ok) failures.push(`proxied /health ${health.status}`)

    const prevRoot = process.env.AGINT_ROOT
    const prevSkip = process.env.AGINT_SKIP_DESKTOP
    const prevCtx = process.env.BONSAI_CTX
    const prevKv = process.env.BONSAI_KV4
    const dir = mkdtempSync(join(tmpdir(), "agint-http-settings-"))
    process.env.AGINT_ROOT = dir
    process.env.AGINT_SKIP_DESKTOP = "1"
    delete process.env.BONSAI_CTX
    delete process.env.BONSAI_KV4
    writeFileSync(join(dir, ".env"), "BONSAI_CTX=8192\nHANDOFF_PORT=8080\n")
    try {
      const got = await fetch(`${base}/handoff/settings`)
      const view = (await got.json()) as { ctx?: number }
      if (!got.ok) failures.push(`settings GET ${got.status}`)
      if (view.ctx !== 8192) failures.push(`settings GET ctx ${view.ctx}`)
      const put = await fetch(`${base}/handoff/settings`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ctx: 16384, kv4: true }),
      })
      const saved = (await put.json()) as { settings?: { ctx?: number; kv4?: boolean } }
      if (!put.ok) failures.push(`settings PUT ${put.status}`)
      if (saved.settings?.ctx !== 16384 || saved.settings?.kv4 !== true) {
        failures.push(`settings PUT body ${JSON.stringify(saved)}`)
      }
      const file = readFileSync(join(dir, ".env"), "utf8")
      if (!file.includes("BONSAI_CTX=16384") || !file.includes("BONSAI_KV4=1")) {
        failures.push(`settings .env ${file}`)
      }
      // restart:true must not exit the test process when AGINT_SKIP_DESKTOP=1.
      const restartPut = await fetch(`${base}/handoff/settings`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ctx: 8192, restart: true }),
      })
      const restarted = (await restartPut.json()) as {
        settings?: { ctx?: number }
        restarting?: boolean
      }
      if (!restartPut.ok) failures.push(`settings restart PUT ${restartPut.status}`)
      if (restarted.restarting) {
        failures.push("settings restart must be skipped under AGINT_SKIP_DESKTOP")
      }
      if (restarted.settings?.ctx !== 8192) {
        failures.push(`settings restart still saves ${JSON.stringify(restarted)}`)
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
      if (prevRoot === undefined) delete process.env.AGINT_ROOT
      else process.env.AGINT_ROOT = prevRoot
      if (prevSkip === undefined) delete process.env.AGINT_SKIP_DESKTOP
      else process.env.AGINT_SKIP_DESKTOP = prevSkip
      if (prevCtx === undefined) delete process.env.BONSAI_CTX
      else process.env.BONSAI_CTX = prevCtx
      if (prevKv === undefined) delete process.env.BONSAI_KV4
      else process.env.BONSAI_KV4 = prevKv
    }

    // Home Assistant proxy: mock HA REST + hub routes + tool advertisement.
    const prevHome = {
      AGINT_HA: process.env.AGINT_HA,
      AGINT_HOME: process.env.AGINT_HOME,
      HA_URL: process.env.HA_URL,
      HA_TOKEN: process.env.HA_TOKEN,
    }
    let haState = "off"
    const ha = await listen((req, res) => {
      const url = req.url ?? "/"
      res.setHeader("content-type", "application/json")
      if (url === "/api/" || url === "/api") {
        res.end(JSON.stringify({ message: "API running." }))
        return
      }
      if (url === "/api/states") {
        res.end(
          JSON.stringify([
            {
              entity_id: "light.den",
              state: haState,
              attributes: { friendly_name: "Den", brightness: 180 },
            },
            {
              entity_id: "lock.front",
              state: "locked",
              attributes: { friendly_name: "Front Door" },
            },
          ]),
        )
        return
      }
      if (url.startsWith("/api/services/light/toggle") && req.method === "POST") {
        haState = haState === "on" ? "off" : "on"
        res.end(
          JSON.stringify([
            {
              entity_id: "light.den",
              state: haState,
              attributes: { friendly_name: "Den", brightness: 180 },
            },
          ]),
        )
        return
      }
      res.statusCode = 404
      res.end(JSON.stringify({ error: "not found", url }))
    })
    process.env.AGINT_HA = "1"
    delete process.env.AGINT_HOME
    process.env.HA_URL = `http://127.0.0.1:${ha.port}`
    process.env.HA_TOKEN = "test-ha-token"
    try {
      const homeStatus = await fetch(`${base}/handoff/home/status`)
      const statusBody = (await homeStatus.json()) as {
        enabled?: boolean
        reachable?: boolean
        entityCount?: number
        haUrlHost?: string
      }
      if (!homeStatus.ok) failures.push(`home status ${homeStatus.status}`)
      if (!statusBody.enabled || !statusBody.reachable || statusBody.entityCount !== 2) {
        failures.push(`home status body ${JSON.stringify(statusBody)}`)
      }
      if (JSON.stringify(statusBody).includes("test-ha-token")) {
        failures.push("home status leaked token")
      }

      const homeEnt = await fetch(`${base}/handoff/home/entities`)
      const entBody = (await homeEnt.json()) as {
        groups?: { entities: { id: string }[] }[]
        chips?: { id: string }[]
      }
      if (!homeEnt.ok) failures.push(`home entities ${homeEnt.status}`)
      const ids = (entBody.groups ?? []).flatMap((g) => g.entities.map((e) => e.id))
      if (!ids.includes("light.den") || !ids.includes("lock.front")) {
        failures.push(`home entities ids ${JSON.stringify(ids)}`)
      }
      if (!entBody.chips?.some((c) => c.id === "lights")) {
        failures.push("home chips missing lights")
      }

      const homeCall = await fetch(`${base}/handoff/home/call`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ entity_id: "light.den", service: "toggle" }),
      })
      const callBody = (await homeCall.json()) as { ok?: boolean; states?: { state: string }[] }
      if (!homeCall.ok || !callBody.ok || callBody.states?.[0]?.state !== "on") {
        failures.push(`home call ${JSON.stringify(callBody)}`)
      }

      hits.length = 0
      const homeToolsChat = await post("/v1/chat/completions", {
        messages: [{ role: "user", content: "make a spreadsheet of chores" }],
      })
      if (homeToolsChat.status >= 400) failures.push(`home tools chat ${homeToolsChat.status}`)
      const homeAdvertised = hits[0]?.body.tools as { function?: { name?: string } }[] | undefined
      if (!homeAdvertised?.some((tool) => tool.function?.name === "home_list_entities")) {
        failures.push("hub must advertise home_list_entities when AGINT_HA=1")
      }
      if (!homeAdvertised?.some((tool) => tool.function?.name === "home_call_service")) {
        failures.push("hub must advertise home_call_service when AGINT_HA=1")
      }

      const settingsHome = await fetch(`${base}/handoff/settings`)
      const settingsView = (await settingsHome.json()) as {
        homeEnabled?: boolean
        haUrl?: string
        haTokenSet?: boolean
        haToken?: string
      }
      // Settings may not yet have HA_* in AGINT_ROOT .env; process.env drives homeEnabled for tools.
      // Ensure GET never echoes a raw token field.
      if ("haToken" in settingsView && settingsView.haToken) {
        failures.push("settings GET must not return haToken")
      }
    } finally {
      await close(ha.server)
      if (prevHome.AGINT_HA === undefined) delete process.env.AGINT_HA
      else process.env.AGINT_HA = prevHome.AGINT_HA
      if (prevHome.AGINT_HOME === undefined) delete process.env.AGINT_HOME
      else process.env.AGINT_HOME = prevHome.AGINT_HOME
      if (prevHome.HA_URL === undefined) delete process.env.HA_URL
      else process.env.HA_URL = prevHome.HA_URL
      if (prevHome.HA_TOKEN === undefined) delete process.env.HA_TOKEN
      else process.env.HA_TOKEN = prevHome.HA_TOKEN
    }
  } finally {
    await close(front.server)
    await close(mock.server)
    if (prevKey === undefined) delete process.env.HOSTED_CLASSIFIER_API_KEY
    else process.env.HOSTED_CLASSIFIER_API_KEY = prevKey
    if (prevBackend === undefined) delete process.env.CLASSIFIER_BACKEND
    else process.env.CLASSIFIER_BACKEND = prevBackend
    if (prevProxy === undefined) delete process.env.HANDOFF_PROXY
    else process.env.HANDOFF_PROXY = prevProxy
  }

  return failures
}
