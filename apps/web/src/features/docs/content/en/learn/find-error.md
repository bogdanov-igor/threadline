# Find the reason for an error by request ID

**For:** Support, Developer, Analyst.

**Task:** a ticket has a request ID. You need to understand what happened.

1. Paste the request ID into the search field and press Enter. Choose “24 h” and click “Find”.

   ![Search bar: a label with the request ID in the field, “24 h” selected, with numbers marking the field, the period and “Find”](shot:learn-find-paste)

2. The list has one request. Click its row.

   ![One found request with the “Decline” status and the reason in the “Outcome” column](shot:learn-find-results)

3. The request page opens. Threadline has already selected the step that decided the outcome. Here a system refused for a business reason: the step is amber with the word “Decline”. With a failure the step is red and shows where it broke.

   ![Request page: a diagram with an amber “Decline” step, the panel on the right](shot:learn-find-request)

4. Read the bar above the diagram: one sentence on what the request did, which system responded what at which step, and how it ended. For a decline the bar is amber, for a failure it is red. “What to do” is right under it, and on the right it says whose error it is.

   ![Amber bar: the request sentence with “Not enough money in the customer's account”, the system, the step and “the operation was declined”, “What to do” under it, “External system error” on the right](shot:learn-find-reason)

5. If you need to see the proof, click the “Response” row in “Step data” in the panel on the right. The response body opens in a large window. The red line shows where the reason was taken from.

   ![The large window: the response body, with the line holding the reason highlighted in red](shot:learn-find-body)

## What you should get

You know three things: what happened, in which system and what to do next.

If the request was not found, set the period with “Custom” and check the environment. If the bar above the diagram is grey and says that all steps passed, the request has no errors.
