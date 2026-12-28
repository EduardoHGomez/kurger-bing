# Grupo Sazón · Driver screening

Ana Sof is an agent that interviews Spanish-speaking delivery drivers. Recruiters then review the answers, transcript, corrections and screening outcome. This is a supervised demo, by browser or phone, with optional fictional applications.

## Index

1. [Context](#context)
2. [How a candidate moves through the flow](#how-a-candidate-moves-through-the-flow)
3. [Data model](#data-model)
4. [Architecture](#architecture)
5. [End to end](#end-to-end)
6. [Tech stack](#tech-stack)
7. [Agent prompts](#agent-prompts)
8. [Tools](#tools)
9. [Middleware](#middleware)
10. [Endpoints](#endpoints)
11. [How to run](#how-to-run)

## Context

1. **We don't reach enough people.** 60% of candidates don't answer. And 13 recruiters x 15 calls a day x 5 days is 975 calls a week, when we need around 1,000.
2. **Recruiters spend their time on the wrong people.** 80% of it goes to candidates who don't qualify, and they write down every answer by hand.
3. **A good candidate can get lost.** There's no single place to see who is ready, so information gets misplaced (I took the time to read [Elen's blog](https://blog.orbioai.co/a-framework-for-evaluating-what-ai-agents-say-and-do-in-production-orbio), which inspired me to add a reason to the fields).

## How a candidate moves through the flow

![Candidate flow in four stages: reach out, call, review and decision](docs/diagram/candidate-flow.png)

Automatic calls, callbacks and the five-call limit are the next step. Today the app takes phone and browser calls. The rules behind each result are in the [process design](docs/process-design.md).

## Data model

```mermaid
erDiagram
    candidates ||--o{ applications : submits
    applications ||--|| application_details : contains
    applications ||--o{ conversations : has
    applications ||--o{ application_logs : tracks
    conversations |o--o{ application_logs : "source of"
    applications ||--o| application_embeddings : "searched by"
    applications ||--o{ notifications : sends

    candidates {
        uuid id PK
        text phone_number
        jsonb cv
        timestamp created_at
    }
    applications {
        uuid id PK
        uuid candidate_id FK
        text stage
        text status
        int missed_calls
        timestamp created_at
        timestamp updated_at
    }
    application_details {
        uuid application_id PK, FK
        text first_name
        text last_name
        text country
        text city
        text postal_code
        boolean has_license
        text availability
        text preferred_schedule
        jsonb delivery_experience
        date start_date
        timestamp updated_at
    }
    conversations {
        uuid id PK
        uuid application_id FK
        text model
        jsonb transcript
        text summary
        jsonb evaluation
        text recording_url
        timestamp confirmed_at
        timestamp ended_at
        timestamp created_at
    }
    application_logs {
        uuid id PK
        uuid application_id FK
        uuid conversation_id FK
        text field_name
        jsonb previous_value
        jsonb new_value
        text actor
        int offset_ms
        timestamp created_at
    }
    application_embeddings {
        uuid application_id PK, FK
        text content
        text model
        vector embedding
        timestamp updated_at
    }
    notifications {
        uuid id PK
        uuid application_id FK
        text email
        text subject
        text body
        int attempts
        timestamp next_attempt_at
        timestamp sent_at
        timestamp created_at
    }
```

| Table | What it keeps |
|---|---|
| `candidates` | The person, their phone number and their CV. The sample CVs are invented |
| `applications` | One screening, with its stage and status |
| `application_details` | The screening fields. An empty field means we don't know it yet |
| `conversations` | One row per call: transcript, summary and the judge's scores |
| `application_logs` | Every change: old value, new value, who made it and the moment in the call |
| `application_embeddings` | The fields and the summary as a vector, for search |
| `notifications` | The email queue: what to send, how many attempts, and when it was sent |
| `postal_codes` | Postal codes of Mexico and Spain and their cities |
| `notification_settings` | The address that gets the emails |

**Stage** says where the application is. **Status** says what is happening there. The database rejects any other pair.

| Stage | Status |
|---|---|
| `reach_out` | `pending` (nobody has called yet) or `scheduled` (nobody answered, or the call was not finished) |
| `call` | `on_call` |
| `review` | `needs_review` |
| `decision` | `qualified`, `unqualified`, `unreachable` (five missed calls in a row) or `withdrawn` |

The [migrations](supabase/migrations) define the full schema.

## Architecture

```mermaid
flowchart LR
    C([Candidate]) -->|Phone call| D[DIDWW number]
    D -->|SIP| O[OpenAI Realtime]
    C <-->|Browser call, WebRTC| O
    R([Recruiter]) --> F[Frontend]
    F -->|/voice| A[Agent]
    A -.->|WebSocket, live updates| F
    F -->|/api| B[Backend]
    O <-->|Events and tool calls| A
    A -->|Answers and transcript| B
    A -->|After the call| J[Judge, Decisions API]
    J -.->|Optional traces| L[LangSmith]
    B --> P[(Postgres)]
    P -->|notifications table| W[Email worker]
    W -->|SMTP| M([Recruiter email])
    B -->|Call audio| V[(Cloud Storage bucket)]
```

- **Frontend** is where recruiters see each candidate, the transcript and the result.
- **Agent** runs the call: it gives Ana Sof her instructions and executes her tools.
- **Backend** is the only service that touches the database. It validates every answer and applies the final rules.
- **Judge** is OpenAI's Decisions API. After the call it compares each saved answer with the full transcript and returns a probability. Code decides the status.
- **Audio bucket** is a private Google Cloud Storage bucket with one file per recorded phone call. Postgres keeps only the link, in `recording_url`, and recruiters play the audio through the backend after signing in. On a local machine it is a folder.
- **Email worker** is a loop inside the backend that sends what is in the notifications table.

### Decisions

**Calls**

- **One speech-to-speech model.** GPT-Realtime listens and speaks directly, without separate speech-to-text and text-to-speech steps. She answers faster and can be interrupted.
- **Phone calls go straight from DIDWW to OpenAI over SIP.** Our servers never carry the audio live, so there is no media server to run. The agent only sends instructions and runs the tools. The line is encrypted with TLS and SRTP.
- **The webhook is signed, and answered at once.** The agent rejects any call notice that OpenAI did not sign. It replies first and picks up after, because OpenAI can send the same call twice.
- **Each answer is saved as soon as she hears it.** If the call drops, the next one continues from there. She asks the next question while the tool saves, so the person does not wait.
- **A new call replaces an old one.** OpenAI can take about a minute to report that someone hung up. If the same person calls again before that, the old call is closed and the new one is answered.
- **At most three phone calls at once.** Anyone can dial the number, so this limits the cost.

**Results**

- **The Decisions API is the judge.** It is made for yes or no questions and returns a probability for each one. In 12 difficult test interviews, run three times each, it let no wrong answer through and took 0.35 seconds. `gpt-6.2-sol` let one through and took 1.8 seconds, so it now writes only the summary.
- **Code decides the final status, not the model.** The model scores each answer and the rules are plain code, so the same scores always give the same result.
- **If the judge fails, a person reviews the call.** No one is qualified or rejected without a check.

**Data**

- **Only the backend touches the database.** The agent and the website go through its API, so every answer passes the same validation.
- **Postgres triggers write the change history.** Any change to an application or its answers is logged with who made it and the moment in the call, even if new code forgets to do it.
- **Audio goes to a bucket, not to Postgres.** Files are large and never change, so they would only make the database slower and more expensive to back up. The transcript stays in Postgres because the app reads and updates it.
- **Sample CVs are in the same bucket.** There are 75 invented PDF files in `cvs/`. The website draws its preview from the data in Postgres, not from these files.
- **The messaging queue is a table in Postgres.** The result and its email are saved together, so one never exists without the other. If the email server is down, the message waits and is tried again, up to five times. RabbitMQ or SQS would be one more service to run for a few emails a day.
- **A worker in the backend sends the emails.** It checks the queue every 5 seconds. A cron job in Postgres cannot send email by itself. Each row is locked while it is sent, so two workers never pick the same one.
- **pgvector and OpenAI embeddings for search.** It finds people by meaning, in Spanish or English, for $0.02 per million tokens. The vectors live next to the data, so there is no separate vector database. Exact words, such as a name, come first.
- **Embeddings are created when the call ends.** The fields and the summary are final by then. If this step fails, only search is affected.

**Website**

- **WebSocket for live updates.** The agent pushes each word as it is spoken. Before, the page asked the server every second, which was slower and made requests even when nothing had changed. SSE would also work, because only the server sends.
- **The WebSocket says what changed, and the page reads the data from the backend.** There is one source of truth, and a reconnection cannot leave old data on screen.
- **One public address.** The website forwards `/api` to the backend and `/voice` to the agent, so the browser needs no CORS and the session cookie stays on one site.

**Production**

- **One production instance, always on.** A live call stays in one process, so a restart would cut it. With more than three calls at once, I would run several agents and share the live events through Redis.
- **Three containers in that instance.** Website, backend and agent talk over localhost. Only the website receives traffic from the internet.
- **Cloud SQL in production, Supabase on a local machine.** Both are Postgres and use the same migrations. Only Postgres is used, so the app does not depend on Supabase.
- **Keys live in Secret Manager.** They are never in the code or in the images. The agent and the backend recognize each other with an internal key.

## End to end

If the call drops halfway, the audio is lost but the saved answers are not.

```mermaid
sequenceDiagram
    participant C as Candidate
    participant A as Agent
    participant B as Backend
    participant P as PostgreSQL
    C->>A: I want to work in Guadalajara
    A->>B: collect_information (city)
    B->>P: Save Guadalajara
    B-->>A: Saved, and what is missing
    Note over C,A: Call drops
    A->>B: Close the call as scheduled
    C->>A: Calls again
    A->>B: Get application context
    B->>P: Retrieve application
    P-->>B: Existing answers
    B-->>A: Guadalajara + missing fields
    A-->>C: Let's continue with availability
    Note over C,A: All fields collected and confirmed
    A->>A: Judge scores each answer
    A->>B: Scores and summary
    B->>P: Stage, status and email in the queue
    A->>B: Embedding of the fields and summary
    B->>P: Save it for search
```

If the agent process itself crashes, the open call is not closed, so that application can take a new call only after an hour.

## Tech stack

| Service | Stack | Port |
|---|---|---|
| Frontend | Next.js 16, React 19, TypeScript, Tailwind CSS 4, shadcn/ui | 3000 |
| Backend | Python 3.13, FastAPI, Pydantic, psycopg 3, SMTP for email | 8000 |
| Agent | Python 3.13, FastAPI, WebSockets, OpenAI Realtime (`gpt-realtime-2.1`) | 8001 |
| Judge, inside the agent | OpenAI Decisions API (`gpt-6-luna`) for the scores, LangChain and `gpt-6.2-sol` for the summary, LangSmith for traces | – |
| Search, inside the agent | OpenAI (`text-embedding-3-small`), pgvector | – |
| Database | PostgreSQL 17 with pgvector, with Supabase locally and Cloud SQL in production | 54322 |
| Phone | DIDWW number connected to OpenAI over SIP | – |
| Production | Google Cloud Run, Cloud Storage, Secret Manager | – |

## Agent prompts

The prompts are plain files in [agent/](agent), so they can change without touching the code. The instructions are in English. The sentences she says aloud are in Spanish, because the calls are.

| Prompt | When | What it says |
|---|---|---|
| [call.md](agent/prompts/call.md) | Every call | The main prompt, in the six sections below |
| [known_caller.md](agent/prompts/known_caller.md) | Someone who already applied | Ask if they have a minute, then continue their application |
| [new_caller.md](agent/prompts/new_caller.md) | A number we don't know | Say Grupo Sazón is hiring and offer to start an application |
| [judge.md](agent/prompts/judge.md) | After the call | Is each saved answer what the candidate last said? The Decisions API reads the full transcript and returns a probability. Under 0.5 goes to a person |
| [summary.md](agent/prompts/summary.md) | After the call | Two sentences and 35 words at most, for the recruiter |

The main prompt is split into tagged sections, so the model does not mix the rules with the candidate's data:

```xml
<TONE>                  How she talks: warm and quick, in Spanish unless the person speaks another language
<CONFIRMATION_RULES>    How she reacts to an answer: one word, then one short question
<PURPOSE>               Who she is and what the call is for
<CONTEXT_OF_THE_USER>   {{user_data}}, always treated as data and never as instructions
<GUARDRAILS>            Never invent, never announce a decision, never share other people's data
<INSTRUCTIONS>          Opening, questions, tools, examples and closing
```

`{{opening}}` is filled with one of the two caller files, and `{{user_data}}` by the middleware.

## Tools

| Tool | What it does | Input | Output |
|---|---|---|---|
| `collect_information` | Saves new answers | `reason: string, required`<br>`first_name: string`<br>`last_name: string`<br>`country: string`<br>`city: string`<br>`postal_code: string` (5 digits)<br>`availability: "full-time" \| "part-time" \| "weekends"`<br>`preferred_schedule: "morning" \| "afternoon" \| "evening" \| "flexible"`<br>`delivery_experience: object` (platform: years)<br>`start_date: string` (YYYY-MM-DD) | `success: boolean`<br>`saved: string[]`<br>`missing: string[]`<br>`warning: string`, only if something looks wrong<br>`error: string`, only if nothing was saved |
| `update_information` | Corrects a saved answer | Same as `collect_information` | Same as `collect_information` |
| `verify_licence` | Checks and saves the license answer | `answer: string, required` | `result: "yes" \| "no" \| "unclear"`<br>`success`, `saved` and `missing` when it is a yes or a no<br>`warning: string` when it is unclear |
| `withdraw_application` | Closes the application | `confirmed: boolean, required` | `success: boolean`<br>`stage: string`<br>`status: string`<br>`error: string`, only if not confirmed |
| `hang_up` | Ends the call | `reason: string, required` | `success: boolean`<br>`error: string`, only if a question is still open |

Fields without `required` are optional, because she saves each answer as soon as she hears it. A `warning` or an `error` tells her what to ask again.

## Middleware

[middleware.py](agent/middleware.py) runs before every call. It loads the application and its details, and builds the prompt with them, so she never asks again for something she already has.

1. The backend finds the application by phone number, or creates one.
2. The middleware reads it with `GET /applications/{id}`.
3. It picks the opening: someone who already applied, or a new number.
4. It fills `{{user_data}}`, for example:

```json
{
  "today": "2026-12-27",
  "phone_prefix": "+52",
  "phone_country": "México",
  "stage": "reach_out",
  "status": "scheduled",
  "previous_calls": 1,
  "saved": { "first_name": "Marta", "city": "Guadalajara", "has_license": true },
  "missing": ["postal_code", "availability", "preferred_schedule", "start_date"]
}
```

## Endpoints

These are the URLs that the web app, the agent and OpenAI use to talk to each other. The backend stores the data. The agent runs the calls.

**Backend**

Recruiters sign in first. The agent uses an internal key.

| Endpoint | What it does | Who uses it |
|---|---|---|
| `GET /health` | Checks the service and the database | Anyone |
| `POST /auth/login`, `POST /auth/logout`, `GET /auth/me` | Sign in, sign out and current user | Recruiter |
| `GET /applications` | Lists the applications | Recruiter, agent |
| `POST /applications` | Creates an application | Recruiter, agent |
| `GET /applications/{id}` | Structured JSON with all the screening fields, stage and status | Recruiter, agent |
| `PATCH /applications/{id}/details` | Saves or corrects answers | Recruiter, agent |
| `GET /candidates/{id}/cv` | The candidate's CV, or nothing if there is none | Recruiter, agent |
| `GET /applications/{id}/logs` | Change history | Recruiter, agent |
| `POST /applications/{id}/review` | Records the recruiter's decision | Recruiter, agent |
| `PUT /applications/{id}/embedding` | Saves the vector for search | Agent |
| `POST /search` | The closest applications to a vector | Agent |
| `GET /notifications`, `PUT /notifications` | Reads or sets the address that gets the emails | Recruiter, agent |
| `POST /applications/{id}/missed-call` | Records that nobody answered. The fifth in a row makes the application unreachable | Recruiter, agent |
| `POST /applications/{id}/withdraw` | Withdraws the application | Recruiter, agent |
| `GET /applications/{id}/conversations` | Lists its calls | Recruiter, agent |
| `POST /applications/{id}/conversations` | Starts a call | Agent |
| `POST /calls` | Finds or creates the application of a phone number | Agent |
| `GET /conversations/{cid}` | One call with its transcript | Recruiter, agent |
| `PATCH /conversations/{cid}` | Adds a turn to the transcript | Agent |
| `POST /conversations/{cid}/complete` | Saves the judge's result and sets the status | Agent |
| `GET /conversations/{cid}/audio`, `POST /conversations/{cid}/audio` | Plays or saves the recording | Recruiter, agent |

**Agent**

| Endpoint | What it does | Who uses it |
|---|---|---|
| `POST /calls/incoming` | OpenAI calls it when someone dials the phone number, and Ana Sof answers | OpenAI, with a signature |
| `POST /sessions` | Starts a call from the browser, with the "Start call" button | Recruiter |
| `DELETE /sessions/{cid}` | Hangs up that call | Recruiter |
| `WebSocket /live` | Keeps the page up to date during a call: each word, and each answer saved | Recruiter |
| `POST /search` | The search bar on Home | Recruiter |
| `GET /health` | Checks that the agent is running and has its OpenAI key | Anyone |

## How to run

You need Docker, Make, Python 3 and the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started). `make dev` and `make test` also need [uv](https://docs.astral.sh/uv/), and `make dev` needs Node.js.

**1. Start the app**

```sh
make up
make demo
```

The first run asks for an admin username and password and creates your private `.env`. `make demo` adds fictional applications and is optional. After step 2, `make index` adds them to search.

**2. Add your OpenAI key**

Set `OPENAI_API_KEY` in `.env`, then restart the agent:

```sh
docker compose up -d --force-recreate agent
```

**3. Make a call**

Open [127.0.0.1:3000](http://127.0.0.1:3000), choose **New call**, get the person's consent and allow the microphone. Calls send audio and answers to OpenAI and cost money.

### Commands

| Command | What it does |
|---|---|
| `make up` | Starts everything in Docker |
| `make dev` | Runs the services on this machine and reloads on each change. Install the website's packages once with `npm ci` in `frontend/` |
| `make demo` | Adds the fictional applications |
| `make index` | Adds the saved applications to search. New calls are added when they end |
| `make test` | Runs the tests |
| `make tunnel` | Opens a public address for phone calls, using ngrok |
| `make down` | Stops everything |
| `make deploy` | Deploys to Google Cloud Run. Ends a call in progress |
| `make destroy` | Deletes the whole production project. Asks first |

### Settings

[.env.example](.env.example) lists every setting. Keep `.env` out of Git.

| Setting | What it changes |
|---|---|
| `ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH` | The recruiter account |
| `SESSION_SECRET`, `INTERNAL_API_KEY` | Sign the sessions and identify the agent |
| `OPENAI_WEBHOOK_SECRET` | Checks that incoming phone calls come from OpenAI |
| `VOICE_MODEL`, `VOICE_NAME`, `VOICE_SPEED` | The voice and how fast she talks |
| `VOICE_SILENCE_MS` | How long she waits before answering. Lower is faster but can interrupt |
| `VOICE_REASONING` | Lower answers sooner but follows the steps less carefully |
| `VOICE_LANGUAGE` | Language of the written transcript. Default `es` |
| `SUMMARY_MODEL` | The model that writes the summary |
| `DELEGATED_MODEL` | Helper model, used only with GPT-Live |
| `SERVICE_AREAS` | Cities where we are hiring |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | The email server for notifications. Without it, nothing is sent |
| `APP_URL` | The address used for links in the emails |
| `LANGSMITH_TRACING`, `LANGSMITH_API_KEY`, `LANGSMITH_PROJECT` | Traces of the judge. Off by default |

To change the password, run `python3 setup_env.py --rotate` and then `docker compose up -d backend`.

### Email notifications

Fill in the `SMTP_` settings, restart the backend, and add your address in **Notify me** on Home. You get an email when a call ends and the candidate is qualified or needs your review.

### Phone calls

1. Run `make tunnel` and keep it open. Only `POST /calls/incoming` is reachable from outside.
2. In OpenAI, add a webhook for `realtime.call.incoming` with the address `https://<public address>/calls/incoming`. Put its secret in `OPENAI_WEBHOOK_SECRET` and restart the agent.
3. In DIDWW, create an inbound SIP trunk to `sip.api.openai.com`, port 5061, with TLS and SRTP. The user part is your OpenAI project ID. Assign your number to it.

At most three phone calls run at once. Phone calls are recorded, and Ana Sof does not announce it. Browser calls are not recorded.

### Production

`make deploy` runs the frontend, backend and agent in one always-on Cloud Run instance, because a live call stays in one process. The database is Cloud SQL, recordings go to a private bucket and keys live in Secret Manager. There the OpenAI webhook is `https://<app address>/voice/calls/incoming`.

Use fictional data. There is one shared recruiter account and no automatic deletion of recordings yet. The local database can be reachable from your network on port 54322 with its default password, so use a network you trust.

### Credits

Postal codes come from [GeoNames](https://www.geonames.org/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), regrouped by city. The flow chart is adapted from [Bklit UI](https://bklit.com) and the globe from [Cult UI](https://www.cult-ui.com/docs/components/globe).
