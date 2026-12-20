Bug report: `limit` and `offset` on the article list endpoints are silently ignored when they're invalid.

`GET /api/articles?limit=abc` returns the default page as if nothing was wrong, `limit=-5` and `offset=-1` are passed through or ignored, and `limit=100000` returns everything. `GET /api/articles/feed` has the same problem.

Fix both endpoints: `limit` must be an integer from 1 to 100 (default 10) and `offset` an integer of 0 or more (default 0). Invalid values get a `422` response in the API's usual error format (`{"errors": {"<param>": ["..."]}}`), naming the parameter.
