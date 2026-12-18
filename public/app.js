const statusElement = document.querySelector("#status");
const createButton = document.querySelector("#create");
const startButton = document.querySelector("#start");
const endButton = document.querySelector("#end");
const invitePanel = document.querySelector("#invite");
const linkInput = document.querySelector("#link");
const roleLabel = document.querySelector("#role");
const remoteAudio = document.querySelector("#remote-audio");
const voiceScript = document.querySelector("#voice-script");
const voiceOption = document.querySelector("#voice-option");
const voiceConsent = document.querySelector("#voice-consent");
const saveVoiceButton = document.querySelector("#save-voice");
const previewVoiceButton = document.querySelector("#preview-voice");
const voiceStatus = document.querySelector("#voice-status");
const chatForm = document.querySelector("#chat-form");
const chatInput = document.querySelector("#chat-input");
const chatTranscript = document.querySelector("#chat-transcript");
const autoSpeak = document.querySelector("#auto-speak");
const accountButton = document.querySelector("#account-button");
const accountDialog = document.querySelector("#account-dialog");
const accountForm = document.querySelector("#account-form");
const accountHeading = document.querySelector("#account-heading");
const accountUsername = document.querySelector("#account-username");
const accountPassword = document.querySelector("#account-password");
const accountStatus = document.querySelector("#account-status");
const accountSubmit = document.querySelector("#account-submit");
const accountSwitch = document.querySelector("#account-switch");
const accountClose = document.querySelector("#account-close");

let roomId;
let role;
let token;
let peer;
let localStream;
let cursor = 0;
let polling = false;
let ended = false;
let pendingCandidates = [];
let accountMode = "login";

async function refreshAccount() {
  try {
    const response = await fetch("/api/me");
    const result = await response.json();
    accountButton.textContent = result.username ? `@${result.username}` : "Sign in";
  } catch {
    accountButton.textContent = "Sign in";
  }
}

function openAccountDialog() {
  accountDialog.showModal();
  accountUsername.focus();
}

accountButton.addEventListener("click", async () => {
  const response = await fetch("/api/me");
  const result = await response.json();
  if (result.username) {
    if (confirm(`Sign out @${result.username}?`)) {
      await fetch("/api/logout", { method: "POST" });
      await refreshAccount();
    }
  } else {
    openAccountDialog();
  }
});

accountClose.addEventListener("click", () => accountDialog.close());
accountSwitch.addEventListener("click", () => {
  accountMode = accountMode === "login" ? "signup" : "login";
  accountHeading.textContent = accountMode === "login" ? "Sign in" : "Create account";
  accountSubmit.textContent = accountMode === "login" ? "Sign in" : "Create account";
  accountSwitch.textContent = accountMode === "login" ? "Create an account" : "Already have an account?";
  accountPassword.autocomplete = accountMode === "login" ? "current-password" : "new-password";
  accountStatus.textContent = "";
});

accountForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  accountSubmit.disabled = true;
  accountStatus.textContent = "Please wait…";
  try {
    const response = await fetch(accountMode === "login" ? "/api/login" : "/api/signup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        username: accountUsername.value,
        password: accountPassword.value,
      }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Could not update account");
    accountDialog.close();
    accountPassword.value = "";
    await refreshAccount();
  } catch (error) {
    accountStatus.textContent = error.message;
  } finally {
    accountSubmit.disabled = false;
  }
});
refreshAccount();

function loadVoiceProfile() {
  const saved = localStorage.getItem("orbit:voice-profile");
  if (!saved) return;
  try {
    const profile = JSON.parse(saved);
    if (typeof profile.script === "string") voiceScript.value = profile.script;
    if (typeof profile.voice === "string") voiceOption.dataset.saved = profile.voice;
  } catch {
    localStorage.removeItem("orbit:voice-profile");
  }
}

function populateVoices() {
  if (!("speechSynthesis" in window)) {
    previewVoiceButton.disabled = true;
    voiceStatus.textContent = "This browser does not support voice previews.";
    return;
  }
  const voices = speechSynthesis.getVoices();
  voiceOption.replaceChildren(new Option("Device default", ""));
  voices.forEach((voice, index) => {
    voiceOption.add(new Option(`${voice.name} — ${voice.lang}`, String(index)));
  });
  if (voiceOption.dataset.saved && voices[Number(voiceOption.dataset.saved)]) {
    voiceOption.value = voiceOption.dataset.saved;
  }
}

function speakText(text) {
  if (!("speechSynthesis" in window)) return;
  speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  const voices = speechSynthesis.getVoices();
  if (voiceOption.value && voices[Number(voiceOption.value)]) {
    utterance.voice = voices[Number(voiceOption.value)];
  }
  utterance.rate = 0.92;
  utterance.pitch = 1;
  speechSynthesis.speak(utterance);
  return utterance;
}

voiceConsent.addEventListener("change", () => {
  saveVoiceButton.disabled = !voiceConsent.checked;
});
saveVoiceButton.addEventListener("click", () => {
  const script = voiceScript.value.trim();
  if (!script) {
    voiceStatus.textContent = "Write a script before saving.";
    voiceScript.focus();
    return;
  }
  localStorage.setItem("orbit:voice-profile", JSON.stringify({
    script,
    voice: voiceOption.value,
  }));
  voiceStatus.textContent = "Voice profile saved on this device.";
});
previewVoiceButton.addEventListener("click", () => {
  const text = voiceScript.value.trim();
  if (!text) {
    voiceStatus.textContent = "Write a script before previewing.";
    voiceScript.focus();
    return;
  }
  const utterance = speakText(text);
  if (!utterance) return;
  utterance.onend = () => { voiceStatus.textContent = "Preview finished."; };
  utterance.onerror = () => { voiceStatus.textContent = "The voice preview could not be played."; };
  voiceStatus.textContent = "Previewing your script…";
});

function addChatMessage(text, role) {
  const message = document.createElement("div");
  message.className = `chat-message ${role}`;
  message.textContent = text;
  chatTranscript.append(message);
  chatTranscript.scrollTop = chatTranscript.scrollHeight;
}

chatForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const message = chatInput.value.trim();
  if (!message) {
    chatInput.focus();
    return;
  }
  addChatMessage(message, "user");
  chatInput.value = "";
  window.setTimeout(() => {
    const reply = "I hear you. I’m listening with patience and care.";
    addChatMessage(reply, "assistant");
    if (autoSpeak.checked) speakText(reply);
  }, 180);
});

if ("speechSynthesis" in window) {
  speechSynthesis.addEventListener("voiceschanged", populateVoices);
}
loadVoiceProfile();
populateVoices();

function setStatus(message) {
  statusElement.textContent = message;
}

function savedToken(room) {
  return localStorage.getItem(`orbit:${room}`);
}

async function joinRoom(room, existingToken) {
  const response = await fetch("/api/join", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ room, token: existingToken || undefined }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Could not join this call");

  roomId = room;
  role = result.role;
  token = result.token;
  localStorage.setItem(`orbit:${roomId}`, token);
  invitePanel.hidden = false;
  linkInput.value = location.href;
  roleLabel.textContent = role === "caller" ? "You created this call link." : "You joined the call.";
  createButton.hidden = true;
  startButton.hidden = false;
  setStatus(role === "caller" ? "Share the link, then start your call." : "You’re in. Start when you’re ready.");
  pollMessages();
}

async function createCall() {
  createButton.disabled = true;
  const room = crypto.randomUUID().replaceAll("-", "");
  history.replaceState(null, "", `/#${room}`);
  try {
    await joinRoom(room);
  } catch (error) {
    setStatus(error.message);
    createButton.disabled = false;
  }
}

async function sendSignal(to, payload) {
  const response = await fetch("/api/messages", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ room: roomId, token, from: role, to, payload }),
  });
  if (!response.ok) {
    const result = await response.json();
    throw new Error(result.error || "Could not send call signal");
  }
}

async function flushCandidates() {
  if (!peer?.remoteDescription) return;
  for (const candidate of pendingCandidates.splice(0)) {
    await peer.addIceCandidate(candidate);
  }
}

async function handleSignal(payload) {
  if (!peer || ended) return;
  if (payload.description?.type === "offer" && role === "callee") {
    await peer.setRemoteDescription(payload.description);
    await flushCandidates();
    const answer = await peer.createAnswer();
    await peer.setLocalDescription(answer);
    await sendSignal("caller", { description: peer.localDescription });
    setStatus("Connecting your call…");
  } else if (payload.description?.type === "answer" && role === "caller") {
    await peer.setRemoteDescription(payload.description);
    await flushCandidates();
    setStatus("Connecting your call…");
  } else if (payload.candidate) {
    if (peer.remoteDescription) {
      await peer.addIceCandidate(payload.candidate);
    } else {
      pendingCandidates.push(payload.candidate);
    }
  }
}

async function pollMessages() {
  if (polling || ended) return;
  polling = true;
  try {
    while (!ended) {
      const query = new URLSearchParams({
        room: roomId,
        role,
        token,
        since: String(cursor),
      });
      const response = await fetch(`/api/messages?${query}`);
      if (!response.ok) throw new Error("Lost connection to the call server");
      const { messages } = await response.json();
      for (const message of messages) {
        if (!peer) break;
        await handleSignal(message.payload);
        cursor = Math.max(cursor, message.id);
      }
      if (!peer) {
        await new Promise((resolve) => setTimeout(resolve, 700));
        continue;
      }
      await new Promise((resolve) => setTimeout(resolve, 700));
    }
  } catch (error) {
    if (!ended) setStatus(error.message);
  } finally {
    polling = false;
  }
}

async function startCall() {
  startButton.disabled = true;
  try {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Microphone access requires HTTPS (or localhost).");
    }
    localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    peer = new RTCPeerConnection({
      iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
    });
    localStream.getTracks().forEach((track) => peer.addTrack(track, localStream));
    peer.ontrack = (event) => {
      remoteAudio.srcObject = event.streams[0];
      setStatus("You’re connected. Enjoy your call.");
    };
    peer.onconnectionstatechange = () => {
      if (peer.connectionState === "failed") {
        setStatus("Could not connect. This network may require a TURN relay.");
      } else if (peer.connectionState === "disconnected") {
        setStatus("Call connection interrupted.");
      }
    };
    peer.onicecandidate = ({ candidate }) => {
      if (candidate) {
        const otherRole = role === "caller" ? "callee" : "caller";
        sendSignal(otherRole, { candidate }).catch((error) => setStatus(error.message));
      }
    };
    startButton.hidden = true;
    endButton.hidden = false;
    setStatus(role === "caller" ? "Waiting for the other person to connect…" : "Waiting for the call to begin…");
    if (role === "caller") {
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      await sendSignal("callee", { description: peer.localDescription });
    }
  } catch (error) {
    setStatus(error.message);
    startButton.disabled = false;
  }
}

function endCall() {
  ended = true;
  peer?.close();
  localStream?.getTracks().forEach((track) => track.stop());
  remoteAudio.srcObject = null;
  endButton.hidden = true;
  setStatus("Call ended. Refresh the page to start again.");
}

createButton.addEventListener("click", createCall);
startButton.addEventListener("click", startCall);
endButton.addEventListener("click", endCall);
document.querySelector("#copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(linkInput.value);
    document.querySelector("#copy").textContent = "Copied!";
  } catch {
    linkInput.select();
    setStatus("Select and copy the call link.");
  }
});

const incomingRoom = location.hash.slice(1);
if (/^[a-zA-Z0-9_-]{8,64}$/.test(incomingRoom)) {
  createButton.hidden = true;
  setStatus("Joining your call…");
  joinRoom(incomingRoom, savedToken(incomingRoom)).catch((error) => {
    setStatus(error.message);
    createButton.hidden = false;
  });
}
