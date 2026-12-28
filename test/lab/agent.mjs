#!/usr/bin/env node
// A scripted agent that speaks ACP over stdio, so the test lab uses no real model.
// The prompt decides what it does: approve, fail, slow, edit, tools, shell, page, many, or a plain reply.
import * as CP from "node:child_process";
import * as FS from "node:fs";
import * as Path from "node:path";
import * as Readline from "node:readline";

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

async function prompt({ sessionId, prompt: blocks }) {
  const text = blocks.map((block) => block.text ?? "").join("\n");
  if (process.env.LAB_LOG) FS.appendFileSync(process.env.LAB_LOG, `${JSON.stringify(text)}\n`);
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
  say(sessionId, `Done. I read ${text.length} characters and checked the project.`);
  return { stopReason: "end_turn" };
}

const handlers = {
  initialize: () => ({
    protocolVersion: 1,
    agentCapabilities: { loadSession: false },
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
