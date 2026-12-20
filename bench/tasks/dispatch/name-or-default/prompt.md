Bug report: `get_by_name_or_default` doesn't fall back to the default.

When it's given a name that doesn't exist, it raises a "not found" error instead of returning the default. For example, creating a signal whose case priority name doesn't match any priority fails with "Case priority not found" rather than using the project's default case priority.

Expected: a missing or unknown name falls back to the default. The "no default defined" error is raised only when there is no default either.

Several services have a `get_by_name_or_default` with this behaviour. Fix all of them.
