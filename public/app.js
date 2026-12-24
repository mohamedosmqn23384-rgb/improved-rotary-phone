const statusElement = document.querySelector("#status");
const createButton = document.querySelector("#create");
const startButton = document.querySelector("#start");
const endButton = document.querySelector("#end");
const invitePanel = document.querySelector("#invite");
const linkInput = document.querySelector("#link");
const roleLabel = document.querySelector("#role");
const remoteAudio = document.querySelector("#remote-audio");
const assistantButton = document.querySelector("#assistant");
const assistantPanel = document.querySelector("#assistant-panel");
const listenButton = document.querySelector("#listen");
const transcriptElement = document.querySelector("#transcript");
const typedMessageForm = document.querySelector("#typed-message");
const messageInput = document.querySelector("#message-input");
const muteButton = document.querySelector("#mute");

let roomId;
let role;
let token;
let peer;
let localStream;
let cursor = 0;
let polling = false;
let ended = false;
let pendingCandidates = [];
let recognition;
let assistantMuted = false;
let recognitionStarting = false;

function speak(text) {
  if (assistantMuted || !("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "en-US";
  utterance.rate = 1;
  utterance.pitch = 1.05;
  const preferredVoice = window.speechSynthesis
    .getVoices()
    .find((voice) => /en-US|English/i.test(`${voice.name} ${voice.lang}`));
  if (preferredVoice) utterance.voice = preferredVoice;
  window.speechSynthesis.speak(utterance);
}

async function askAssistant(message) {
  transcriptElement.textContent = `You: ${message}`;
  try {
    const response = await fetch("/api/assistant", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "The assistant could not reply");
    transcriptElement.textContent = `You: ${message}\nZahra AI.com: ${result.reply}`;
    speak(result.reply);
  } catch (error) {
    transcriptElement.textContent = error.message;
  }
}

function setupVoiceRecognition() {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) {
    transcriptElement.textContent = "Live microphone recognition is not supported in this browser. You can still type.";
    listenButton.disabled = true;
    return;
  }
  recognition = new Recognition();
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.lang = "en-US";

  recognition.onstart = () => {
    recognitionStarting = false;
    listenButton.classList.add("listening");
    listenButton.textContent = "Listening…";
  };
  recognition.onend = () => {
    recognitionStarting = false;
    listenButton.classList.remove("listening");
    listenButton.textContent = "Microphone";
  };
  recognition.onerror = (event) => {
    const denied = event.error === "not-allowed";
    transcriptElement.textContent = denied
      ? "Microphone permission was blocked. Allow it in the browser and try again."
      : `Microphone error: ${event.error}`;
  };
  recognition.onresult = (event) => {
    let interim = "";
    let finalText = "";
    for (let index = event.resultIndex; index < event.results.length; index += 1) {
      const text = event.results[index][0].transcript;
      if (event.results[index].isFinal) finalText += text;
      else interim += text;
    }
    if (interim) transcriptElement.textContent = `Listening: ${interim}`;
    if (finalText.trim()) askAssistant(finalText.trim());
  };
}

function toggleListening() {
  if (!recognition) setupVoiceRecognition();
  if (!recognition || recognitionStarting) return;
  recognitionStarting = true;
  try {
    recognition.start();
  } catch {
    recognitionStarting = false;
  }
}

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
      remoteAudio.play().catch(() => {
        setStatus("Audio connected. Tap the page once if you don’t hear it.");
      });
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
assistantButton.addEventListener("click", () => {
  assistantPanel.hidden = false;
  assistantButton.hidden = true;
  muteButton.hidden = false;
  setupVoiceRecognition();
  speak("Hi, I’m Zahra AI.com. Press the microphone or type a message.");
});
listenButton.addEventListener("click", toggleListening);
typedMessageForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const message = messageInput.value.trim();
  if (!message) return;
  messageInput.value = "";
  askAssistant(message);
});
muteButton.addEventListener("click", () => {
  assistantMuted = !assistantMuted;
  muteButton.textContent = assistantMuted ? "Hear assistant" : "Mute assistant";
  if (assistantMuted) window.speechSynthesis?.cancel();
});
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
