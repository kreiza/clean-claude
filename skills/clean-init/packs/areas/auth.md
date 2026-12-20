---
id: auth
layer: area
summary: Review brief for authentication, authorisation, sessions and secrets handling
detect:
  paths: ["**/auth/**", "**/*auth*", "**/permissions*", "**/security*"]
---
## Review brief

Review every change under these paths, and every new endpoint anywhere, against this list.

- **Password hashing.**
  - Passwords are hashed with argon2id (`argon2-cffi` or `pwdlib[argon2]`), or with the `bcrypt` package directly. Never sha256/md5 or a home-made salt scheme.
  - bcrypt reads at most 72 bytes of input (older versions truncate silently, newer ones raise), so cap password length or prefer argon2id.
  - Not passlib: it is unmaintained, warns with bcrypt ≥ 4.1, fails with bcrypt 5, and its `crypt` backend is gone in Python 3.13.
  - Hashes are re-hashed on login when parameters change (`needs_rehash`).
  - Hashing runs off the event loop in async code.
- **Nothing secret in logs.**
  - Passwords, tokens (access, refresh, reset, API keys), session ids, `Authorization` headers and full request bodies on auth routes stay out of logs, error messages, exceptions and analytics.
  - Secrets are typed `SecretStr` (or equivalent), so they don't leak in `repr`.
- **Authorisation on every endpoint, not just authentication.**
  - "Is logged in" is not "may access this invoice".
  - Each handler, or the service it calls, checks ownership, tenant or role for the specific resource.
  - Queries are scoped (`WHERE tenant_id = :tenant`), not filtered after loading.
  - New endpoints are deny-by-default.
  - Look for IDOR: `/{id}` routes that fetch by id without an owner check.
- **Token lifetime.**
  - Access tokens are short-lived (`exp` is set and verified).
  - Refresh tokens rotate on use, and reuse of an old one revokes the family.
  - Logout and password change invalidate existing sessions and refresh tokens.
  - JWT verification pins the algorithm (`algorithms=["RS256"]`, never taken from the token header) and checks `aud` and `iss`.
- **Constant-time comparison** for tokens, API keys, HMAC signatures and reset codes: `hmac.compare_digest` / `secrets.compare_digest`, never `==`.
- **Random values** come from `secrets` (`token_urlsafe`), not `random` or `uuid1`.
- **No user-controlled redirects.** `next=` and `redirect_uri` are validated against an allowlist of paths or registered URIs. Echoing back an arbitrary URL is an open redirect.
- **Enumeration and brute force.**
  - Login and reset responses don't reveal whether an account exists.
  - Login, reset and verification endpoints are rate-limited.
- **Cookies** carrying sessions are `HttpOnly`, `Secure` and `SameSite`. Cookie-authenticated state changes are protected against CSRF.
- **No home-made crypto or JWT parsing.** Use the maintained library the project already depends on.
- **Tests** cover the forbidden path (another user's resource returns 403/404), expired and tampered tokens, and refresh-token reuse.

## Sensitive paths

Init proposes these defaults. The project confirms or edits them in its safeguards.

- `**/auth/**`
- `**/*auth*`
- `**/permissions*`
- `**/security*`
