# Course Advisor chat

The React front end for the Gettysburg course advisor. A navy rail sits beside the chat. It shows the college branding, or the chats from this browser tab. The welcome screen asks what courses are offered, what a course involves, and what to take next semester.

For time being, It runs on its own with canned replies. It needs to point at the Python backend in order to have Gemini to answer from the catalog database.

<p align="center">
  <img src="preview/welcome.png" alt="Welcome rail beside the welcome prompts" width="33%">
</p>

## Quick start

From this folder:

```sh
npm install
npm run dev          # http://localhost:3000, canned replies
```

To use the real backend, start it first. Setup, the database, and `API_KEY` / `MODEL` are in [backend/README.md](../backend/README.md). Then:

```sh
cp .env.example .env.local    # VITE_API_URL=/api
npm run dev                   # /api is proxied to http://localhost:8000
```

Leave `VITE_API_URL` unset and the app stays on canned replies. `VITE_API_PROXY` changes the proxy target. Restart Vite after changing either one.

| Script | Does |
|---|---|
| `npm run dev` | Dev server with hot reload |
| `npm run build` | Typecheck, then build to `dist/` |
| `npm run preview` | Serve the built app |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript only |

## What you see

The rail is 400px and stays that width. The switch at its top right moves between two views:

- **Welcome** shows the white wordmark, an orange rule, “Course Advisor,” and “Plan your path forward.”
- **Chat history** lists this tab’s chats and a New session button.

<p align="center">
  <img src="preview/chat-history.png" alt="Chat history rail, with no earlier sessions" width="33%">
</p>

The main column is the welcome line, the message box, three starter cards, and Refresh prompts. Sending a message replaces that column with the conversation. The same message box glides between the two because it keeps `layoutId="chat-composer"`.

The send button is orange when there is text to send. An empty box stays gray. Focusing the box gives it a light orange edge. Prompt cards and Refresh prompts pick up the same orange on hover.

## Project structure

```
public/wordmark-white.png    college wordmark used in the rail
preview/welcome.png          welcome rail screenshot
preview/chat-history.png     chat history rail screenshot
src/
  App.tsx                    rail, in-memory sessions, welcome vs conversation
  types.ts                   Message, Turn, and the ChatClient contract
  config.ts                  reads VITE_API_URL
  chat/                      everything that isn't UI
    client.ts                http when VITE_API_URL is set, otherwise mock
    httpClient.ts            POST /chat and read the NDJSON stream
    mockClient.ts            canned replies, streamed word by word
    useChat.ts               send, stop, retry, clear, load
    turns.ts                 pairs user messages with replies
    prompts.ts               the starter prompts
  components/                presentational only; no network calls
    SideRail.tsx             branding or chat history
    Composer.tsx             message box, send and stop
    WelcomeScreen.tsx        welcome line, composer, starter prompts
    SuggestedPrompts.tsx     prompt cards and Refresh prompts
    Conversation.tsx         chat view, scrolling, error banner
    ConversationTurn.tsx     one question and its reply
    StreamedText.tsx         fades in each word as it arrives
  lib/utils.ts               cn() for merging Tailwind classes
```

`chat/` talks to the server. `components/` only render. A new fetch belongs in `chat/`.

## Sessions

Chats live in React state for the open tab. New session files the current chat under its first question, clears the transcript, and returns the rail to Welcome. Choosing a saved chat brings that transcript back.

A refresh drops the list. Nothing is written to `user_data.db`, and the server does not store the conversation. The client sends the messages it already has on each request.

## Connecting the backend

The UI only needs this contract from `src/types.ts`:

```ts
type ChatClient = {
  stream(messages: Message[], signal: AbortSignal): AsyncIterable<string>;
};
```

Each yielded string is appended to the reply. `httpClient.ts` implements it against the FastAPI server.

**Request** — `POST {VITE_API_URL}/chat`

```json
{ "messages": [{ "role": "user", "content": "What do I need before CS 216?" }] }
```

The last message must be from the user. Limits and error codes are documented in [backend/README.md](../backend/README.md).

**Response** — newline-delimited JSON:

```
{"type": "text", "text": "You need "}
{"type": "text", "text": "CS 112 "}
{"type": "error", "message": "Unable to generate a reply. Please try again."}
```

An `error` line shows a Try again button. A line that is not JSON is shown as plain text.

With `VITE_API_URL=/api`, Vite proxies `/api/chat` to `http://localhost:8000/chat`, so the backend needs no CORS setup in development.

Course facts stay on the server. Gemini may call `lookup_term` and `lookup_course` while it writes the reply. Those calls are not sent to the browser. The UI only receives the text and error lines above.

## Common edits

| Want to change | File |
|---|---|
| Starter prompts | `src/chat/prompts.ts` |
| Welcome line | `src/components/WelcomeScreen.tsx` |
| Rail copy and wordmark | `src/components/SideRail.tsx`, `public/wordmark-white.png` |
| Canned replies | `src/chat/mockClient.ts` |
| Colors | `tailwind.config.js` (`navy`, `orange`, `cornflower`) |
| Mock typing speed | `WORD_INTERVAL_MS` in `src/chat/mockClient.ts` |
| Fade-in of streamed words | `FADE_DURATION_S` in `src/components/StreamedText.tsx` |

## Notes

- `useChat` holds the open conversation. `send` starts a reply, `stop` aborts the stream and keeps the partial text, `retry` sends the last user message again, `clear` wipes the transcript, and `load` replaces it with a saved one.
- Sending a message scrolls that question to the top, and the reply streams underneath. The newest turn is tall enough to fill the view, so you cannot scroll into empty space past the last message. Scrolling up through older turns still works.
