# Summary

The summary answers “which method of which system failed and how often”. It reads the logs of one environment for a period and counts calls to systems. A call is a request and its response. One request can make several calls.

## How to open it

- On the environment page, before the first search, under the explanation: the “Summary: which system methods fail and how often” link. Every role has it.
- In the project menu, the “Summary” item under “Search”. Roles from Support up have it.

Pick the period at the top: 24 hours, 7 days (the default) or 30 days. A summary is counted for one environment without stands.

## What is in the table

![A 7-day summary: the words about the period, the read part and the table of methods by the number of failures](shot:guide-summary-page)

One row is one system method from the catalog. Calls to methods that are not in the catalog are collected into one row per system host: “Methods not in the catalog”. Rows are ordered by the number of failures.

| Column | What it means |
|---|---|
| Calls | How many calls were seen in the read part of the period. Below the number: how many still await a response |
| Failures | How many calls failed. Below the number, in amber: how many declines |
| Failure share | Failures divided by calls |
| By hour, by day | A bar per hour (for 24 hours) or per day. Grey is calls, red is failures. A short yellow dash at the bottom means this part of the period was not read in time. The tooltip over a bar names the time and the numbers |
| Frequent causes | Up to three failure causes with a count |
| Examples | Up to three requests, failed ones first. The link opens the request page |

The “Download CSV” button saves the table as a file. Declines have their own column there.

## What counts as a failure

Threadline decides the result of a call the same way as on the request page:

1. A catalog outcome rule. The “failure” outcome is a failure, “decline” is a decline. “Processing” is not a failure, the call awaits a response. “Success” and “not an error” are a success.
2. Without a rule, the response signs: HTTP status 400 or higher, or an error in the body. An error rule marked “not an error” makes the call a success, one marked “decline” makes it a decline.
3. A request without a response is a “No response received” failure. If less than 30 seconds are left until the end of the period, the response may still come: such a call awaits a response.

A decline is a normal answer of the system, not a breakdown. So the summary counts declines separately: they are not part of failures, the failure share or frequent causes.

The failure cause is the catalog rule title. Without a rule, Support sees the HTTP status or the code from the response, Business sees “Not described in the catalog”.

## Limits

The summary must not load the log storage. So one count has limits:

- no more than 200,000 lines;
- no more than 2 minutes;
- no more simultaneous storage requests than the storage allows, and one slot is always left to other people.

The period is read in windows: 15 minutes for 24 hours, 2 hours for a week, 6 hours for a month. Windows are read out of order, spread over the period: if a limit is reached earlier, what was read still covers the whole period. If the record format allows it, only request and response lines are read.

Under the summary text it always says how much of the period was read: “The whole period was read” or “Read 120,000 lines, that is 64% of the period; the rest did not fit into the limit”. The numbers are what was seen. Threadline does not extrapolate the unread part, so with a partial read look at the failure share: it barely depends on that.

An administrator changes the limits in the settings file, section `summary`: `maxLines` and `maxSeconds`.

## How long it is kept

A finished summary is kept for 10 minutes and shared by everyone. Whoever opens it within those 10 minutes sees it at once, without reading the logs again. “Refresh” counts again if the summary is more than a minute old. If the catalog or the environment was edited, the summary is counted again.

## Roles

| Role | What is visible |
|---|---|
| Business | System and method names, numbers, causes in catalog words, links to examples. No hosts, HTTP statuses or codes |
| Support and up | Everything, including the system host and the HTTP status or code for failures without a rule |

Everything the summary shows goes through the same mask as the other pages.

## What the summary does not count

- Incoming requests of the project itself. The summary is about calls to systems.
- Records without a correlation_id and a request_id: they cannot be linked to a response.
- Environments with stands.
