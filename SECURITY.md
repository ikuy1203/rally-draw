# Security Policy

## Supported Versions

Only the latest released version and the live production deployment ([https://rallydraw.ikuy1203.com](https://rallydraw.ikuy1203.com)) are actively supported with security updates.

| Version | Supported          |
| ------- | ------------------ |
| 1.x     | :white_check_mark: |
| < 1.0   | :x:                |

## Reporting a Vulnerability

Please **do not** report security vulnerabilities through public GitHub Issues, discussions, or pull requests.

Instead, please report them privately via **GitHub Private Vulnerability Reporting**:

- [Report a vulnerability](https://github.com/ikuy1203/rally-draw/security/advisories/new)

When submitting a report, please include as much of the following as possible:

- A clear description of the vulnerability and its potential impact.
- Step-by-step reproduction instructions, proof-of-concept URLs, or payloads.
- Affected browser, OS, or PWA installation context (if applicable).

We aim to acknowledge reports within 5 business days and coordinate a fix and disclosure timeline once confirmed.

## Security & Privacy Architecture

Rally Draw is a client-side offline-first PWA with no backend database or user accounts:

- **Local Persistence**: Session state is stored only in browser `localStorage` (`rally-draw-session`).
- **Client-Side Share Links**: Session sharing encodes snapshots in the URL fragment (`/match#share=<token>`), which browsers do not transmit in HTTP requests, keeping custom player names and match scores out of hosting and proxy access logs.
- **HTTP Security Headers**: Production responses (`vercel.json`) enforce a strict `Content-Security-Policy`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, and restrictive `Permissions-Policy`.
- **Untrusted Share Input Validation**: Decoded share payloads (`src/state/urlCodec/`) undergo strict schema, bounds, and prototype-pollution checks before touching application state.
