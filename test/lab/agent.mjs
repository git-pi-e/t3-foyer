#!/usr/bin/env node
// A scripted agent that speaks ACP over stdio, so the test lab uses no real model.
// The prompt decides what it does: approve, fail, slow, edit, or a plain reply.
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
  "session/new": ({ cwd }) => {
    const sessionId = `session-${process.pid}-${nextId++}`;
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
