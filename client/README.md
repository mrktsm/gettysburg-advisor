# Course Advisor chat

The React front end for the course-advising chatbot: a streaming chat UI built with Vite, TypeScript, Tailwind, and Framer Motion.

It runs on its own with canned replies, so you can work on the UI before the backend exists. Point it at the Python backend by setting one environment variable.

## Quick start

```sh
npm install
npm run dev          # http://localhost:3000, canned replies
```

To use the real backend:

```sh
cp .env.example .env.local    # VITE_API_URL=/api
npm run dev                   # /api is proxied to http://localhost:8000
```

| Script | Does |
|---|---|
| `npm run dev` | Dev server with hot reload |
| `npm run build` | Typecheck, then build to `dist/` |
| `npm run preview` | Serve the built app |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript only |

## Project structure

```
src/
  App.tsx                  screen switch (welcome vs. conversation) + input state
  types.ts                 Message, Turn, and the ChatClient contract
  config.ts                reads VITE_API_URL
  chat/                    everything that isn't UI
    client.ts              picks the backend: http when VITE_API_URL is set, else mock
    httpClient.ts          talks to the Python backend
    mockClient.ts          canned replies, streamed word by word
    useChat.ts             conversation state: send, stop, retry, errors
    turns.ts               pairs user messages with replies
    prompts.ts             the starter prompts (edit freely)
    scenes.ts              campus photos for the welcome card, and which topics bring each one up
  components/              presentational only; no network calls
    Composer.tsx           input box, send/stop button
    WelcomeScreen.tsx      first screen: greeting, photo card, composer on top
    CampusPhotos.tsx       the crossfading photo stack behind the composer
    SuggestedPrompts.tsx   starter prompt chips over the photo
    Conversation.tsx       chat view, follow-the-stream scrolling, error banner
    ConversationTurn.tsx   one question (bubble, right) + reply (full width)
    StreamedText.tsx       fades in each word as it arrives
  lib/utils.ts             cn() for merging Tailwind classes
```

The rule of thumb: **`chat/` knows about the backend, `components/` knows about pixels.** If you add a feature that fetches something, the fetch belongs in `chat/`.

## Connecting the backend

Everything the UI needs from a backend is this one type (`src/types.ts`):

```ts
type ChatClient = {
  stream(messages: Message[], signal: AbortSignal): AsyncIterable<string>;
};
```

It yields the reply in pieces. The UI appends each piece and animates the new words, so anything that streams text works, and you never touch the components.

`httpClient.ts` already implements it against this contract:

**Request** — `POST {VITE_API_URL}/chat`

```json
{ "messages": [{ "role": "user", "content": "What do I need before CS 216?" }] }
```

**Response** — a stream of newline-delimited JSON, one object per line:

```
{"type": "text", "text": "You need "}
{"type": "text", "text": "CS 112 "}
{"type": "error", "message": "..."}
```

`error` lines surface in the UI with a "Try again" button. A plain-text stream also works: any line that isn't JSON is shown as-is.

A FastAPI endpoint that satisfies this:

```python
import json
from fastapi import FastAPI
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

app = FastAPI()

class ChatRequest(BaseModel):
    messages: list[dict]

@app.post("/chat")
def chat(request: ChatRequest):
    def stream():
        for chunk in answer(request.messages):        # your LLM loop
            yield json.dumps({"type": "text", "text": chunk}) + "\n"

    return StreamingResponse(stream(), media_type="application/x-ndjson")
```

With `VITE_API_URL=/api`, the dev server proxies `/api/chat` to `http://localhost:8000/chat` (set `VITE_API_PROXY` to change the target), so the backend needs no CORS configuration in development.

### Adding tool calls later

The assistant will call tools like `get_course` and `search_courses`. When you want to show that in the UI ("Looked up CS 216…"), add a line type in the backend, for example `{"type": "tool", "name": "get_course"}`, then:

1. widen the yielded type in `ChatClient` from `string` to a small union,
2. handle the new case in `httpClient.parseLine` and `useChat`,
3. render it in `ConversationTurn`.

Nothing else needs to change.

## Common edits

| Want to change | File |
|---|---|
| Starter prompts | `src/chat/prompts.ts` |
| Heading and subtitle | `src/components/WelcomeScreen.tsx` |
| Canned replies | `src/chat/mockClient.ts` |
| Colors and fonts | `tailwind.config.js` (Gettysburg brand palette), `src/index.css` (`@font-face`) |
| Campus photos, captions, topic matching | `src/chat/scenes.ts`, images in `public/campus/` |
| Typing speed of the mock | `WORD_INTERVAL_MS` in `src/chat/mockClient.ts` |
| Fade-in of streamed words | `FADE_DURATION_S` in `src/components/StreamedText.tsx` |

## Notes

- The composer is one component rendered in both screens. The shared `layoutId="chat-composer"` is what makes it glide into place when a chat starts, so keep that prop if you move it.
- `useChat` holds all conversation state. It exposes `send`, `stop` (aborts the stream and keeps the partial reply), and `retry` (re-sends the last user message).
- Sending a message scrolls its question to the top of the view, with the reply streaming below it. The newest turn carries a `min-h` that is exactly the room needed for that, so you can never scroll into empty space past the last message. Scrolling up through history still works.
- The design follows the [Gettysburg brand guide](https://www.gettysburg.edu/brand-guide/visual-style): ITC Avant Garde for headings and UI, Mrs Eaves for reading text (files in `public/fonts/`, from gettysburg.edu), and the core blue/orange/sand palette. Photos are the college's own from gettysburg.edu, except Glatfelter Hall, which is CC BY 4.0 from Wikimedia Commons and credited on the card.
- The welcome photo rotates every 7 seconds, holds still while a prompt is hovered or something is typed, and switches to the photo whose `topics` match the question. It doesn't rotate for users with reduced motion turned on.
- There is no chat history or persistence yet; a refresh starts over.
