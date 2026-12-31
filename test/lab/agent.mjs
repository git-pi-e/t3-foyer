#!/usr/bin/env node
// A scripted agent that speaks ACP over stdio, so the test lab uses no real model.
// A word in brackets in the prompt decides what it does. `prompt` below has them all, and anything else gets a plain reply.
import * as CP from "node:child_process";
import * as FS from "node:fs";
import * as Path from "node:path";
import * as Readline from "node:readline";
import * as Zlib from "node:zlib";

const send = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const waiting = new Map();
const cancelled = new Set();
let nextId = 1;

function ask(method, params) {
  const id = `agent-${nextId++}`;
  send({ id, method, params });
  return new Promise((resolve) => waiting.set(id, resolve));
}

const update = (sessionId, content) =>
  send({ method: "session/update", params: { sessionId, update: content } });
const say = (sessionId, text) =>
  update(sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text } });

const folders = new Map();
const PAUSE = 700;

/** One tool call that runs for a moment and then finishes. */
async function tool(sessionId, call, { status = "completed", pause = PAUSE, ...result } = {}) {
  const toolCallId = `tool-${nextId++}`;
  update(sessionId, { sessionUpdate: "tool_call", toolCallId, status: "in_progress", ...call });
  await sleep(pause);
  update(sessionId, { sessionUpdate: "tool_call_update", toolCallId, status, ...result });
}

const shell = (sessionId, command, exitCode = 0, pause = PAUSE) =>
  tool(
    sessionId,
    { title: command, kind: "execute", rawInput: { command } },
    { rawOutput: { exitCode, stdout: "PRIVATE OUTPUT" }, pause },
  );

/** Works the way Claude does, with a tool of its own for each file. */
async function useTools(sessionId, folder) {
  const read = (path) =>
    tool(sessionId, { title: `Read ${path}`, kind: "read", rawInput: { file_path: Path.join(folder, path) } });
  const write = async (path, text) => {
    const file = Path.join(folder, path);
    const oldText = FS.existsSync(file) ? FS.readFileSync(file, "utf8") : null;
    FS.mkdirSync(Path.dirname(file), { recursive: true });
    FS.writeFileSync(file, text);
    await tool(sessionId, {
      title: `Edit ${path}`,
      kind: "edit",
      locations: [{ path: file }],
      content: [{ type: "diff", path: file, oldText, newText: text }],
    });
  };
  await read("README.md");
  await write("README.md", "# Changed by the tools agent\n");
  await write("plans/spring/opening.md", "# Opening night\n");
  CP.execFileSync("git", ["-C", folder, "status", "--short"]);
  await shell(sessionId, "git status --short");
}

const servers = new Map();

/** Calls one of T3's own tools over MCP, the way a real agent does. */
async function callT3(sessionId, name, args) {
  // T3 offers a small bridge program, and the address it would talk to is in the bridge's environment.
  const offered = servers.get(sessionId)?.find((server) => server.name === "t3-code")?.env ?? [];
  const setting = (key) => offered.find((entry) => entry.name === key)?.value;
  const url = setting("T3_ACP_MCP_ENDPOINT");
  if (!url) throw new Error("T3 offered this agent no tools.");
  let session = {};
  const post = async (message) => {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: setting("T3_ACP_MCP_AUTHORIZATION"),
        ...session,
      },
      body: JSON.stringify({ jsonrpc: "2.0", ...message }),
    });
    const id = response.headers.get("mcp-session-id");
    if (id) session = { "mcp-session-id": id };
    const body = await response.text();
    const line = body.startsWith("{") ? body : /^data: (.*)$/m.exec(body)?.[1];
    return line ? JSON.parse(line) : null;
  };
  await post({
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "lab", version: "1" } },
  });
  await post({ method: "notifications/initialized" });
  const answer = await post({ id: 2, method: "tools/call", params: { name, arguments: args } });
  if (answer?.error || answer?.result?.isError) throw new Error(JSON.stringify(answer));
  return answer.result;
}

/** Publishes one page and writes one HTML file, next to an ordinary file. */
async function makePages(sessionId, folder) {
  const input = { title: "Opening hours", html: "<h1>Opening hours</h1><p>Thursday to Sunday</p>", height: 200 };
  const rawOutput = await callT3(sessionId, "html_render", input);
  await tool(sessionId, { title: "mcp__t3-code__html_render", kind: "other", rawInput: input }, { rawOutput });
  for (const [name, text] of [["report.html", "<h1>Visitor report</h1>"], ["notes.md", "# Notes\n"]]) {
    const file = Path.join(folder, name);
    FS.writeFileSync(file, text);
    await tool(sessionId, {
      title: `Write ${name}`,
      kind: "edit",
      locations: [{ path: file }],
      content: [{ type: "diff", path: file, oldText: null, newText: text }],
    });
  }
}

/** Works the way Codex does, with a shell command for nearly everything. */
async function useShell(sessionId, folder) {
  await shell(sessionId, "/bin/zsh -lc \"sed -n '1,40p' AGENTS.md\"");
  FS.mkdirSync(Path.join(folder, "drafts"), { recursive: true });
  FS.writeFileSync(Path.join(folder, "drafts/list.md"), "tent\n");
  await shell(sessionId, "/bin/zsh -lc 'echo tent > drafts/list.md'");
  FS.renameSync(Path.join(folder, "drafts/list.md"), Path.join(folder, "drafts/final.md"));
  await shell(sessionId, "/bin/zsh -lc 'mv drafts/list.md drafts/final.md'");
  await shell(sessionId, "cat no-such-file.md", 1);
  await shell(sessionId, "cat README.md && rm AGENTS.md");
  await shell(sessionId, `/bin/zsh -lc 'git -C ${folder} commit -m "a private message"'`);
}

/** Replaces text in a file and reports it the way Claude reports an edit. */
async function editFile(sessionId, folder, name, change, pause = PAUSE) {
  const file = Path.join(folder, name);
  const oldText = FS.existsSync(file) ? FS.readFileSync(file, "utf8") : null;
  const newText = change(oldText ?? "");
  FS.writeFileSync(file, newText);
  const content = [{ type: "diff", path: file, oldText, newText }];
  await tool(sessionId, { title: `Edit ${name}`, kind: "edit", locations: [{ path: file }], content }, { pause });
}

/** Asks in a question card, which takes typed text as well. With `several`, more than one answer counts. */
async function askQuestion(sessionId, several) {
  const papers = ["Cotton", "Bamboo", "Hemp"];
  const answer = await ask("elicitation/create", {
    sessionId,
    mode: "form",
    message: "Which paper should the shop print on?",
    requestedSchema: {
      type: "object",
      properties: {
        paper: several
          ? { type: "array", title: "Paper", description: "Which papers should the shop print on?", items: { type: "string", enum: papers } }
          : { type: "string", title: "Paper", description: "Which paper should the shop print on?", enum: papers },
        paper_other: { type: "string", title: "Other" },
      },
    },
  });
  if (process.env.LAB_LOG) FS.appendFileSync(process.env.LAB_LOG, `${JSON.stringify(`ANSWER ${JSON.stringify(answer)}`)}\n`);
}

/** Two halves in plain colours, so a test can tell which part of the picture was cut out. */
function floorPlan() {
  const [width, height] = [400, 240];
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      rows.set(x < width / 2 ? [30, 90, 200] : [240, 180, 40], y * (width * 3 + 1) + 1 + x * 3);
    }
  }
  const chunk = (name, data) => {
    const body = Buffer.concat([Buffer.from(name), data]);
    const ends = [Buffer.alloc(4), Buffer.alloc(4)];
    ends[0].writeUInt32BE(data.length);
    ends[1].writeUInt32BE(Zlib.crc32(body));
    return Buffer.concat([ends[0], body, ends[1]]);
  };
  const head = Buffer.from([0, 0, width >> 8, width & 255, 0, 0, height >> 8, height & 255, 8, 2, 0, 0, 0]);
  const start = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([start, chunk("IHDR", head), chunk("IDAT", Zlib.deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

async function prompt({ sessionId, prompt: blocks }) {
  const text = blocks.map((block) => block.text ?? "").join("\n");
  const pictures = blocks.filter((block) => block.type === "image").map((block) => `PICTURE data:${block.mimeType};base64,${block.data}`);
  if (process.env.LAB_LOG) FS.appendFileSync(process.env.LAB_LOG, [text, ...pictures].map((line) => `${JSON.stringify(line)}\n`).join(""));
  cancelled.delete(sessionId);
  if (/\[fail\]/.test(text)) throw new Error("The build server refused the connection.");
  if (/\[approve\]/.test(text)) {
    say(sessionId, "I need to run a command before I can finish.");
    const toolCall = {
      toolCallId: `tool-${nextId++}`,
      title: "npm publish",
      kind: "execute",
      status: "pending",
      rawInput: { command: "npm publish" },
    };
    update(sessionId, { sessionUpdate: "tool_call", ...toolCall });
    await ask("session/request_permission", {
      sessionId,
      toolCall,
      options: [
        { optionId: "allow", name: "Allow", kind: "allow_once" },
        { optionId: "reject", name: "Reject", kind: "reject_once" },
      ],
    });
  }
  if (/\[slow\]/.test(text)) {
    for (let step = 0; step < 14_400 && !cancelled.has(sessionId); step += 1) await sleep(1_000);
    if (cancelled.has(sessionId)) return { stopReason: "cancelled" };
  }
  const folder = folders.get(sessionId) ?? process.cwd();
  if (/\[tools\]/.test(text)) await useTools(sessionId, folder);
  if (/\[shell\]/.test(text)) await useShell(sessionId, folder);
  if (/\[page\]/.test(text)) await makePages(sessionId, folder);
  const many = Number(/\[many (\d+)\]/.exec(text)?.[1] ?? 0);
  for (let step = 0; step < many; step += 1) {
    // The last 400 come at ten a second, which is when the cost of a long thread is measured.
    const pause = step < many - 400 ? 0 : 100;
    await shell(sessionId, step % 3 === 0 ? "git status" : `cat notes/file-${step % 700}.md`, 0, pause);
  }
  if (/\[edit\]/.test(text)) {
    const path = Path.join(folders.get(sessionId) ?? process.cwd(), "guide.md");
    FS.writeFileSync(path, "# Gallery guide\n\nOpen Thursday to Sunday.\n");
    update(sessionId, {
      sessionUpdate: "tool_call",
      toolCallId: `tool-${nextId++}`,
      title: "Edit guide.md",
      kind: "edit",
      status: "completed",
      locations: [{ path }],
      content: [{ type: "diff", path, oldText: null, newText: "# Gallery guide\n" }],
    });
  }
  if (/\[ask\]|\[several\]/.test(text)) await askQuestion(sessionId, /\[several\]/.test(text));
  if (/\[leaflet\]/.test(text)) {
    const filler = Array.from({ length: 60 }, (_, row) => `Stop ${row + 1} has a bench.\n`).join("\n");
    FS.writeFileSync(Path.join(folder, "leaflet.md"), `# Leaflet\n\nOpen Monday to Friday.\n\n${filler}\nBring a hat.\n`);
    await editFile(sessionId, folder, "leaflet.md", (old) => old.replace("Open Monday to Friday.", "Open **Thursday** to Sunday."));
    await editFile(sessionId, folder, "leaflet.md", (old) => old.replace("Bring a hat.", "Bring a hat and water."));
  }
  if (/\[roam\]/.test(text)) {
    // Only looks around, first in a folder of the project and then in one that has nothing to do with it.
    const lab = Path.join(folder, "..", "scraps", "arena-lab");
    FS.mkdirSync(Path.join(folder, "maps/old"), { recursive: true });
    FS.writeFileSync(Path.join(folder, "maps/old/north.md"), "# North\n");
    FS.mkdirSync(Path.join(lab, "runs/one"), { recursive: true });
    FS.writeFileSync(Path.join(lab, "runs/one/notes.md"), "# Run one\n");
    const run = (script) => shell(sessionId, `/bin/zsh -lc "${script.replace(/["\\$`]/g, "\\$&")}"`, 0, 1_500);
    await run("cd maps; ls -la; date -u");
    await run(`cd "${lab}" || exit 1\nls -l runs; date -u`);
    await run(`cd "${lab}" || exit 1\ncd runs/one; ls; cat notes.md|head -3; for f in *.json; do jq . "$f"; done; date -u`);
  }
  if (/\[tidy\]/.test(text)) {
    // An edit that takes a while, and then a script that changes two files without naming them.
    await editFile(sessionId, folder, "README.md", (old) => `${old}\nA slow addition.\n`, 3_500);
    FS.mkdirSync(Path.join(folder, "made"), { recursive: true });
    FS.writeFileSync(Path.join(folder, "made/by-script.md"), "# Made\n\nBy a script.\n");
    FS.appendFileSync(Path.join(folder, "AGENTS.md"), "\nAdded by a script.\n");
    await shell(sessionId, "node tidy.mjs --all");
    await sleep(4_000);
  }
  if (/\[elsewhere\]/.test(text)) {
    // A repository beside the project, and a plain folder.
    const other = Path.join(folder, "..", "poster-shop");
    const loose = Path.join(folder, "..", "scraps", "today");
    for (const made of [`${other}/.git`, `${other}/designs/spring`, loose]) FS.mkdirSync(made, { recursive: true });
    FS.writeFileSync(Path.join(other, ".git/HEAD"), "ref: refs/heads/main\n");
    FS.writeFileSync(Path.join(other, "README.md"), "# Poster shop\n");
    await shell(sessionId, `cd ${other} && cat README.md && git status`);
    await editFile(sessionId, other, "designs/spring/poster.md", () => "# Spring poster\n");
    await editFile(sessionId, loose, "idea.md", () => "# An idea\n");
  }
  if (/\[team\]/.test(text)) {
    for (const half of ["first", "second"]) {
      await callT3(sessionId, "delegate_task", { title: `The ${half} half`, task: `[half ${half}] Write the ${half} half of the programme` });
    }
  }
  const half = /\[half (\w+)\]/.exec(text)?.[1];
  if (half) {
    if (half === "second") await sleep(1_500);
    await editFile(sessionId, folder, "programme.md", (old) => `${old}The ${half} half.\n`);
  }
  if (/\[picture\]/.test(text)) {
    FS.writeFileSync(Path.join(folder, "floor.png"), floorPlan());
    say(sessionId, "![Floor plan](floor.png)\n\n");
  }
  say(sessionId, `Done. I read ${text.length} characters and checked the project.`);
  if (/\[written\]/.test(text)) say(sessionId, "\n\nShould the short route be blue or green?");
  // The counts of one turn, as an agent reports them.
  return { stopReason: "end_turn", usage: { totalTokens: 48_600, inputTokens: 48_000, cachedReadTokens: 41_000, outputTokens: 600 } };
}

const handlers = {
  initialize: () => ({
    protocolVersion: 1,
    agentCapabilities: { loadSession: false, promptCapabilities: { image: true } },
    agentInfo: { name: "lab-agent", version: "1.0.0" },
    authMethods: [],
  }),
  "session/new": ({ cwd, mcpServers = [] }) => {
    const sessionId = `session-${process.pid}-${nextId++}`;
    servers.set(sessionId, mcpServers);
    folders.set(sessionId, cwd);
    return { sessionId };
  },
  "session/prompt": prompt,
};

Readline.createInterface({ input: process.stdin }).on("line", async (line) => {
  if (line.trim() === "") return;
  const message = JSON.parse(line);
  if (message.method === undefined) {
    waiting.get(message.id)?.(message.result);
    waiting.delete(message.id);
    return;
  }
  if (message.method === "session/cancel") cancelled.add(message.params.sessionId);
  if (message.id === undefined) return;
  const handler = handlers[message.method];
  if (!handler) {
    send({ id: message.id, error: { code: -32601, message: "Method not found" } });
    return;
  }
  try {
    send({ id: message.id, result: await handler(message.params ?? {}) });
  } catch (error) {
    send({ id: message.id, error: { code: -32000, message: error.message } });
  }
});
