# KAIRO V

KAIRO is a local-first personal AI assistant with an original crimson-and-obsidian interface, a large animated liquid-energy orb, and a private on-device workspace. Model requests are sent only to your local Ollama server.

## What is included

- A responsive assistant interface with a central, state-aware liquid-energy orb.
- A curved SVG surface-line mesh integrated into the orb's translucent 3D appearance, with softly animated highlights.
- Orb drift and deformation that become more active during real thinking, token generation and speech playback states.
- Brief orb-line light pulses driven by received Ollama stream tokens and browser speech-synthesis boundary events where supported.
- Real server-sent token streaming from Ollama's OpenAI-compatible local endpoint.
- Persistent conversation history, manually managed memories, notes and tasks.
- Browser speech input where supported, with microphone access requested only after you press the mic button.
- Browser speech synthesis for optional voice output, with a selectable system voice.
- Small text-file context for `.txt`, `.md`, `.json`, `.csv` and `.log` files. Attachments are read only after you select them and are sent to your local Ollama model with your message.
- A live connection check for the Ollama server and selected model.
- Stop-generation control, clear error messages, keyboard shortcuts and reduced-motion support.

KAIRO does not execute arbitrary shell commands, silently record audio, or invent PC performance statistics.

## Requirements

- Windows 10/11, macOS or Linux.
- Node.js 20.3 or newer.
- Ollama installed locally.
- The `qwen3.5:4b` model downloaded in Ollama, or change `AI_MODEL` to another installed model.

## Setup on Windows

1. Open the KAIRO folder in VS Code or File Explorer.
2. Open **Terminal → New Terminal** in VS Code.
3. Install the dependencies:

   ```powershell
   npm.cmd install
   ```

4. Create your local configuration file:

   ```powershell
   Copy-Item .env.example .env
   ```

5. Start Ollama and confirm the model is installed:

   ```powershell
   ollama list
   ```

   If `qwen3.5:4b` is missing, install it with:

   ```powershell
   ollama pull qwen3.5:4b
   ```

6. Start KAIRO:

   ```powershell
   npm.cmd start
   ```

7. When the terminal says KAIRO is online, open **http://localhost:3000** in your browser.

You can also double-click `start-kairo.bat` after installing Node.js. It installs dependencies if needed and starts the server. Keep the terminal window open while using KAIRO.

## Configuration

The `.env` file stays on your computer and must never be uploaded to GitHub or shared. The default configuration is:

```env
AI_BASE_URL=http://localhost:11434/v1
AI_MODEL=qwen3.5:4b
PORT=3000
```

KAIRO blocks non-local AI endpoints. It does not require an OpenAI API key, Groq, ElevenLabs, or any paid cloud AI provider.

## Local data

Conversations, memories, notes and tasks are stored in `data/kairo-data.json`. The `data` folder is excluded from Git so private content is not committed. This prepared ZIP retains the data file from your uploaded project so your existing conversations remain available. Keep it private and back up the `data` folder before replacing or moving your KAIRO installation.

## Voice and file assistance

- Voice input uses the browser's speech-recognition capability and asks for microphone permission when activated. Depending on the browser, speech recognition may be processed by its speech service rather than entirely on-device. The microphone is not activated until you press the mic button.
- Voice output uses built-in browser speech synthesis. No external voice API is used. Browsers expose speech playback state and, where supported, word-boundary events, but do not expose the speech-synthesis output waveform to this page; orb speech pulses therefore follow real playback events rather than claiming measured audio amplitude.
- Text attachments are limited to 64 KB and 6,500 characters per request. KAIRO does not execute attached files.

## API endpoints

- `GET /api/health` — server, Ollama connection and model status.
- `GET /api/conversations` and `GET /api/conversations/:id` — conversation history.
- `POST /api/chat/stream` — server-sent token stream.
- `POST /api/chat` — non-streaming compatibility endpoint.
- `GET/POST/DELETE /api/memory` — local memories.
- `GET/POST/PUT/DELETE /api/notes` — local notes.
- `GET/POST/PATCH/DELETE /api/tasks` — local tasks.

See [QA-REPORT.md](./QA-REPORT.md) for the test scope, results and unverified items.

## Tests

Run the automated checks with:

```powershell
npm.cmd test
```

The automated tests cover local-only endpoint validation, stream parsing, cancellation/timeouts and bounded memory context. Integration checks against a mock Ollama server are also performed during development. A real model response still needs Ollama and the selected model running on the computer where KAIRO is launched.
