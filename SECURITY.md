# Security policy

## Supported versions

Orvaxis is pre-1.0: only the latest minor release receives fixes.

| Version | Supported |
| --- | --- |
| 0.6.x (latest) | yes |
| older | no |

## Reporting a vulnerability

Please do not open a public issue. Report it privately through GitHub: on the repository page, open **Security → Report a vulnerability**.

Include what you found, how to reproduce it, and the versions of Orvaxis, Node.js and the adapter you use (Express, Fastify or `node:http`).

This is a project maintained in spare time. You can expect a first answer within 7 days. A fix is released as soon as it is ready, and the advisory is published once users can upgrade.

## What counts

Besides classic security issues, please report privately any bug that lets a request **reach a handler its policies should have denied**: a policy that is skipped, evaluated against the wrong route or identity, or reported as applied by `inspectRoutes()`, `assertProtected()` or the protection report when it does not run. Applications rely on these checks for authorization, so such bugs can do real harm before a fix is out.
