const http = require("node:http");
const { randomBytes } = require("node:crypto");
const { readFile } = require("node:fs/promises");
const path = require("node:path");

const publicDirectory = path.join(__dirname, "public");
const rooms = new Map();
const contentTypes = {
  "/": "text/html; charset=utf-8",
  "/index.html": "text/html; charset=utf-8",
  "/app.js": "text/javascript; charset=utf-8",
  "/styles.css": "text/css; charset=utf-8",
};

function sendJson(response, status, value) {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(value));
}

function validRoomId(value) {
  return typeof value === "string" && /^[a-zA-Z0-9_-]{8,64}$/.test(value);
}

function getRoom(roomId) {
  let room = rooms.get(roomId);
  if (!room) {
    room = { participants: { caller: null, callee: null }, messages: [], nextMessageId: 1 };
    rooms.set(roomId, room);
  }
  return room;
}

async function readJson(request) {
  let body = "";
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 300_000) {
      const error = new Error("Request body is too large");
      error.status = 413;
      throw error;
    }
  }
  try {
    return JSON.parse(body);
  } catch {
    const error = new Error("Request body must be valid JSON");
    error.status = 400;
    throw error;
  }
}

function createServer() {
  return http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, "http://localhost");

      if (request.method === "POST" && url.pathname === "/api/join") {
        const body = await readJson(request);
        if (!validRoomId(body.room) || (body.token && !/^[a-f0-9]{48}$/.test(body.token))) {
          return sendJson(response, 400, { error: "Invalid call link" });
        }

        const room = getRoom(body.room);
        let role = Object.keys(room.participants).find(
          (candidate) => room.participants[candidate] === body.token && body.token,
        );
        if (!role) {
          role = Object.keys(room.participants).find((candidate) => !room.participants[candidate]);
        }
        if (!role) {
          return sendJson(response, 409, { error: "This call already has two participants" });
        }

        const token = body.token || randomBytes(24).toString("hex");
        room.participants[role] = token;
        return sendJson(response, 200, { role, token });
      }

      if (url.pathname === "/api/messages" && request.method === "GET") {
        const roomId = url.searchParams.get("room");
        const room = rooms.get(roomId);
        const role = url.searchParams.get("role");
        const token = url.searchParams.get("token");
        const since = Number(url.searchParams.get("since") || 0);
        if (!room || !["caller", "callee"].includes(role) || room.participants[role] !== token) {
          return sendJson(response, 403, { error: "Join this call before receiving messages" });
        }
        if (!Number.isSafeInteger(since) || since < 0) {
          return sendJson(response, 400, { error: "Invalid message cursor" });
        }
        return sendJson(response, 200, {
          messages: room.messages.filter((message) => message.to === role && message.id > since),
        });
      }

      if (url.pathname === "/api/messages" && request.method === "POST") {
        const body = await readJson(request);
        const room = rooms.get(body.room);
        if (
          !room ||
          !["caller", "callee"].includes(body.from) ||
          !["caller", "callee"].includes(body.to) ||
          body.from === body.to ||
          room.participants[body.from] !== body.token
        ) {
          return sendJson(response, 403, { error: "Not authorized to send this call message" });
        }
        if (!body.payload || typeof body.payload !== "object" || Array.isArray(body.payload)) {
          return sendJson(response, 400, { error: "Invalid call message" });
        }
        room.messages.push({
          id: room.nextMessageId++,
          to: body.to,
          payload: body.payload,
        });
        if (room.messages.length > 1000) room.messages.shift();
        return sendJson(response, 202, { sent: true });
      }

      if (request.method === "GET" && contentTypes[url.pathname]) {
        const content = await readFile(path.join(publicDirectory, url.pathname === "/" ? "index.html" : url.pathname.slice(1)));
        response.writeHead(200, {
          "content-type": contentTypes[url.pathname],
          "cache-control": "no-store",
        });
        response.end(content);
        return;
      }

      sendJson(response, 404, { error: "Not found" });
    } catch (error) {
      if (response.headersSent) return response.destroy();
      sendJson(response, error.status || 500, {
        error: error.status ? error.message : "Internal server error",
      });
    }
  });
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  createServer().listen(port, "0.0.0.0", () => {
    console.log(`Phone prototype listening on http://localhost:${port}`);
  });
}

module.exports = { createServer };
