// Repository layer (ADR-006): the only way the API touches the database.
// Route handlers never import Drizzle directly. Repositories arrive in S3.
export {};
