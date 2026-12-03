---
label: UI change
agent: agents/developer.md
design: yes
---
# UI change

**Design**, when the brief says "Your job now: the design". Show the change before you build it,
in one self-contained HTML file at the path the brief names.

- Start from the screen as it is now: its colours, fonts, spacing and components.
- Show the change and the states it touches: empty, loading, error, full.
- Open it, check it against the task and fix what is off. A person approves it in Hamsi.

**Build**, in any other brief: the approved design, or the change itself when there is no design step.

1. Find the screen and the components it uses. Change them; don't copy them.
2. Keep the app's look and wording.
3. Check it where it runs (browser, simulator or device): small and large screens, empty and error states.
4. Run the UI tests. Report what changed, how you checked it, and where it differs from the design.
