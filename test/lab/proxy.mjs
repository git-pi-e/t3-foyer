// Serves a Foyer build and passes everything else to a T3 server, on one address.
// node test/lab/proxy.mjs <build folder> <T3 port> <port>
import * as FS from "node:fs";
import * as HTTP from "node:http";
import * as Net from "node:net";
import * as Path from "node:path";

const [folder, backend, port] = process.argv.slice(2);
const root = Path.resolve(folder);
const TYPES = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
  ".json": "application/json",
};
const BACKEND = /^\/(api|ws|oauth|\.well-known|attachments|mcp|health)\b/;

const server = HTTP.createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
  if (BACKEND.test(path)) {
    const upstream = HTTP.request(
      { host: "127.0.0.1", port: backend, path: request.url, method: request.method, headers: request.headers },
      (answer) => {
        response.writeHead(answer.statusCode, answer.headers);
        answer.pipe(response);
      },
    );
    upstream.on("error", () => response.writeHead(502).end());
    request.pipe(upstream);
    return;
  }
  const file = Path.join(root, path);
  const found = file.startsWith(root) && FS.existsSync(file) && FS.statSync(file).isFile();
  const served = found ? file : Path.join(root, "index.html");
  response.writeHead(200, { "content-type": TYPES[Path.extname(served)] ?? "application/octet-stream" });
  FS.createReadStream(served).pipe(response);
});

server.on("upgrade", (request, socket, head) => {
  const upstream = Net.connect(Number(backend), "127.0.0.1", () => {
    const headers = [];
    for (let index = 0; index < request.rawHeaders.length; index += 2) {
      headers.push(`${request.rawHeaders[index]}: ${request.rawHeaders[index + 1]}`);
    }
    upstream.write(`${request.method} ${request.url} HTTP/1.1\r\n${headers.join("\r\n")}\r\n\r\n`);
    upstream.write(head);
    socket.pipe(upstream).pipe(socket);
  });
  const close = () => {
    socket.destroy();
    upstream.destroy();
  };
  upstream.on("error", close);
  socket.on("error", close);
});

server.listen(Number(port), "127.0.0.1", () => console.log(`http://127.0.0.1:${port}`));
