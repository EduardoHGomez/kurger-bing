# From application to recruiter review

A recruiter launches a browser interview for a delivery driver. The goal is to collect accurate answers without making the candidate repeat themselves. The recruiter can inspect the evidence behind each result.

## Interview

1. Obtain permission to send audio and save a transcript. Recording is a separate opt-in. Ana Sof introduces herself and checks whether the candidate has time.
2. Ask one question per turn. A +52 or +34 prefix offers context only. Name that country and ask whether they want to work there. Always collect the full name in one question and clarify ambiguous surnames.
3. Save clear answers immediately. Acknowledge success only after the tool returns. Clarify ambiguity up to twice. Leave an unresolved field blank and continue.
4. Ask for the postal code of the area where they want to work. It must exist in the country and belong to the city. If it does not match, ask which of the two is right.
5. Ask whether the licence is current. The deterministic tool classifies the wording supplied by the model. It cannot verify a government document. An unclear response requires clarification.
6. Recap every field and wait for explicit confirmation. Apply corrections, recap again and explain that recruiting may follow up. Confirm withdrawal separately.

> **Ana Sof** — Para comenzar, ¿en qué país te gustaría repartir?  
> **Candidate** — En México, en Guadalajara.  
> **Ana Sof** — Perfecto, Guadalajara. ¿Me compartes tu nombre completo?  
> **Candidate** — Ana María García López.  
> **Ana Sof** — Gracias, Ana María. ¿Tienes licencia de conducir vigente?

One answer fills both location fields. The next fills first_name and last_name together. If Ana later changes her city, the update tool preserves the earlier value in the audit history.

## Closing a call

A separate model compares the saved fields with the transcript and reports disagreements, a summary and whether the final recap was confirmed. The backend applies these rules in order.

| Evidence | Outcome | Next action |
|---|---|---|
| Confirmed withdrawal | Withdrawn | Stop collection |
| Any missing field | Call scheduled | Resume with saved context |
| Unavailable assessment, conflicting evidence or missing confirmation | Human review | Check the transcript and corrections, then resolve or retry |
| Confirmed answers with no current licence | Unqualified | Inspect the evidence |
| City not recognised as a configured area | Human review | Check for a misspelling or nearby town |
| Postal code missing or from another city | Human review | Confirm the delivery area |
| Remaining complete and confirmed answers | Qualified | Recruiter follows up |

These are illustrative screening rules. The city comparison ignores case, accents and punctuation and knows a few common aliases such as CDMX. It does not match city and country together. Before deployment, confirm hiring rules, require human sign-off and measure field accuracy, corrections, completion and review rates across Spanish variants.

The browser prototype leaves outbound calls, five-attempt unreachable handling, scheduling and automatic callbacks for later. A production version also needs recovery for abandoned sessions after a worker crash, audio retention limits and a permission model for independent candidate access.
