Bug report: searching products with a backslash in the search text crashes the API.

`products(search: "foo\\bar")` (a literal backslash anywhere in the search string) returns an HTTP 500: PostgreSQL rejects the generated full-text query. Search text with a backslash should be handled like other special characters the search already copes with, and the query should return results normally instead of failing.
