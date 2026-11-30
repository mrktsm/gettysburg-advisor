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
| `npm test` | Chat cancellation, history serialization, and stream-cleanup regression tests |

For the planner drop-area experiment, open `http://localhost:3000/planner-drop-zones`.
It uses the sample plan and adds permanent dashed drop areas to Your week and
Alternatives. Drag a planned course into either area to try it; labels stay fixed
throughout the drag. The original preview is at `/?preview=plan`.

The advisor shares the same in-memory planner as the manual controls. It can read
the plan, add/remove courses, move courses between the week and alternatives,
choose a listed section, switch terms, and open/close the planner or course details.
Each applied change appears as a confirmation in the chat. Changes made manually
while a reply is running take priority; retry a conflicting request to use the new plan.
To test with the real advisor and the sample plan, run the backend and open
`http://localhost:3000/planner-drop-zones?ai=live`. Without `ai=live`, design
previews still use canned replies. The normal chat uses the configured backend.

### Classroom demo

With the backend and client running, open either:

- `http://localhost:3000/demo/planner` — original planner, no drop boxes.
- `http://localhost:3000/demo/planner/drop-zones` — the same demo with drop boxes.

Both open the planner immediately with a fictional student's existing conversation,
four Spring 2027 courses, and PHIL 101 as an alternative. Course facts come from
a snapshot of the local catalog. CS 221 and PSYCH 101 section D deliberately
overlap; changing psychology to section A fixes the conflict.

These routes use the normal interface, with no extra demo controls. Refreshing
restores the starting plan and conversation.
Follow-up questions use the real configured AI; these routes skip intake and do
not require an `ai=live` query parameter.

A short presentation sequence:

1. Open the original demo and show the preloaded conversation and calendar.
2. Ask “What is in my Spring 2027 plan, and do any classes overlap?”
3. Ask “Fix the Spring 2027 overlap between CS 221 and PSYCH 101 by changing only the psychology section.”
4. Ask “Move ECON 103 in Spring 2027 from my week to alternatives.”
5. Ask “Move PHIL 101 in Spring 2027 from alternatives into my week.”
6. Open the other route to compare layouts, or refresh to restore the starting state.

For one request that changes the schedule and swaps a backup into the week, ask:
“Fix the overlap without dropping either class, then swap ECON 103 with my PHIL 101 backup.”

Stop cancels the current browser request, removes an empty reply, and preserves
partial text or course cards for display. The stopped question and partial reply
are excluded from later model requests and summaries, so a new question does not
resume the canceled request. Retry explicitly reactivates the stopped question.
A new question or retry can start immediately;
events arriving later from the cancelled request are ignored. Course-card-only
replies are summarized as text when sent back to the API as conversation history.
Tests use controlled streams and need no running backend or API key.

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
    scenes.ts              carousel photos, their example questions, and the topics that bring each one up
  components/              presentational only; no network calls
    Composer.tsx           input box, send/stop button
    WelcomeScreen.tsx      first screen: greeting, photo carousel with the composer on top, playback controls
    CampusPhotos.tsx       the sliding carousel frame (swipeable)
    useCarousel.ts         carousel state: looping slide positions, step, jump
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
  stream(messages: Message[], signal: AbortSignal): AsyncIterable<ChatEvent>;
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

The HTTP client sends `conversation_id` using the first user message ID. It stores
a final `context` event's `context_id` on the completed assistant message and sends
only messages after that checkpoint next time. Tool results remain on the server.
An HTTP 409 retries once with bounded visible text history. Retry replaces the
last reply and branches from its preceding checkpoint; stop preserves partial
text without committing partial tool history.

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
| Example questions shown in the composer | `example` in `src/chat/scenes.ts` |
| Heading and subtitle | `src/components/WelcomeScreen.tsx` |
| Canned replies | `src/chat/mockClient.ts` |
| Colors and fonts | `tailwind.config.js` (Gettysburg brand palette), `src/index.css` (`@font-face`) |
| Campus photos and topic matching | `src/chat/scenes.ts`, images in `public/campus/` |
| Carousel speed | `ADVANCE_EVERY_MS` in `src/chat/scenes.ts` |
| Typing speed of the mock | `WORD_INTERVAL_MS` in `src/chat/mockClient.ts` |
| Fade-in of streamed words | `.animate-word-in` in `src/index.css` |

## Notes

- The composer is one component rendered in both screens. The shared `layoutId="chat-composer"` is what makes it glide into place when a chat starts, so keep that prop if you move it.
- `useChat` holds all conversation state. It exposes `send`, `stop` (aborts the stream and keeps the partial reply), and `retry` (re-sends the last user message).
- Sending a message scrolls its question to the top of the view, with the reply streaming below it. The newest turn carries a `min-h` that is exactly the room needed for that, so you can never scroll into empty space past the last message. Scrolling up through history still works.
- Typography follows the current [Gettysburg website](https://www.gettysburg.edu/): Libre Baskerville for the welcome heading and advisor replies, and DM Sans for interface text and reply headings. Both fonts are served locally, with their SIL Open Font Licenses and sources in `public/fonts/`. Colors retain the Gettysburg blue/orange/sand palette. Photos are the college’s own from gettysburg.edu, except Glatfelter Hall (Wikimedia Commons, CC BY 4.0, by RococoLouise).
- The welcome screen is a looping photo carousel with the composer floating on top, each photo bringing its own example question into the placeholder, on a plain light-gray panel (warm tints read as orange next to the brick photos). `PHOTO_BACKGROUND` in `WelcomeScreen.tsx` turns on a wash of the current photo behind the page instead. It advances every 8 seconds, pauses while something is typed or after the pause button, and jumps to the photo whose `topics` match the question. It doesn't auto-advance for users with reduced motion turned on.
- Libre Baskerville has wider letterforms than the previous Mrs Eaves face, so advisor replies use normal tracking, 18px/20px type (matching student messages), and a 1.65 line height. Markdown emphasis uses real bold and italic styles.
- Completed provider/tool history is held temporarily in server memory for bounded follow-up reuse; restarting the server clears it. The browser retains visible history and checkpoint IDs in tab-scoped `sessionStorage`, so a page refresh restores the conversation.

## Conversation and plan retention

Real sessions retain their visible conversation and course plan across refreshes
using tab-scoped `sessionStorage`. Messages, course cards, completed checkpoint
IDs, selected sections, and week/alternative choices are restored. A reply
interrupted by a reload appears stopped and can be retried explicitly.

The app clears saved chat and plan state when the anonymous session expires or
is replaced. Browsers may restore tab sessions, so closing a tab is not a
guaranteed deletion action. No `localStorage` or server-side transcript database
is used. Mock/preview state stays separate.

If chat storage reaches its size or message limit, only complete older turns
are removed from the saved copy; the live conversation remains visible. A notice
explains that refresh will restore recent history. Conversation identity and the
latest completed checkpoint are retained. Browser quota errors trigger smaller
chat-save attempts. If saving still fails, a persistent notice offers a local
retry and the last usable snapshot remains available.

Plans are never trimmed to fit storage: selected sections, alternatives, removals
and applied-event markers stay together. A separate notice warns when recent
plan changes cannot be saved, with a retry action. Storage warnings clear after
a successful save; a shortened-history notice remains when older turns are
missing from the restored conversation.

Both demo routes show actual planner actions in one collapsible activity tree by default. Other routes can opt in with `?activity=tree`.
