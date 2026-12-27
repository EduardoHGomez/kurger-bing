# Grupo Sazón · Driver screening

Ana Sofía interviews delivery drivers in Spanish. A recruiter starts the interview in Chrome, then reviews the answers, transcript, corrections and screening outcome. This is a supervised browser demo with optional fictional applications.

## Run locally

Use Docker with Compose v2, Make, Python 3 with scrypt support and the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started) (tested with 3.5.0). Run from this directory.

```sh
make up
make demo
```

On first run choose an admin username and password. Save the generated password if you leave it blank. Open [the recruiter workspace](http://127.0.0.1:3000). Open Ana García López under Applications to inspect a timestamped transcript, or Mateo Ruiz Vega to try human review. The samples contain no audio. Skip `make demo` for an empty database.

For voice, set `OPENAI_API_KEY` in the root `.env` and run `docker compose up -d --force-recreate agent`. Select **New call**, choose a new or existing person, obtain consent, allow microphone access and speak after the greeting. The transcript, tool calls and saved answers update live. **End call** starts final processing. An account with access to the selected models and API credits is required. Calls send audio and application context to OpenAI and incur usage charges. The judge receives answers and transcripts.

- `make dev` runs the frontend, backend and agent on this machine and reloads on each change. Only the database stays in Docker. Saving a Python file in `agent/` ends a call in progress.
- `make up` starts the Supabase Postgres container, applies pending migrations, builds and starts the three app services. The first build needs internet access.
- `make test` requires [uv](https://docs.astral.sh/uv/). Database tests roll back and voice tests simulate OpenAI.
- `make down` stops the services and local Supabase project. Recordings use a separate Docker volume.
- `python3 setup_env.py --rotate` followed by `docker compose up -d backend` changes credentials and invalidates previous sessions.

### Configuration

[.env.example](.env.example) lists the settings. First-run setup generates a private `.env`. Keep it out of Git.

| Setting | Purpose |
|---|---|
| ADMIN_USERNAME, ADMIN_PASSWORD_HASH | One local account with a salted scrypt hash |
| SESSION_SECRET, INTERNAL_API_KEY | Sign eight-hour admin sessions and authenticate agent requests respectively |
| OPENAI_API_KEY | Agent only, never included in the frontend bundle |
| VOICE_MODEL, VOICE_NAME | Default `gpt-realtime-2.1` and `shimmer` |
| VOICE_SPEED | How fast she talks, 0.25 to 1.5. Default 1.1 |
| VOICE_SILENCE_MS | Silence before she answers. Default 400. Lower is faster but can interrupt people who pause |
| VOICE_REASONING | `minimal`, `low`, `medium`, `high` or `xhigh`. Default `low`. Lower answers sooner but follows the steps less carefully |
| VOICE_LANGUAGE | Language hint for the written transcript. Default `es`. Leave blank to detect it, though short answers may then be written in the wrong language |
| JUDGE_MODEL, SUMMARY_MODEL, DELEGATED_MODEL | `gpt-6-luna` checks each answer through the Decisions API, which supports only that model. `gpt-6.2-sol` writes the call summary. Optional GPT-Live 1.2 uses `gpt-6-luna` for delegation |
| SERVICE_AREAS | Comma-separated example cities. Replace with the actual hiring locations |
| LANGSMITH_TRACING, LANGSMITH_API_KEY, LANGSMITH_PROJECT | Optional judge tracing, off by default. Traces may include candidate data |

Use fictional data on a trusted local network. App ports bind to loopback. The Supabase CLI can expose development Postgres on all interfaces at port 54322 with default credentials. Keep that port private. This setup has no production access controls, retention policy or tenant isolation.

### Phone calls

A DIDWW number can reach Ana Sofía through OpenAI's SIP connection. OpenAI announces each call to `POST /calls/incoming` on the agent (port 8001), which checks the signature, continues the caller's open application or creates one, answers and speaks first. At most three phone calls run at once. A number we don't know gets the proactive opening in `agent/prompts/new_caller.md`.

Run `make tunnel` and keep it open. It uses ngrok and lets the internet reach only `POST /calls/incoming`.

1. In the OpenAI project, add a webhook for `realtime.call.incoming` pointing to `https://<public address>/calls/incoming`. Put its signing secret in `.env` as `OPENAI_WEBHOOK_SECRET` and run `docker compose up -d agent`.
2. In DIDWW, create an inbound SIP trunk: user part = OpenAI project ID, host `sip.api.openai.com`, port 5061, TLS, SRTP, caller ID in E.164. Assign the number to it.

A real phone call has not been tested yet.

## Architecture

```mermaid
flowchart LR
    C[Candidate] <-->|Speech| UI[Chrome · Next.js 3000]
    R[Recruiter] --> UI
    UI <-->|WebRTC audio| O[OpenAI Realtime]
    UI -->|/voice · session negotiation| A[FastAPI agent 8001]
    A <-->|WebSocket events and tools| O
    UI -->|/api · admin session| B[FastAPI backend 8000]
    A -->|Context, answers, transcript, assessment| B
    B --> P[(Supabase Postgres)]
    B --> V[(Local audio volume)]
```

Next.js proxies both APIs. The interface uses stock shadcn/ui components and an olive, mist, teal, orange, yellow and blue palette. Home shows the flow from application to result or calls per day, one row per candidate under the stage they are in, a calendar and a globe of candidate cities. Candidates lists people, Applications lists screenings with their status totals, and each application holds its calls, transcripts, answer check and change history. The answer check puts the recording, the saved answers, the fixed rules and the Decisions API scores side by side and says why a call went to review. The screens refresh every three seconds. The flow chart is adapted from [Bklit UI](https://bklit.com). The globe is adapted from [Cult UI](https://www.cult-ui.com/docs/components/globe) and only marks the cities listed in `frontend/lib/cities.ts`. The agent handles [WebRTC negotiation](https://developers.openai.com/api/docs/guides/realtime-webrtc/) and opens a [server-side connection](https://developers.openai.com/api/docs/guides/realtime-server-controls/) to the same call. Audio travels directly between Chrome and OpenAI. Phone calls are recorded: Ana Sofía says so, the agent asks OpenAI for the audio of each turn and saves one WAV after the call. Browser calls are not recorded and have no switch for it. That code remains in `frontend/lib/use-call.ts`.

The agent keeps active sockets and pending tool calls in one worker for up to 30 minutes. It reloads saved answers on every interview. Only the backend connects to Postgres. LangChain runs the structured post-call assessment.

```text
agent/
├── main.py                    Session lifecycle and completion
├── voice.py                   Model configuration, events and tool dispatch
├── phone.py                   Incoming phone calls over SIP
├── recording.py               Builds the WAV of a phone call
├── judge.py                   Decisions API check and call summary
├── middleware.py              before_agent: context, and the opening for new numbers
├── client.py                  Internal backend requests
├── prompts/
│   ├── voice.md               Ana Sofía's tone and boundaries
│   ├── known_caller.md        Opening for someone who already applied
│   ├── new_caller.md          Proactive opening for a number we don't know
│   ├── judge.md               Evidence and confirmation rules
│   └── summary.md             Recruiter summary
├── tools/
│   ├── collect_information.py New answers
│   ├── update_information.py  Explicit corrections
│   ├── verify_licence.py      Deterministic yes, no or unclear
│   └── withdraw_application.py
└── skills/
    └── screening.md           Questions, clarifications and recap
```

## Data model

![Five-table screening model](docs/data-model.png)

The [migrations](supabase/migrations) define the current schema. The second migration extends the original drawing with country, call model, completion and confirmation times, an assessment and links from logs to transcript offsets.

| Table | Responsibility |
|---|---|
| candidates | Contact identity with optional international phone number |
| applications | One screening process, current status and decision |
| application_details | One row per application, initialized automatically. Partial answers survive disconnects |
| conversations | One row per attempt with transcript, summary and assessment. Only one active attempt per application |
| postal_codes | Every postal code in Mexico and Spain with the cities it belongs to. Built by `supabase/postal_codes.py` |
| application_logs | Trigger-generated change history with actor and optional conversation offset |

The ten screening fields are first name, surnames, country, city, postal code, licence status, availability, shift, experience by platform and start date. All ten must be answered for a complete screening. A postal code must exist in that country. One that is missing or belongs to another city goes to human review. Postal codes come from [GeoNames](https://www.geonames.org/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), regrouped by city. An explicit false or empty experience object counts as an answer. A missing value remains unknown. See [process design](docs/process-design.md).

## Endpoints

See interactive schemas for the [backend](http://127.0.0.1:8000/docs) and [agent](http://127.0.0.1:8001/docs). Paths below are relative to each service. Both expose GET /health.

| Service | Method and path | Purpose |
|---|---|---|
| Backend | POST /auth/login, POST /auth/logout, GET /auth/me | Manage the signed HttpOnly cookie |
| Backend | POST /applications, GET /applications, GET /applications/{id} | Create a candidate and application, or another application with candidate_id. List or inspect |
| Backend | PATCH /applications/{id}/details | Send answered fields only. The agent sets correction=true for replacements |
| Backend | GET /applications/{id}/logs | Inspect changes |
| Backend | POST /applications/{id}/withdraw or /review | Withdraw or record a recruiter decision using the decision query parameter for review |
| Backend | GET or POST /applications/{id}/conversations | List history or start an attempt (agent only for POST) |
| Backend | GET or PATCH /conversations/{cid} | Read or append one turn (agent only for PATCH) |
| Backend | POST /conversations/{cid}/complete | Agent submits its assessment. The backend computes the outcome |
| Backend | POST or GET /conversations/{cid}/audio | Save or play a recording |
| Agent | POST /sessions | Exchange application_id, model and SDP offer for a conversation ID and SDP answer |
| Agent | DELETE /sessions/{cid} | Signal the worker to finish the call |
