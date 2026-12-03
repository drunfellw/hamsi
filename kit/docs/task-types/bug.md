---
label: Bug fix
agent: agents/developer.md
labtest: yes
---
# Bug fix

1. Reproduce it first: write a test that shows the bug and fails. Run it and keep the output.
2. Find the cause. Fix the cause, not the symptom.
3. Run the test again: now it passes. Then run all tests.
4. Write the lab test to the file the brief names (memory/bugfix-lab-test-<KEY>.md):
   - **Bug:** what was wrong, and the steps or command that show it
   - **Test:** the test you added (file and name) and the command that runs it
   - **Before:** the failing output, short
   - **After:** the passing output, short
   - **Cause:** one or two lines
5. Report what you changed and how you checked it. Hamsi does not take the report without the lab test.
