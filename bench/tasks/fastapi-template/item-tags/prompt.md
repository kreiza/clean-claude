Add tags to items in the backend API.

- Users can set `tags` (a list of strings) when creating an item and when updating it.
- Every item response includes `tags`, in alphabetical order. An item without tags has `tags: []`.
- Tags are case-insensitive: trim them and store them lowercased. Duplicates on one item collapse into one.
- Each tag is 1–30 characters after trimming, and an item has at most 10 tags. Anything else is rejected with 422.
- `GET /api/v1/items/?tag=<name>` returns only the current user's items with that tag (all items for superusers), matched case-insensitively. `count` reflects the filter.
- Updating an item with `tags` replaces its tags. Omitting `tags` leaves them unchanged.
- Include the database migration. The frontend is out of scope.
