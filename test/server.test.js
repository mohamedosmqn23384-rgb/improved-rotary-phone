const test = require("node:test");
const assert = require("node:assert/strict");
const { createServer } = require("../server");

async function withServer(run) {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

test("call rooms allow two participants and reject a third", async () => {
  await withServer(async (baseUrl) => {
    const room = "testroom12345678";
    const join = (token) => fetch(`${baseUrl}/api/join`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ room, token }),
    });
    const first = await (await join()).json();
    const second = await (await join()).json();
    const third = await join();

    assert.equal(first.role, "caller");
    assert.equal(second.role, "callee");
    assert.equal(third.status, 409);

    const rejoin = await (await join(first.token)).json();
    assert.equal(rejoin.role, "caller");
    assert.equal(rejoin.token, first.token);
  });
});

test("call messages are delivered only to the other authorized participant", async () => {
  await withServer(async (baseUrl) => {
    const room = "anotherroom12345";
    const join = async () => (await fetch(`${baseUrl}/api/join`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ room }),
    })).json();
    const caller = await join();
    const callee = await join();

    const sent = await fetch(`${baseUrl}/api/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        room,
        token: caller.token,
        from: caller.role,
        to: callee.role,
        payload: { description: { type: "offer", sdp: "test" } },
      }),
    });
    assert.equal(sent.status, 202);

    const received = await fetch(
      `${baseUrl}/api/messages?room=${room}&role=${callee.role}&token=${callee.token}&since=0`,
    );
    const { messages } = await received.json();
    assert.equal(messages.length, 1);
    assert.equal(messages[0].payload.description.type, "offer");

    const denied = await fetch(
      `${baseUrl}/api/messages?room=${room}&role=${callee.role}&token=wrong&since=0`,
    );
    assert.equal(denied.status, 403);
  });
});

test("malformed requests return client errors without stopping the server", async () => {
  await withServer(async (baseUrl) => {
    const malformed = await fetch(`${baseUrl}/api/join`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{",
    });
    assert.equal(malformed.status, 400);

    const page = await fetch(baseUrl);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Talk across/);

    const health = await fetch(`${baseUrl}/healthz`);
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { status: "ok" });
  });
});

test("assistant endpoint validates input and returns a spoken reply", async () => {
  await withServer(async (baseUrl) => {
    const missing = await fetch(`${baseUrl}/api/assistant`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: " " }),
    });
    assert.equal(missing.status, 400);

    const response = await fetch(`${baseUrl}/api/assistant`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "Hello" }),
    });
    assert.equal(response.status, 200);
    const { reply } = await response.json();
    assert.match(reply, /Orbit|hello|Hi/i);
  });
});
