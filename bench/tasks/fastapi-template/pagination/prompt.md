Bug report: the list endpoints accept any pagination values.

`GET /api/v1/items/?skip=-1` returns a 500 error, and `GET /api/v1/items/?limit=100000` dumps every row in one response. `GET /api/v1/users/` has the same problem.

Fix it for both endpoints: `skip` must be 0 or more, and `limit` must be between 1 and 100 (default stays 100). Invalid values should get a 422 response, not a 500.
