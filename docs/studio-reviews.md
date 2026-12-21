# Studio specialist reviews, IT templates and source retries

## Specialist reviews
In Studio → Open canvas, start from the **Incident handoff** or **Release
readiness** template, select the Agent review node and choose a specialist.
Each review uses one of the eight model calls allowed per path, running the
specialist's instructions on the workflow model — without agent tools,
delegation or private memory. Finish the path with a Model node to return the
result. Access and the saved specialist version are checked at save and run
time; if a specialist changes, reselect it, review the task and save a new
workflow revision.

## Source retries
HTTP GET and Parallel nodes default to zero retries; choose up to two retries
per source for response-header timeouts or HTTP 408, 429, 500, 502, 503, 504
(waiting 0.5s, then 1s). Successful parallel reads are preserved; exhausting
retries stops the workflow.
