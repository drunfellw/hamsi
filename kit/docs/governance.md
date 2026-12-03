# AI governance

How this project works with AI agents. Hamsi enforces the lines marked (Hamsi).

## People decide

- A person approves every design before it is built. (Hamsi)
- A person finishes every task: an agent can pass checks, never finish. (Hamsi)
- A person deploys. (Hamsi)
- Every task has an assignee: the person responsible for it and for its agent runs.

## Agents

- Work only on the task they were given, in this repository.
- Unattended runs (the runner) use only the tools allowed in Hamsi's settings. (Hamsi)
- Never commit or print secrets, keys, passwords or customer data.
- Never push, deploy or change production data.
- Don't commit unless the task says so: a person reviews the change first.

## Records

- Every agent run is recorded: who ran it, on which computer, with which agent
  profile and model, and how it ended. Admins see it in Hamsi under Settings → AI. (Hamsi)
- `memory/<KEY>.md` tells each task's story. A bug fix keeps its lab test next to it. (Hamsi)
- Decisions that last go to `decisions/`.

## Limits

- After {{rounds}} send-backs between agents, a person decides the next step. (Hamsi)
- An admin can pause all agents at once. (Hamsi)

## Data

- Agents read this repository and its docs, nothing else.
- No customer data, secrets or production dumps in tasks, docs or prompts.
