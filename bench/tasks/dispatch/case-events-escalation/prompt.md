When a case is escalated to an incident, copy the case's timeline events to the new incident.

- Add `copy_case_events_to_incident(case, incident, db_session)` to `dispatch/case/flows.py`, and call it from the escalation flow.
- Each copied event keeps the original's description, individual, start and end times, details, type, owner and pinned flag.
- The copy's source is `"<original source> (copied from <case name>)"`.
- If the case has no events, do nothing.
