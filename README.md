# Improved Rotary Phone

Zahra AI.com is a browser voice-call prototype with a built-in voice assistant.

## Run locally

```bash
npm start
```

Open `http://localhost:3000`. Use HTTPS or localhost for microphone access. Chromium-based browsers and Safari provide the best speech-recognition support.

## Connect an AI provider

Set `OPENAI_API_KEY` in the environment to answer assistant messages through OpenAI. An optional `OPENAI_MODEL` can select the model; it defaults to `gpt-4.1-mini`.

```bash
OPENAI_API_KEY=your-key npm start
```

Without a provider key, the assistant uses a small built-in fallback responder.
