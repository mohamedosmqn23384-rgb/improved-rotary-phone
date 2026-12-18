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

test("accounts can sign up, log in, and log out", async () => {
  await withServer(async (baseUrl) => {
    const signup = await fetch(`${baseUrl}/api/signup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "GlobalUser", password: "safe-password-123" }),
    });
    assert.equal(signup.status, 201);
    assert.equal((await signup.json()).username, "globaluser");

    const cookie = signup.headers.get("set-cookie");
    assert.match(cookie, /^orbit_session=/);

    const me = await fetch(`${baseUrl}/api/me`, {
      headers: { cookie },
    });
    assert.equal((await me.json()).username, "globaluser");

    const logout = await fetch(`${baseUrl}/api/logout`, {
      method: "POST",
      headers: { cookie },
    });
    assert.equal(logout.status, 200);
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
    const html = await page.text();
    assert.match(html, /Talk across/);
    assert.match(html, /VOICE ASSISTANT/);
  });
});
