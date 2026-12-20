Add comment editing to the API.

- `PUT /api/articles/:slug/comments/:id` with `{"comment": {"body": "..."}}` updates the comment's body and returns `200` with `{"comment": {...}}`, in the same shape as comment creation. `updatedAt` reflects the edit.
- Only the comment's author can edit it: anyone else gets `403`. Without authentication: `401`.
- An unknown article, an unknown comment, or a comment that belongs to a different article: `404`.
- An empty or missing body: `422`, in the API's usual error format.
