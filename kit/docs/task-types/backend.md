---
label: Backend
agent: agents/developer.md
---
# Backend

1. Find the endpoint, service or job and its tests. Follow how the code around it works.
2. Keep the API contract: no breaking change unless the task asks for one.
3. A database change is a migration that only moves forward. Say in the report how to undo it.
4. Validate input, check permissions, never log secrets.
5. Add tests for the normal case and an error case. Run them, then all tests.
