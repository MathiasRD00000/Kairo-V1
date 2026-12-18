# KAIRO

KAIRO is a personal AI assistant. Phase 1 builds its AI brain: model connection, contextual conversations, persistent local memory, and a distinct assistant personality.

## Requirements

- Node.js 20 or newer
- An API key from an AI provider with an OpenAI-compatible Chat Completions endpoint

## Setup (Windows)

1. Download and install Node.js 20+ from https://nodejs.org/.
2. Open this project folder in VS Code.
3. Open Terminal > New Terminal.
4. Run `npm install`.
5. Copy `.env.example` and rename the copy to `.env`.
6. Open `.env` and add your provider API key and model name.
7. Run `npm start`.
8. Open http://localhost:3000/api/health to check the server.

Example `.env` values:

```env
AI_API_KEY=your_key_here
AI_BASE_URL=https://api.openai.com/v1
AI_MODEL=your_model_name
PORT=3000
```

Never upload `.env` to GitHub. It is excluded by `.gitignore`.

## API

- `GET /api/health` - server and model configuration status
- `POST /api/chat` - send `{ "message": "Hello KAIRO" }`, optionally with `conversationId`
- `GET /api/conversations` - list saved conversations
- `GET /api/conversations/:id` - read a conversation
- `GET /api/memory` - list saved memories
- `POST /api/memory` - save `{ "content": "..." }`
- `DELETE /api/memory/:id` - delete a saved memory

## Current scope

This is the backend foundation, not the finished Jarvis-style desktop interface. Memory is explicitly managed through the memory API in this first version; automatic memory extraction, voice, wake word, desktop automation, and phone integration are later phases.
