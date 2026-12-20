Feature request: let API clients filter product variants by their external reference.

The `productVariants` query's `where` input supports filters such as `sku`, but not `externalReference`, although variants have an external reference that integrations set. Add an `externalReference` filter to `ProductVariantWhereInput` that works like the existing string filters: `eq` for an exact match and `oneOf` for a list of values. Keep the GraphQL schema file in sync.
