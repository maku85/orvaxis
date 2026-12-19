# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.6.2] - 2026-12-19

### Fixed

- **`node:http` adapter: the timeout did not cover reading the request body** — the body was read before the deadline started, so a client sending it slowly held the request until Node's own `requestTimeout` (300 s by default), whatever the adapter's `timeout`. Reading the body now counts toward the deadline: the client gets the timeout status (`503` by default), the handler does not run, and the connection is closed, as it is for any error answered before the body was fully read (a `413` included).

## [0.6.1] - 2026-12-19

### Security

- **A `HEAD` request skipped policies scoped to `GET`** — a `HEAD` request to a `GET` route runs that route's handler, but a policy with `scope: { method: "GET" }` compared the request method (`HEAD`) with the scope and was skipped. The handler ran without the policy and the response revealed headers such as `Content-Length`. Such a policy now applies to `HEAD` requests served by the `GET` route, also in the Express policy guard. `inspectRoutes()` reports it as `always` instead of `conditional` (`method-alias`), so `denyByDefault` and `unprotectedRoutes()` count it as coverage, and a protection report baseline shows it as strengthened, never as a violation. `unprotectedRoutes()` already listed these routes, so applications with `denyByDefault: true` were not affected.

### Changed

- **Documentation site on VitePress 2.0 (alpha.21, pinned)** — the 1.x line has had no release since August 2025 and bundles vite 5, which has unpatched advisories. Only the docs build changes; the package is unaffected.

- **Dev dependencies refreshed** — Express 5.3, Fastify 5.12, Vitest 4.1.12, Biome 2.6, TypeScript 7 and the lockfile; the build output is unchanged except for quote style in one declaration file; `vite` is now declared as the dev dependency Vitest requires as a peer. The adapters are tested against these versions.
- **Releases are published by GitHub Actions with npm trusted publishing** — pushing a `vX.Y.Z` tag runs every CI check again and publishes with provenance; no npm token is stored. Pre-releases now go to the `next` dist-tag. `scripts/release.sh` and the `release*` scripts are removed; see `RELEASING.md`.
- **Tooling** — `pnpm check` now runs type-check, lint and tests (the Biome check alone is `pnpm lint`), `pnpm typecheck` replaces `pnpm tsc --noEmit`, and `exports` includes `./package.json`. CI tests Node 22.13.0, 24 and 26 and reports one `CI passed` check. `check:quickstart` no longer hangs on Linux after passing: it now stops the whole `npx tsx` process group, not only `npx`.

### Fixed

- **`corsPlugin` refused every other request with a global RegExp origin** — a RegExp with the `g` or `y` flag keeps `lastIndex` between calls, so the same allowed origin alternated between allowed and refused. `lastIndex` is now reset around each test, as policy path scopes already did.
- **Query parsing guide was wrong for Express 5** — the adapters guide said Express parses `filter[status]=active` into a nested object by default. That is true only for Express 4: Express 5 defaults to the `simple` parser and keeps the literal key. The guide and its test now cover both majors.

## [0.6.0] - 2026-10-22

### Added

- **RFC 9457 Problem Details and a central error mapper** — the adapters (`node`, Express, Fastify and the Express policy guard) accept `errorFormat: "problem"` to answer with `application/problem+json` (`type`, `title`, `status`, `detail`, plus `code`, `requestId` and `details` as extensions), `problemTypeBase` to build `type` from an error `code`, and `mapError(err, info)`, one function called for every error in either format that can change the status, message, code, details, `type`, `title`, headers and extra members (reserved members are never replaced; a throwing mapper is logged and ignored). Errors from Express's and Fastify's own request handling use it too. All adapters now render errors through the exported `renderError` / `sendRenderedError`. `generateOpenApiDocument` takes `errorFormat` to document `ProblemDetails` instead of `ErrorResponse`. The default stays the existing envelope, byte for byte. The `node:http` adapter's `json()` no longer overwrites a `Content-Type` already set.

- **Nested groups and per-route options** — `app.group()` accepts `groups`: a child's `prefix` is appended to its parent's and it inherits the parent's middleware, policies (ancestors first, one `group` layer ordered by `priority`), `timeout` and `bodyLimit`; `routes` may be omitted on a parent. Routes and groups accept `timeout` (ms, `0` disables) and `bodyLimit` (bytes), the route over its group over its parent. The three adapters and the Express policy guard apply `timeout` per route; the `node:http` adapter enforces `bodyLimit` exactly, and on Express and Fastify it can only lower the framework's own limit (checked against `Content-Length`, or the serialized body when chunked) and answers `413` `BODY_TOO_LARGE` before policies run. New `app.routeSettings({ method, path })` resolves them. Invalid values and prefixes are rejected at registration; a top-level group is still stored as declared.

- **Standard Schema validators and automatic JSON Schema for OpenAPI** — `route.schema` and `route.responses` accept any [Standard Schema](https://standardschema.dev) (`~standard`, implemented by Zod 3.24+, Valibot, ArkType and others) as well as objects with a `parse` method; `~standard` is used when both exist. Request validation awaits an asynchronous `validate` (so Zod async refinements work), issue paths are normalized to plain strings and numbers in the 422 `details`, and `defineRoute()` infers handler types from `~standard.types.output`. Response schemas stay synchronous and an asynchronous one fails with a clear error. `generateOpenApiDocument` no longer needs `schemaConverter` for validators that implement Standard JSON Schema (Zod 4): it uses their input shape for requests and output shape for responses (JSON Schema 2020-12, without the root `$schema`); an explicit converter still wins, and a validator that cannot describe itself raises naming the route and field. Existing `parse`-based validators and converters work unchanged. `SchemaField` is now a union, which code that called `schema.parse` directly on it must narrow.

- **Native `node:http` adapter (`orvaxis/node`)** — `createNodeServer(app, options)` serves an app with Node's own HTTP server, without Express or Fastify and without a peer dependency. It parses JSON bodies (`bodyLimit`, default 1 MiB, `413`/`400` errors), query strings, and supports request IDs, the error envelope, `timeout`/`timeoutStatus`, disconnect and shutdown signals, streaming, `denyByDefault` at `listen()` and plugin `onClose`; `server` attaches it to your own `http`/`https` server. The shared adapter behavior tests run against it, and `pnpm check:package` serves an app through the packed `orvaxis/node` in the peer-less consumer.
- **Deny by default** — `new Orvaxis({ denyByDefault: true })` makes a route that is not `public: true` and has no policy that always applies an error: `listen()` on the Express and Fastify adapters rejects with a `TypeError` listing the routes, and a request that reaches one anyway fails with `500` (`ROUTE_UNPROTECTED`) without running its handler. Routes accept `public: true` (reported by `inspectRoutes()`), and `app.unprotectedRoutes()` / `app.assertProtected()` run the same check without enabling the option. Coverage uses the static policy analysis of `inspectRoutes()`: a policy whose scope depends on the request does not count. Off by default.

- **Plugins can wrap a request or its handler (`ctx.around`)** — `PluginContext.around("request" | "handler", fn)` runs `fn(ctx, next)` around the whole execution or only the route handler, so a plugin can keep an `AsyncLocalStorage`-based context active while the stage runs. A wrapper that does not call `next()`, or calls it twice, fails the request with a clear error.

### Changed

- **README reorganized around verifiable authorization** — it now opens with what you can see, test and diff (protected routes, regressions against a baseline, why a request was denied), then the quickstart, guarding an existing Express route, the CI check and server-less testing; the full runtime is a compact reference. Removed the repository tree and the duplicated capability tables, fixed the Fastify example to read `ctx.params`, and replaced "Not yet recommended for production" with a pre-1.0 stability statement. The tagline and package description are unchanged.
- **Internal: one middleware runner and one request setup** — `Pipeline` and the group/route middleware chains shared two identical copies of the `next()` runner; both now use `composeMiddleware`. `Runtime.execute` and `Runtime.authorize` shared the request setup and the global, group and route policy evaluation; each now has a single implementation. No behavior change.

### Fixed

- **`ctx.logs` overflow warning ignored the configured logger** — reaching the `logsMaxSize` cap always wrote to `console.warn`, so applications with a structured logger got an unstructured line outside it. The warning now goes to the `logger` option (its `warn` method; `Logger` gains an optional `warn`, with `error` used when absent), and a throwing logger can no longer make `ctx.logs.push` fail. With the default `console` the output is unchanged.
- **`otelPlugin` did not activate its spans** — spans were created but never made the active OpenTelemetry context, so spans started by instrumented libraries or `startActiveSpan` inside policies, middleware and handlers were not children of `orvaxis.handler` (they started new traces). The root span is now created in the `request` wrapper, before `onRequest` hooks run, and active for the whole request; `orvaxis.handler` is active inside the handler. The span tree and names are unchanged, and the span now also exists for requests that fail request validation. Requires a registered context manager, which the OpenTelemetry SDK provides.
- **A real plugin API** — `PluginContext` now exposes `addPolicy`, `use` and `onClose` next to `hooks.on`, and a plugin may declare `dependsOn`. Until now the type listed only `hooks` while the runtime passed itself, so plugins could reach everything; they now receive a restricted object (`Runtime.createPluginContext()`). A missing dependency or a duplicate name throws before `apply` runs, and a plugin whose `apply` throws is no longer listed as registered. New `app.close()` runs the `onClose` handlers, last registered first; the Express and Fastify adapters call it at the end of `close()` and only log a failing handler. Plugins that only use `hooks.on` are unaffected; code that called `plugin.apply(runtime)` directly must pass `runtime.createPluginContext()`.
- **`app.authenticate()` and `ctx.identity`** — one function that identifies the caller runs after routing and before every policy (also in `app.authorize()` and the Express policy guard). Return the identity, `null` for anonymous, or throw an `HttpError` to reject. Policies and handlers read `ctx.identity`, whose fields you declare by augmenting the exported `OrvaxisIdentity` interface, instead of an untyped value copied into `ctx.meta` by an earlier policy. The trace gains an `AUTHENTICATE` event (outcome only). Purely additive: policies that use `modify` keep working.

### Fixed

- **`corsPlugin` accepted an unusable configuration and mishandled `Vary`** — `credentials: true` with the default or `"*"` origin produced responses browsers always reject; it now throws a `TypeError` at registration. `Vary: Origin` replaced any `Vary` set earlier and was missing when the request origin was refused, which lets a shared cache serve a refused answer to an allowed origin; it is now appended, always present with a non-wildcard origin, and a reflected `Access-Control-Request-Headers` is added too. `OrvaxisResponse` gains an optional `getHeader(name)`, implemented by both adapters and `createMockResponse`; custom adapters without it fall back to setting `Vary` alone.
- **Request timeouts answered `408`** — a deadline expiring on the server was reported as `408 Request Timeout`, which says the client was slow and invites blind retries. The adapters now answer `503` and the new `timeoutStatus` option sets another status (for example `504`). Clients or alerts that match on `408` must be updated.
- **Express adapter did not parse request bodies, unlike Fastify** — with the app created by `createExpressServer(app)`, `ctx.req.body` was always `undefined`, so the same code behaved differently per adapter and a typed `body` schema failed every request. The adapter now registers `express.json()` when it creates the Express app, with a new `bodyParser` option (`{ limit }` or `false`). An Express app you pass in is untouched unless you set `bodyParser`, so existing setups behave as before. A route that relied on receiving no body from the default app now receives the parsed JSON.
- **Request IDs were unvalidated and, on Fastify, not unique** — the adapters used the incoming `X-Request-ID` as is, with no length or character limit, and it then reached logs, traces, OpenTelemetry attributes and the response header; Fastify fell back to its per-process counter (`req-1`, `req-2`, …), which repeats across instances and restarts. An incoming ID is now used only when it is 1–128 characters of `A-Za-z0-9._-`; otherwise, and when absent, a UUID is generated. New `trustRequestId: false` option ignores incoming IDs entirely. `resolveRequestId` is exported for custom adapters.
- **Fastify adapter merged several `Set-Cookie` headers into one** — `ctx.res.setHeader(name, [..])` joined array values with `", "`, so two cookies became a single malformed header and browsers kept at most one. Array values are now passed through, as the Express adapter already did.
- **A denial without a reason revealed the policy name** — the fallback message was `Blocked by <policy name>`, sent to the client. It is now the standard text of the status (`Forbidden` for 403, `Unauthorized` for 401, and so on). The policy name stays on `HttpError.policyName` and in the trace. A `reason` you set on a policy is still sent to the client as before, so keep it free of internal details.
- **Error responses leaked `code` and `details` of any error** — `buildErrorBody` copied `err.code` and `err.details` from every thrown error, so in production a database or HTTP-client error reached the client with fields such as `ER_ACCESS_DENIED` and an internal host. Only `HttpError` now contributes `code` and `details`; the framework's own request-parsing errors keep their `code` (not `details`). Applications that threw plain errors carrying `code` or `details` on purpose must throw `HttpError` instead.
- **Policy scopes could be bypassed with repeated slashes** — the router collapses `//` to `/` before matching, but policy `scope.path` (string, RegExp and predicate) was tested against the raw path, so `GET //admin/users` reached the `/admin` route without running a policy scoped to `/admin`. Scopes now see the same normalized path as the router. Upgrade if you rely on path-scoped policies for authorization.

## [0.5.1] - 2026-10-07

### Changed

- **Documentation reflects the published 0.5.0** — the 0.4.0 → 0.5.0 migration guide is new (`/migration/0.4.0-to-0.5.0`), `/migration/next` now says there are no unreleased behavior changes, and the pages and example catalog that marked features as "unreleased" or "main only" now say "since 0.5.0".

## [0.5.0] - 2026-10-07

### Changed

- **Testing guide and examples catalog** — `/guide/testing` presents `testRequest` over success, invalid input, middleware, a handler error and streaming with real tests (`examples/testing/`), keeps permission matrices and static requirements as distinct tools, and shows a policy that is attached but wrong passing the static check and failing the matrix. `/examples/` is regrouped into Start, Execution, Policies, Types and contracts, Observability, HTTP and streaming, and Testing and CI, with each example's command, port, expected output and needs, and marks the ones that depend on `main`. `pnpm test:examples` starts every listed example and checks the documented answers; it runs in CI and in the release checks. All server examples honor `PORT`.
- **HTTP guides completed** — `/guide/http-adapters` now covers choosing and installing an adapter, creating servers and their options and defaults, how each adapter coexists with your own routes (Express routes registered after `createExpressServer` are never reached; Fastify routes win for their own paths), body parsing and who rejects what, and that a Fastify instance cannot be reopened after `close()`. `/guide/timeouts-and-shutdown` separates the three reasons `ctx.req.signal` aborts, what is a notification versus what is enforced, and shows results observed on both adapters; `/guide/streaming` documents SSE, NDJSON and file streaming, where the request timer stops, and the response-contract restriction. New runnable examples: `graceful-shutdown.ts` (SIGTERM/SIGINT) and `http-lifecycle.ts`. `tests/httpGuides.test.ts` compares the printed results with the runtime and runs the signal example end to end.
- **`app.group()` accepts typed handlers** — `Orvaxis.group` is now generic over the state and meta types, so handlers, middleware and policies annotated with `OrvaxisContext<AppState, AppMeta>` type-check when registered (previously only the default context was assignable under `strictFunctionTypes`, and `examples/typed-context.ts` did not compile once it was type-checked). Runtime behavior is unchanged.
- **Observability, plugin and context guides** — new pages for observability (`/guide/observability`: the trace, a runtime that is not the HTTP response, custom events, the debug layer, policy-decision modes and their limits, `loggerPlugin` records with a clear statement that logged paths and error messages are not redacted, request IDs, and who controls each kind of data), plugins (`/guide/plugins`: the `PluginContext` contract, which exposes only `hooks.on`, a custom plugin, and the five built-in plugins), request context (`/guide/request-context`: `state`, `meta`, `params`, `logs`, `getContext()` and isolation) and OpenTelemetry (`/guide/opentelemetry`: the span tree, attributes, how errors and policy denials are recorded, propagation, and local use versus export, which needs your own SDK and collector). New runnable examples `observability.ts`, `otel-local.ts` (a recording tracer, no infrastructure) and `custom-plugin.ts`; `typed-context.ts` is now importable. The records they print are compared with the runtime by `tests/observabilityGuides.test.ts`.
- **Contract guides** — new pages for typed input validation (`/guide/typed-validation`: `.parse()` validators, input versus processed values, `defineRoute()` types, the 422 error envelope, configuration errors, and post-validation policies that never see invalid data), response contracts (`/guide/response-contracts`: schema chosen by status, transforms, strict versus warn, `onViolation`, adapter-error and streaming boundaries), OpenAPI export (`/guide/openapi`: a minimal runnable example, the converter contract, what 0.4.0 does versus `main`), and a contracts API reference (`/reference/contracts`). Every JSON result they print is produced by `examples/contracts.ts` and `examples/openapi-export.ts` and compared with the runtime by `tests/contractGuides.test.ts`.
- **Execution guides** — new pages explain how a request runs (`/guide/execution-model`), routing and groups including wildcards, precedence, HEAD, OPTIONS, 404 and 405 (`/guide/routing-and-groups`), and middleware and hooks (`/guide/middleware-and-hooks`): what each hook may do, what still runs after a denial, a short-circuit or an error, the contract of `next()`, and a feature gate written as an ordinary policy. The orders they print are produced by `examples/execution-order.ts` and compared with the runtime by `tests/executionGuides.test.ts`; code blocks are tied to examples by `pnpm check:snippets`. A sentence in the core concepts reference that said `beforeHandler` does not fire when the handler throws is corrected.
- **Documentation home and navigation cover the whole runtime** — the home now presents structured, observable and testable execution (Express and Fastify as transport) with six areas, each with a benefit and a link: lifecycle and routing, policies, typed contracts and OpenAPI, observability, testing and CI, and streaming and request handling. It keeps direct access to Diagnose a 403, adds a path for an existing Express route, and contrasts the full runtime with the incremental Express guard in a table. Navigation and one shared sidebar are organized as Start, Execution, Contracts, Observability, HTTP, Test and CI, and Reference.
- **Consistent product description and lighter assets** — the npm description, the site's `<meta>` and link-preview tags, and the README tagline now say the same thing (one source: `package.json`), the npm keywords cover lifecycle, validation, OpenAPI, tracing and testing, and `bugs` points to the issue tracker. The 1.5 MB PNG banner (stored twice) is now one 81 kB WebP used by the README (loaded from `raw.githubusercontent.com`, so GitHub and npm show the same file) and the site, and every site page has canonical, Open Graph and Twitter tags with absolute URLs, a 1200×630 preview image and a sitemap. `pnpm check:docs-assets` verifies the tags, the image and the sitemap in the build.
- **Trace demo explains why a request stopped** — the documentation demo now has six single-purpose scenarios (allowed, denied, policy evaluation error, validation failure, handler error, truncated trace) and twenty multi-tenant combinations of five fixture identities and four resources. Every fact shown (route template, terminal policy and its ID, handler executed or not, truncation) comes from `buildRequestReport()`. Each scenario links its source and test and shows a copyable command, and `pnpm exec tsx examples/policy-diagnostics.ts <id>` replays one with its JSON report. The site build fails when a scenario no longer produces its expected result, when a tenant combination disagrees with the permission matrix, or when the generated data contains request values, API keys, denial reasons or error messages. The explorer is keyboard operable, never relies on color alone, and states that it only selects generated fixtures.
- **One verified onboarding path** — the README is slimmer: adapter details, timeouts and shutdown, streaming, and testing now have their own guide pages (`/guide/http-adapters`, `/guide/timeouts-and-shutdown`, `/guide/streaming`, `/guide/testing`) with the text moved unchanged. The quickstart is a single sequence (create a project, install `orvaxis express` and the dev tools, save `server.ts`, run `npx tsx server.ts`, three requests). Code blocks marked with `<!-- snippet: examples/... -->` must equal their runnable example (`pnpm check:snippets`), and `pnpm check:quickstart` runs the README quickstart in a clean project against the packed package; both run in CI and in the release checks. The existing-route guide now ends at an explained 403 (`explainDenial`) and states what the guard does not do.
- **Migration guide address** — the 0.3.1 → 0.4.0 guide is now `/migration/0.3.1-to-0.4.0`; `/migration/next` stays valid and lists the unreleased changes on `main`. Pages that describe main-only behavior say so.
- **Recoverable release process** — `scripts/release.sh` now validates the bump, dist-tag, branch, sync with `origin`, npm authentication and the next version (not tagged, not on the registry) before changing anything, then prepares locally, publishes the exact verified tarball, and only afterwards pushes the branch and the single release tag. Previously the commit and every local tag were pushed before `npm publish`, so a failed publish left a public tag without a package. New `--check-only`, `--prepare-only` and `--resume` modes, an empty changelog section is rejected, and the recovery steps are documented in CONTRIBUTING.md. Tests run the real script against local git repositories with a stubbed `npm publish`.
- **OpenAPI export no longer approximates or overwrites** — `generateOpenApiDocument` now raises a contextual `TypeError` for wildcard routes (previously emitted as a bogus path such as `/files/*rest`), for HTTP methods it cannot describe (previously skipped silently), and for collisions (same operation twice, or templates differing only in parameter names). Parameter names with characters such as `-` or `.` are translated correctly. Converter output with local `$ref`s (for example `#/$defs/x`) is rejected because it cannot resolve inside the document. To keep a wildcard or internal route out of the document, pass `exclude: (route) => route.path.includes("*")`.

### Added

- **Reliable benchmark comparison** — `pnpm bench:compare` reads vitest's structured JSON output instead of parsing terminal text and exits non-zero (2) for empty or invalid results, an empty or old-format baseline, missing baseline cases, an invalid threshold, or runs that differ in Node major version, platform, architecture or runner; regressions exit 1. Baselines record commit, Node, platform, architecture, CPU, runner, units and command, and are ignored by Git. New `trace.bench.ts` (modes × allow/deny × policy count, truncation, priority sorting) and `http.bench.ts` (real loopback requests) separate microbenchmarks from the HTTP scenario. The parser and decision logic are covered by `tests/benchCompare.test.ts`.
- **OpenAPI route metadata and options** — routes accept an optional `openapi` object (`operationId`, `summary`, `description`, `tags`, `deprecated`, an optional `body` with `mediaType`, and per-status `description`/`mediaType`); `generateOpenApiDocument` accepts `exclude` and `componentSchemas`. Defaults and existing output are unchanged without them. `examples/openapi-export.ts` is validated against OpenAPI 3.1 in the test suite with a development-only validator.
- **Installed-tarball package check** — `pnpm check:package` now runs `npm pack`, validates the tarball (whitelist, export targets, size budgets) and installs only that tarball into isolated temporary consumers: without peers, with Express 4, and with Express 5, Fastify 5 and OpenTelemetry. Every subpath is exercised through CJS, ESM and NodeNext types, and importing an integration subpath without its peer is asserted to fail naming the missing package.
- **HTTP compatibility matrix** — `pnpm test:compat` runs the adapter tests over real sockets against Express 4, Express 5 and Fastify 5 (allow/deny, policy errors, HEAD, mounted guard prefix, responses already sent, timeout and disconnect with late-finishing policies), `pnpm typecheck:compat` checks the Express adapter against `@types/express` 4, CI runs both on Node 22.13.0 and 24, and coverage now includes `http/**` and `openapi/**` with per-area floors.
- **Route protection report and baseline diff** — `orvaxis/testing` exports `buildProtectionReport`, `diffProtectionReports` and Markdown formatters. The report is deterministic, static JSON of each route's policies (layer, phase, scope, always/conditional/never); the diff lists added and removed routes and policies and changed scopes, phases or applicability, ignoring reordering. Changes are informational: only the `failOn` kinds (`policy-removed`, `policy-weakened`) fail. `pnpm check:protection` and a CI artifact demonstrate it on the tenant demo.
- **Serializable request report** — `buildRequestReport(ctx, options?)` returns a versioned JSON object with method, full route template, outcome, sent status, duration, handler state, terminal decision (including its policy ID) and trace truncation. Unknown facts are reported as unknown rather than inferred, and request values, headers, bodies, stacks, error messages and `ctx.meta` are never copied; request ID and redacted reasons are opt-in. `buildExecutionSummary().policyTrace` also reports the collection `mode`.
- **Policy declaration IDs in traces** — `POLICY_DECISION` events now carry `policyId` and `declarationIndex`, and `formatExecutionSummary` prints the terminal policy's ID. `policyId` (`layer:index`) is the same value as `PolicyInspection.id` from `inspectRoutes()`, so a decision maps to the static report even with duplicate names or reused policy objects. Existing fields, including `policy` (the name) and `order`, are unchanged; the inspector IDs keep their previous values.

### Fixed

- **Request timeouts answered `408`** — a deadline expiring on the server was reported as `408 Request Timeout`, which says the client was slow and invites blind retries. The adapters now answer `503` and the new `timeoutStatus` option sets another status (for example `504`). Clients or alerts that match on `408` must be updated.
- **`examples/graceful-shutdown.ts` was cut off under `tsx` on Node 24** — it registered its signal handlers with `process.once`; under `tsx` the process was then exited with status 143 right after the first handler ran, before `close()` could end the in-flight stream. It uses `process.on` (the `closing` flag already prevents a second close), and the guide says why.
- **`examples/schema-validation.ts` rejected every valid request** — the example never registered a JSON body parser, so `ctx.req.body` was undefined and `curl -d '{"name":"Alice","age":30}'` returned 422 instead of the documented 201. It now registers `express.json()` before the adapter.
- **Fastify shutdown now honors `shutdownTimeout` for streamed responses** — Fastify stops tracking a response once the adapter hijacks it to stream, so `close()` returned at once and never cut off a stream that outlived the deadline (a stream that took four seconds simply kept going). Fastify's `close()` also did not wait for a request that was still running and started streaming later. The adapter now tracks its own in-flight requests and streams: `close()` waits for them and destroys any stream still open at `shutdownTimeout`, like the Express adapter.
- **Express shutdown no longer waits out `shutdownTimeout` after a stream ends** — a response that finished while the server was closing left an idle keep-alive connection that held `close()` open until the forced deadline (up to 10 s by default). The connection is now ended when its response finishes during shutdown.
- **Broken cookbook anchors** — two in-page links in `docs/cookbook.md` (`#policy-scoping` and the use-case-7 link) pointed at ids VitePress does not generate; they now resolve. `pnpm check:docs-links` (run in the documentation workflow) fails when a built page links to a `#fragment` that does not exist.
- **Quickstart type-checking** — the install commands for TypeScript projects now include `@types/express`; without it the adapter's declarations did not type-check under `strict`.
- **Work after a client disconnect** — `createExpressServer` and `createFastifyServer` now abort `ctx.req.signal` when the client closes the connection before the response finishes, and the runtime stops before the next stage (middleware, handler) for abandoned requests, as it already did once a response had been sent. The Express policy guard no longer calls `next()` when the client disconnected while an asynchronous policy was pending, so the existing handler is not invoked late. Shutdown aborts are unchanged: requests in progress still complete.
- **Documentation favicon path** — the site favicon link now includes the `/orvaxis/` base, and `pnpm check:docs-assets` (run in the documentation workflow) fails when a built page references an asset outside the base or one missing from the build output.
- **Terminal policy decision survives `maxEvents`** — the decision that denied the request or failed evaluation is now always recorded, even when the limit is already reached, so `stoppedByPolicy`, `testPolicyMatrix` and `formatExecutionSummary` keep explaining the stop. `maxEvents` bounds the other decisions; the terminal one is added on top, so a trace holds at most `maxEvents + 1` policy decisions. `buildExecutionSummary().policyTrace` reports `truncated` and `droppedDecisions`, and the formatter prints a truncation line.
- **`formatExecutionSummary` robustness** — thrown strings, numbers and other non-object values no longer break the formatter, and only HTTP statuses in the 100–599 range are read from errors. When a response was already sent, its status is preserved and the outcome notes that an error followed it. The summary now shows the full route template including the group prefix and the request method, with the matched route method for HEAD → GET fallback.

## [0.4.0] - 2026-10-05

### Added

- **Migration guide from 0.3.1** — document middleware short circuits, corrected policy scopes, typed route validation requirements, and the default bounded policy trace.
- **Recorded trace explorer** — generate the static demo's allowed, denied, and failed scenarios from actual runtime execution during the documentation build.
- **VitePress documentation site** — add a getting-started page, navigable references, examples catalog, local search, and GitHub Pages workflow, with local development and preview commands.

- **Runnable multi-tenant task example** — a shared Express demo now covers tenant isolation, task ownership, and admin roles with fixture identities; its trace output, seven-scenario permission matrix, and static route-policy requirements are executed by CI. Storage is explicitly in-memory and demo-only.

- **Outcome-focused onboarding documentation** — the README now starts with an executable protected-route example; new guides cover adding Orvaxis to an existing Express route and tracing a 403 to its terminal policy. Detailed runtime concepts and lifecycle semantics live in linked reference pages.

- **Status-specific response contracts and OpenAPI 3.1 generation** — routes may declare response validators and opt into strict or warning-mode output validation. Streaming responses are never buffered and are reported or rejected when a matching schema exists. `orvaxis/openapi` generates request/response documentation from route inspection using a caller-supplied validator-to-JSON-Schema converter, with no added runtime dependency.

- **Full schema output inference in `defineRoute()`** — handler types now derive body, params, query, and headers from each validator's parsed output, including coercions and transforms. Typed routes fail with a configuration error if `schemaValidationPlugin` is absent instead of running with unvalidated values; explicit body-type calls remain supported.

- **Static policy requirements for CI** — `checkPolicyRequirements(app.inspectRoutes(), rules)` verifies required policies across route path sets with method filters and reasoned exceptions. Missing policies and selectors with no routes fail; conditional scopes are reported as unverifiable and can be made CI failures with `failOnUnverifiable`. The check never executes policy code; runtime behavior remains covered separately by `testPolicyMatrix()`.

- **Permission matrix test helper** — `testPolicyMatrix()` runs named request scenarios once through `testRequest` and compares status, terminal policy, and handler execution. `formatPolicyMatrixReport()` produces a readable summary without request values; request traces now expose `handlerExecuted` for this assertion.

- **Incremental Express policy guard** — `createExpressPolicyGuard(app)` runs matching Orvaxis pre-validation policies before an existing Express handler, passing authorized context through `res.locals.orvaxis`. Policy denials and errors use the standard `ErrorResponse`; configurations requiring post-validation schema checks fail explicitly rather than bypassing them.

- **Copyable policy diagnostics** — `formatExecutionSummary(ctx)` formats the route template, outcome, policy decisions, and stages skipped after a denial while omitting request values and free-form denial/error messages. `examples/policy-diagnostics.ts` demonstrates allowed, denied, and failed requests with one command.

- **Static route-policy inspection** — `app.inspectRoutes()` reports inherited global/group/route policies in runtime order with stable declaration IDs, duplicate-name diagnostics, phase, priority, order, scope, and conservative always/never/conditional applicability. It never runs policy predicates or handlers; the existing `app.routes()` result is unchanged.

- **Bounded policy decision traces** — each evaluated policy records its layer, validation phase, order, priority, duration, and allow/deny/skipped/error outcome. `buildExecutionSummary()` exposes decisions and the terminal policy plus stages not reached; OpenTelemetry receives the events through the existing trace bridge and uses a generic message for policy-denial exceptions. Summary mode is bounded and omits free-form reasons and request data; detailed mode requires a caller-supplied reason redactor, while `policyTrace: { mode: "off" }` disables policy decision collection.

- **Explicit post-validation policy phase** — policies can declare `phase: "postValidation"` and required schema fields. They run after `onValidation` and schema coercion; the runtime rejects a missing `schemaValidationPlugin` or route schema before invoking them. Existing policies remain pre-validation by default.

- **Completed execution traces on errors** — `ctx.meta.trace` is finalized before `onError` runs and now reports `outcome`, whether a response had been sent when the runtime completed, and whether the adapter reported the response stream finished at that moment. The logger plugin includes these fields in structured error events, and OpenTelemetry records trace events on error spans as well as successful spans.

### Fixed

- **Request timeouts answered `408`** — a deadline expiring on the server was reported as `408 Request Timeout`, which says the client was slow and invites blind retries. The adapters now answer `503` and the new `timeoutStatus` option sets another status (for example `504`). Clients or alerts that match on `408` must be updated.
- **Strict response streaming checks** — keep rejecting unsupported streaming attempts when a handler catches the first validation error, instead of allowing subsequent writes to bypass the declared contract.
- **Native Node.js ESM imports** — add explicit `.js` specifiers and directory index paths to internal imports so the ESM distribution and its declarations resolve without a bundler. CI and publication now check CJS/ESM consumption and NodeNext types in an isolated project without optional peer dependencies.
- **Detailed trace redaction failures** — omit the original denial reason when the redactor throws.
- **Test and telemetry error statuses** — report 500 for generic errors before a response, preserving the sent status if a completion hook fails; close OpenTelemetry pipeline spans on successful middleware short circuits.
- **Express guard disconnect cancellation** — retain abort listeners while the existing handler runs and clean them up on response finish or close.
- **OpenAPI paths without validators** — describe ordinary path parameters as strings instead of failing when no parameter schema is declared.
- **Static CI rule validation** — reject non-terminal `**` globs and exceptions with empty reasons instead of ignoring path suffixes or allowing unexplained exclusions.
- **Release preflight** — run source/example type checks, tenant checks, both package builds, and the documentation build before versioning or pushing; check for an Unreleased heading before modifying the package version.
- **Benchmark time units** — benchmark tables now report milliseconds derived from throughput (`1,000 / hz`), matching the existing values; the former microseconds label overstated operation speed by 1,000×.

- **Policy scopes apply consistently across global, group, and route policies** — group and route policies now honor `scope.path` and `scope.method`, matching the global policy engine. RegExp scopes reset `lastIndex` around each check, making reused expressions with `g` and `y` flags deterministic.

### Changed

- **Policy ordering is explicit and stable** — evaluation remains global → group → route; within each layer, higher priority runs first and equal priorities preserve registration/declaration order. Priority does not reorder policies across layers.

### Breaking

- **Middleware short-circuit the full request lifecycle** — returning without calling `next()` now stops later middleware layers and the route handler. Sending a response also prevents subsequent application phases, even if `next()` is called afterward. `afterPipeline` still runs for completion hooks; `afterHandler` runs only after the handler completes. Middleware that intentionally stops execution must send a response or throw, or the HTTP connection may remain open. See [Migrating from 0.3.1](docs/migration/next.md) for the lifecycle contract and other behavior changes.

### Fixed

- **Request timeouts answered `408`** — a deadline expiring on the server was reported as `408 Request Timeout`, which says the client was slow and invites blind retries. The adapters now answer `503` and the new `timeoutStatus` option sets another status (for example `504`). Clients or alerts that match on `408` must be updated.
- **`scripts/release.sh` no longer silently skips the CHANGELOG stamp when `## [Unreleased]` is missing** — the previous `sed` substitution matched nothing and exited 0 if that heading wasn't present (e.g. because a prior release already consumed it), leaving the CHANGELOG without a section for the new version and causing `.github/workflows/release.yml` to fail on the following tag push. The script now errors out up front if `## [Unreleased]` is missing, and after stamping the current release it re-inserts a fresh, empty `## [Unreleased]` heading above it — so the next release always has one to consume.

## [0.3.1] - 2026-07-23

### Changed

- **Expanded npm `keywords`** for discoverability — added `policy-engine`, `typescript`, `http`, `observability`, `opentelemetry`, `sse`, `server-sent-events`, `graceful-shutdown` alongside the existing terms.

### Added

- **`.github/workflows/release.yml`** — automatically creates a GitHub Release from the corresponding `CHANGELOG.md` section whenever a `v*` tag is pushed (which `scripts/release.sh` already does on every release), instead of that being a manual step.

## [0.3.0] - 2026-07-23

### Fixed

- **Request timeouts answered `408`** — a deadline expiring on the server was reported as `408 Request Timeout`, which says the client was slow and invites blind retries. The adapters now answer `503` and the new `timeoutStatus` option sets another status (for example `504`). Clients or alerts that match on `408` must be updated.
- **Errors from the underlying framework's own request-parsing layer now go through the standard `ErrorResponse` envelope** — a malformed JSON body rejected by `express.json()`, or a request exceeding Fastify's `bodyLimit` (or its native content-type/JSON validation), happens before Orvaxis's routing and policies ever run, so these errors previously bypassed the adapter's error handling entirely: Express fell through to its own default HTML error page, and Fastify returned its native `{ statusCode, code, error, message }` shape with no `requestId`. Both adapters now register a dedicated error handler — a 4-arg error-handling middleware on Express, `fastify.setErrorHandler` on Fastify — that formats these the same way as errors thrown inside the Orvaxis runtime: `{ error, code?, requestId, details? }`, with the same `requestIdHeader` applied. This was a real gap in a documented, README-recommended setup (`express.json({ limit })` / `Fastify({ bodyLimit })`), not a hypothetical one.

- **`onListen` callback now reports the real OS-assigned port instead of echoing `listen(0)`'s literal argument** — both `createExpressServer` and `createFastifyServer` previously called `onListen(port)` with whatever value was passed to `listen()`, so `listen(0, onListen)` — the standard way to let the OS pick a free port — reported back `0` instead of the actual bound port. Anything logging or reacting to the reported port (`console.log(\`listening on ${port}\`)`, wiring up a client against it) got the wrong value. Both adapters now read the real port off the underlying server's `.address()` after `listen` resolves, falling back to the requested port only if the server doesn't expose one (e.g. Unix sockets, custom adapters passed in tests).

### Added

- **Graceful shutdown now notifies in-flight requests via `ctx.req.signal`** — `close()` on both `createExpressServer` and `createFastifyServer` aborts the `AbortSignal` of every request still in flight *before* waiting for connections to drain, reusing the same signal already documented for per-request timeouts. Long-lived handlers (SSE, chunked streams) can listen for `abort` and end themselves cleanly instead of being force-closed by `shutdownTimeout`. Handlers that don't listen see no behavior change — `shutdownTimeout` still applies as before. See README "Graceful shutdown".

- **Test coverage for `pipe()` under backpressure** — both adapters now have a test that streams several megabytes through `ctx.res.pipe()` to a deliberately slow-consuming client (pause/resume trickling), verifying the full byte sequence arrives intact and in order. Previously `pipe()` was only tested with a small, instantly-flushed payload, which would not have caught a regression that mishandled `Writable` backpressure.

- **Documented a query-string parsing difference between adapters** — `ctx.req.query` is typed as `Record<string, string | string[]>` on both, but Express's default parser (`qs`, extended mode) parses bracket notation (`?filter[status]=active`) into nested objects, breaking that type at runtime; Fastify's default parser does not. See README "Query string parsing differs between adapters" for the two ways to avoid it (`route.schema.query`, or `expressApp.set("query parser", "simple")`). No code changed — this is a pre-existing behavior being documented, not a new fix.

### Breaking

- **`createExpressServer`, `createFastifyServer`, and `otelPlugin` moved to dedicated subpath exports** — `orvaxis/express`, `orvaxis/fastify`, and `orvaxis/otel` respectively (same pattern as the existing `orvaxis/testing`). Previously, all three were re-exported from the main `orvaxis` entry point, which meant `import { Orvaxis } from "orvaxis"` transitively `require()`'d `express`, `fastify`, and `@opentelemetry/api` even if the app only used one of them (or none) — the main entry point failed to load entirely if any single peer dependency was missing, despite all three being declared optional in `peerDependenciesMeta`. Each adapter/plugin now lives in its own entry point, so importing `orvaxis` never touches these optional peer dependencies, and importing `orvaxis/express` only requires `express` to be installed (same for `orvaxis/fastify` and `@opentelemetry/api`/`orvaxis/otel`).

  ```ts
  // before
  import { Orvaxis, createExpressServer } from "orvaxis"

  // after
  import { Orvaxis } from "orvaxis"
  import { createExpressServer } from "orvaxis/express"
  ```

  Same rename applies to `createFastifyServer` (`orvaxis/fastify`) and `otelPlugin`/`OtelPluginOptions` (`orvaxis/otel`).

### Added

- **`requestIdHeader` option on `AdapterOptions`** — both `createExpressServer` and `createFastifyServer` previously hardcoded `X-Request-ID` as the header used to read an incoming request ID and to echo it back on the response. Stacks that use a different convention (`X-Correlation-ID`, `X-Trace-ID`, …) can now set `requestIdHeader` to override it; the configured name is used for both directions (reading the incoming header, case-insensitively, and setting the outgoing one). Default remains `X-Request-ID` — no behavior change for existing callers.

  ```ts
  const server = createExpressServer(app, undefined, { requestIdHeader: "X-Correlation-ID" })
  ```

- **`onNotFound` and `onMethodNotAllowed` hooks** — two new `HookName` values that fire before the runtime throws a routing error, giving applications a clean interception point to send custom responses without modifying an adapter. `onNotFound` fires when no route matches the requested path; `onMethodNotAllowed` fires when the path is registered but the HTTP method is not. If a hook listener sends a response (`ctx.res.sent === true`), the runtime skips the `HttpError`, ends the trace, fires `afterPipeline`, and returns normally — no error is thrown and `onError` is not triggered. When no listener sends a response, the runtime throws `HttpError(404)` / `HttpError(405)` as before and `onError` still runs. `ctx.meta.allowedMethods` is populated before `onMethodNotAllowed` fires, so the hook can read the `Allow` list without a separate router call. Common use-cases: custom 404 pages, logging unmatched paths, redirecting legacy URLs, returning branded error envelopes.

  ```ts
  app.on("onNotFound", (ctx) => {
    ctx.res.status(404).json({ error: "Not Found", path: ctx.req.path })
  })

  app.on("onMethodNotAllowed", (ctx) => {
    const allowed = ctx.meta.allowedMethods as string[]
    ctx.res.status(405).json({ error: "Method Not Allowed", allowed })
  })
  ```

### Changed

- **`otelPlugin` now creates child spans for pipeline and handler stages** — each request produces three spans instead of one: the root `SERVER` span (unchanged) plus `orvaxis.pipeline` and `orvaxis.handler` child spans. `orvaxis.pipeline` opens at `beforePipeline` and closes at `beforeHandler`, covering global pipeline middleware and group/route middleware chains. `orvaxis.handler` opens at `beforeHandler` and closes at `afterHandler`, isolating handler time from middleware overhead. Both child spans are parented to the root span via the stored OTel context (`trace.setSpan`), so they appear correctly nested in Jaeger, Zipkin, and any W3C-compliant backend. On any error path (policy denial, middleware throw, handler throw, or 404/405) the plugin closes any open child spans before ending and marking the root span as `ERROR`. Requests that fail before routing (404/405) still produce only the root span. No configuration changes required — existing registrations (`app.register(otelPlugin({ tracer }))`) get child spans automatically.

- **`ctx.logs` bounded at 1 000 entries by default** — `ctx.logs` is now backed by a `Proxy` that caps the array at `logsMaxSize` entries (default `1 000`). Pushes beyond the cap are silently dropped and `console.warn` is emitted once per request context, pointing to `ctx.logs` and suggesting a dedicated logger for high-volume output. Multi-item pushes (`logs.push("a", "b", "c")`) fill up to the cap and trigger the warning in the same call. The cap is configurable via `new Orvaxis({ logsMaxSize: 500 })` (or `new Runtime({ logsMaxSize: 500 })`). `Array.isArray(ctx.logs)` continues to return `true`; all other array methods are unaffected. `logsMaxSize` is added to `OrvaxisOptions`.

- **Body size limits documented** — Orvaxis does not enforce a body size limit of its own; the ceiling is set by the body parser of the underlying HTTP framework before the runtime is invoked. The README now documents the relevant configuration: `express.json({ limit })` for Express (default `"100kb"`) and `Fastify({ bodyLimit })` for Fastify (default `1 048 576` bytes = 1 MB). Custom adapters and `testRequest` have no limit and must enforce one independently if required. The custom-adapter checklist is updated to call this out explicitly.

- **404 message includes the request path outside production** — when `NODE_ENV !== "production"`, the built-in router throws `HttpError(404, "Not Found: /api/missing")` instead of the generic `"Not Found"`, making unmatched-route debugging faster in development and staging. In production the path is omitted from the message to avoid reflecting user-controlled input. The 405 "Method Not Allowed" message is unchanged.

- **Standardised error response envelope** — every error response from the built-in adapters now conforms to a new exported `ErrorResponse` type: `{ error: string; code?: string; requestId?: string; details?: unknown }`. `buildErrorBody` accepts an optional second argument `requestId` (both adapters now pass the request ID); `code` is forwarded when set on `HttpError` via the new `options.code` constructor argument (e.g. `new HttpError(403, "Forbidden", { code: "FORBIDDEN" })`); `details` and `error` behaviour is unchanged. Custom adapters should switch from the inline `{ error: sanitizeErrorMessage(err) }` pattern to `buildErrorBody(err, requestId)`. `ErrorResponse` is exported from the main entry point.

- **`Debugger.enabled` is now read-only** — the field is backed by a native ES2022 private field (`#enabled`). Direct assignment (`app.debugger.enabled = true`) now throws at runtime instead of silently enabling debug collection in production code. Use `app.debugger.enable()` and the new `app.debugger.disable()` to toggle the state explicitly. The public `enabled` getter is unchanged and continues to work for reading the current state.

- **`loggerPlugin` — structured JSON logging** — the plugin now defaults to `format: "json"`, emitting a single structured object per event compatible with Datadog, Elasticsearch, and Loki without a custom parser. `onRequest` emits `{ type: "request", method, path, requestId }`; a new `afterPipeline` listener emits `{ type: "response", method, path, status, durationMs, requestId }` (includes response status and total request duration); `onError` emits `{ type: "error", requestId, message, error }`. Pass `format: "text"` to restore the previous plain-string output (`[REQ] GET /path req-id` / `[RES] GET /path 200 42ms req-id` / `[ERR] req-id Error: …`).

## [0.2.5] - 2026-05-18

### Added

- **`corsPlugin` — built-in CORS support** — a new `corsPlugin(options?)` factory handles cross-origin requests for any adapter (Express, Fastify, or custom). Register it like any other plugin: `app.register(corsPlugin())`. On every matched request `onRequest` adds `Access-Control-Allow-Origin` (and optionally `Vary: Origin`, `Access-Control-Allow-Credentials`, `Access-Control-Expose-Headers`). For unmatched `OPTIONS` preflight requests the runtime now responds `204` with `Allow` + `Access-Control-Allow-Methods` / `Access-Control-Allow-Headers` / `Access-Control-Max-Age` instead of `404`. Available options: `origin` (string / string[] / RegExp, default `"*"`), `methods`, `allowedHeaders`, `exposedHeaders`, `credentials`, `maxAge`. `corsPlugin` and `CorsOptions` are exported from the main entry point.

- **`otelPlugin` — OpenTelemetry integration** — a new `otelPlugin({ tracer })` factory creates an OpenTelemetry `SERVER` span per request using the provided `@opentelemetry/api` `Tracer`. On each request: the incoming `traceparent`/`tracestate` headers are extracted via `propagation.extract` to propagate distributed trace context; a span is started with `http.request.method`, `url.path`, and `orvaxis.request_id` attributes; on success (`afterPipeline`) the response status code is set and any `traceMiddleware` events are added as OTel span events before the span is ended with `OK` status; on error (`onError`) the exception is recorded and the span is ended with `ERROR` status. Requires `@opentelemetry/api ^1.0.0` as an optional peer dependency — users configure their own SDK and exporter. `otelPlugin` and `OtelPluginOptions` are exported from the main entry point.

- **`orvaxis/testing` sub-path export** — `createMockResponse` and `MockResponse` are no longer exported from the main entry point. Import them from the new `orvaxis/testing` sub-path instead: `import { createMockResponse } from "orvaxis/testing"`. The sub-path is excluded from the production bundle and does not appear in autocomplete for users who do not import it. Both CJS (`require`) and ESM (`import`) conditions are mapped, each with their own `types` pointer.

- **`shutdownTimeout` option** — both adapters accept a new `shutdownTimeout` field in `AdapterOptions` (default `10 000 ms`). After `close()` is called, a deadline timer fires `server.closeAllConnections()` if active connections have not drained within the limit. This prevents a stalled handler from keeping the process alive indefinitely under orchestrators (Kubernetes, systemd) that would otherwise send SIGKILL after their own grace period. Set `shutdownTimeout: 0` to disable the forced close.

- **`ctx.params` shortcut** — `OrvaxisContext` now exposes a `readonly params: Record<string, string>` getter that returns `ctx.meta.route?.params ?? {}`. Handlers no longer need the verbose `ctx.meta.route!.params` pattern and the non-null assertion it requires; `ctx.params.id` is always safe inside a handler.

- **`defineRoute<TBody>()` helper** — a thin wrapper around a route definition that infers the Zod (or any `.parse()`-based) schema's body type and propagates it into `ctx.req.body` inside the handler. Eliminates `ctx.req.body as z.infer<typeof MySchema>` casts with no runtime overhead. Accepts an optional second type argument `TState` to simultaneously type `ctx.state`. Non-breaking — plain route objects continue to work unchanged.

- **SSE timeout auto-cancel** — both HTTP adapters (Express and Fastify) now automatically cancel the per-request timeout timer the first time `ctx.res.write()` is called. Long-lived streaming connections (SSE, chunked transfer) are no longer killed by the default 30 s timeout without requiring `timeout: 0` on the entire server. Normal request/response routes retain the full timeout.

- **`ctx.logs` documented as public API** — `OrvaxisContext.logs: string[]` is now explicitly documented as a request-scoped log accumulator. The framework initialises it as `[]` and leaves it entirely user-owned; hooks, middleware, and handlers can push formatted strings and read them back at any later lifecycle point. `examples/express-server.ts` is updated to demonstrate the full push-then-read pattern using `onRequest` and `afterPipeline`.

- **`PluginContext` interface** — a new public type that describes the minimal surface a plugin's `apply` function receives. It exposes only `hooks.on`, which is the only hook-system capability plugins need. `Plugin.apply` now accepts `PluginContext` instead of `Runtime`, and `Runtime` is no longer exported from the package entry point. Existing plugins that rely on type inference (the common case) are unaffected; plugins that explicitly annotated the parameter as `Runtime` should update to `PluginContext`.

- **`OrvaxisRequest.body` field** — `body?: unknown` is now an explicit, named field on `OrvaxisRequest` instead of relying on the `[key: string]: unknown` index signature. Handlers on plain routes can now read `ctx.req.body` without a cast. `defineRoute` continues to narrow the type to the inferred schema type (`TBody`) inside the handler.

- **Dual CJS + ESM build** — the package now ships both a CommonJS build (`dist/`) and an ES Module build (`dist/esm/`). The `exports` map exposes them via the `"require"` and `"import"` conditions respectively, each with its own `types` pointer. A `dist/esm/package.json` marker (`{ "type": "module" }`) ensures Node.js treats the ESM files correctly without changing the top-level `"type"` field. Bundlers (webpack 5, Rollup, esbuild, Vite) and native ESM (`import`) consumers pick up the ESM build automatically; existing CJS consumers (`require`) are unaffected. Two new build scripts are exposed: `build:cjs` and `build:esm`.

### Fixed

- **Request timeouts answered `408`** — a deadline expiring on the server was reported as `408 Request Timeout`, which says the client was slow and invites blind retries. The adapters now answer `503` and the new `timeoutStatus` option sets another status (for example `504`). Clients or alerts that match on `408` must be updated.
- **Validation errors now include structured `details`** — `HttpError` gains an optional `details?: unknown` field. `schemaValidationPlugin` populates it by extracting `{ path, message }` pairs from the validator's error cause (any object whose `.issues` is an array — compatible with Zod, and any library that follows the same convention). The adapter error response now carries `details` alongside `error` when present: `{ error: "Validation failed: body", details: [{ path: ["name"], message: "Required" }, ...] }`. Validators that do not expose `.issues` are unaffected — `details` is omitted. A new `buildErrorBody(err)` utility in `http/timeout.ts` consolidates response construction in both adapters; `sanitizeErrorMessage` remains exported for custom adapters.

- **405 Method Not Allowed** — when a request path is registered but the incoming HTTP method is not, the runtime now responds with `405 Method Not Allowed` instead of `404 Not Found`. The response includes an `Allow` header listing every method registered on that path; `HEAD` is added automatically whenever `GET` is registered, consistent with the existing `HEAD → GET` fallback. `Router` exposes a new `allowedMethods(path): string[]` method for adapters and tooling that need the same information.

- **`withTimeout` is now used by both adapters — no more inline duplication** — both `createExpressServer` and `createFastifyServer` previously contained an identical copy of the `Promise.race + AbortController + setTimeout` pattern instead of calling the `withTimeout` utility that already existed in `http/timeout.ts`. The copies differed slightly (streaming timer cancellation), which was a maintenance hazard. `withTimeout` gains an optional fourth parameter `onCancel?: (cancel: () => void) => void`; the adapters pass a callback that stores the cancel function and call it from `onStreamStart` to disable the deadline when SSE/chunked streaming begins. `HttpError` is no longer imported by either adapter directly.

- **`PluginManager` now rejects duplicate plugin names** — `register()` throws a `TypeError` if a plugin with the same `name` is already registered, e.g. `Plugin "logger" is already registered`. Previously the second registration would silently double every hook listener, causing duplicate log lines, doubled OTel spans, and other hard-to-diagnose production bugs. Fails immediately at startup — not on first request.

- **`PolicyScope.path` string matching is now prefix-based** — previously a string `scope.path` matched only the exact request path, so `scope: { path: '/api' }` silently skipped requests to `/api/v1/users`. The match now succeeds if `ctx.req.path === scope.path` or `ctx.req.path.startsWith(scope.path + "/")`, so a single scope entry covers the entire sub-tree without requiring a RegExp. False positives are not possible: `"/api"` does not match `"/apiv2"`. `PolicyScope.path` now also accepts a predicate function `(path: string) => boolean` for cases that need custom logic (e.g. excluding a specific sub-path). `RegExp` continues to work as before.

- **HEAD responses now include `Content-Length` and `Content-Type`** — `wrapForHead` (the internal wrapper that suppresses the response body for `HEAD → GET` fallback requests) previously called `res.end()` without computing the body size, violating RFC 9110 which requires HEAD responses to carry the same headers a GET would return. `json(body)` now serializes the body with `JSON.stringify`, sets `Content-Type: application/json`, and sets `Content-Length` to the UTF-8 byte length of the serialized string before calling `end()`. `send(body)` computes the byte length of the body (Buffer length, UTF-8 string length, or `0` for null/undefined) and sets `Content-Length` accordingly. The body itself is never written to the socket in either case.

- **`otelPlugin` now traces 404 and 405 responses** — previously the `onRequest` hook (where `otelPlugin` creates its span) fired after routing, so requests that failed to match a route exited via the error path without ever creating a span. 404 and 405 traffic — including path-scanning attacks and misconfigured clients — was invisible in traces and error dashboards. The runtime now fires `onRequest` before routing so every request gets a span. For `OPTIONS` preflight, `ctx.meta.allowedMethods` is pre-populated before `onRequest` fires so `corsPlugin` can still read it. The span name is initially set to the raw request path (`GET /users/42`); `otelPlugin` updates it to the route template (`GET /users/:id`) in the existing `beforeHandler` hook once routing has succeeded. Errors now record the HTTP status from `HttpError.status` rather than `ctx.res.statusCode`, which is still `200` at error-hook time.

- **Sub-millisecond precision for trace and debug timestamps** — `Tracer` and `Debugger` previously used `Date.now()` for every event, so multiple events within the same millisecond received identical timestamps and their relative order in `combinedTimeline` was non-deterministic. Both now record a `performance.now()` origin at the start of each request and compute each event's timestamp as `startTime + (performance.now() - startPerf)`, producing wall-clock-aligned, monotonically increasing values with sub-ms decimal precision. `Trace.startTime` and `Trace.endTime` remain `Date.now()`-based epoch milliseconds; no type changes. The `Debugger` stores its per-request origin in a private `WeakMap<DebugInfo, PerfOrigin>` so entries across the same request share one reference point without leaking memory or mutating the public `DebugInfo` type.

- **`defineRoute` internal cast scoped to handler only** — previously `defineRoute` used `route as unknown as Route<TState, TMeta>` which bypassed type checking on the entire route object. The function now destructures the route, spreads all non-handler fields (verified by TypeScript via `Omit<Route, "handler">`), and applies the `as unknown as` cast only to the handler property where it is unavoidable due to function parameter contravariance. All other `Route` fields (`method`, `path`, `schema`, `middleware`, `policies`) are now structurally verified at compile time.

- **Policy scope method matching is now case-insensitive** — `PolicyEngine.matchesScope` previously compared `ctx.req.method` against `scope.method` with a raw string equality check. Since `scope.method` is typed as `HttpMethod` (always uppercase) but `ctx.req.method` is never normalised in `validateRequest` or `createContext`, a request arriving with a lowercase method (e.g. from a custom adapter or `testRequest`) would silently bypass any policy that declared a `scope: { method: "GET" }`. The comparison now calls `.toUpperCase()` on the request method before comparing, consistent with how the router trie already handles method normalisation at match time.

- **`Object.assign` on getter-only request properties** — both adapters previously called `Object.assign(req, { path, method, ... })` directly on the framework's request object. In ECMAScript strict mode (the default for ES modules used by Vitest and modern bundlers), assigning to a property that has only a getter on the prototype throws a `TypeError`. Both adapters now use `Object.create(req)` + `Object.defineProperties` to add the orvaxis-specific fields as own properties without invoking `[[Set]]`, which correctly shadows any prototype getters (e.g. `path` on Express, `signal` on Fastify 5) without touching the underlying request object.

### Changed

- **`testRequest` moved to `orvaxis/testing`** — `testRequest`, `TestRequestInit`, and `TestResponse` are no longer exported from the main `orvaxis` entry point. Import them from `orvaxis/testing` instead: `import { testRequest } from "orvaxis/testing"`. This keeps test-only code out of production bundles for consumers that do not use a tree-shaking bundler. `createMockResponse` and `MockResponse` were already on this sub-path; all testing utilities are now consolidated there.

## [0.2.4] - 2026-05-17

### Added

- **Streaming response support** — `OrvaxisResponse` now includes three streaming methods: `write(chunk)` sends a chunk without closing the connection, `end(chunk?)` flushes an optional final chunk and closes it, and `pipe(stream)` delegates to a `node:stream.Readable` for full stream piping. Both built-in adapters (Express and Fastify) implement these methods on the underlying response. The Fastify adapter calls `reply.hijack()` before writing to bypass Fastify's own response lifecycle and writes directly to `reply.raw`. The mock response used in `testRequest` captures chunks in a `chunks: unknown[]` array and exposes an `ended: boolean` flag, so streaming handlers are fully testable without a live server.

### Fixed

- **Request timeouts answered `408`** — a deadline expiring on the server was reported as `408 Request Timeout`, which says the client was slow and invites blind retries. The adapters now answer `503` and the new `timeoutStatus` option sets another status (for example `504`). Clients or alerts that match on `408` must be updated.
- **`query` typed on `OrvaxisRequest`** — a new `query?: Record<string, string | string[]>` field is now part of the `OrvaxisRequest` interface. Both built-in adapters populate it from the framework's already-parsed query object (`req.query` on Express, `req.query` on Fastify). `TestRequestInit` exposes the same field so query params can be passed directly to `testRequest`. `schemaValidationPlugin` correctly assigns the validated value back to the typed field. Custom adapters can populate `req.query` by parsing `req.url` or forwarding from their underlying framework.

- **Automatic HEAD → GET fallback** — `HEAD` requests now automatically fall back to the matching `GET` route when no dedicated `HEAD` route is registered. The `GET` handler runs in full (policies, middleware, hooks), but the response body is suppressed: `json()`, `send()`, and `pipe()` call `res.end()` without writing bytes, and `write()` is a no-op. Response headers set by the handler (e.g. `Content-Type`, `X-Version`) are forwarded to the client normally. A dedicated `HEAD` route always takes priority over the fallback. The fallback also works with param and wildcard routes.

- **Graceful shutdown now drains idle keep-alive connections** — both adapters now call `server.closeIdleConnections()` (Node.js ≥ 18.2) immediately before closing, so idle HTTP/1.1 keep-alive connections are released at once rather than holding the server open indefinitely. Active in-flight requests are still allowed to complete before the close callback fires. The Express adapter additionally resets its internal server reference to `null` inside the close callback, fixing a pre-existing bug that prevented calling `listen()` again on the same adapter instance after a `close()`.

- **Hook errors after the first are no longer silently lost** — `HookSystem.trigger` previously captured only the first error thrown by a lifecycle hook listener and silently discarded any subsequent ones. It now collects all errors: if exactly one listener throws the original error is re-thrown unwrapped (no change to the common case, `instanceof HttpError` still works); if more than one listener throws, a native `AggregateError` is thrown with all errors available in `.errors[]` and the message `"Multiple hook errors"`. `onError` hook failures continue to be logged and not re-thrown.

- **`exports` field in `package.json`** — added a `"exports"` map with `"types"`, `"require"`, and `"default"` conditions pointing to `dist/index.js` and `dist/index.d.ts`. Modern bundlers (webpack 5, Rollup, esbuild, Vite) and Node.js ≥ 12.7 now resolve the package through `exports` rather than `main`, which seals the public surface: importing internal paths such as `orvaxis/core/Router` now throws `ERR_PACKAGE_PATH_NOT_EXPORTED`. The legacy `main` and `types` fields are kept for tools that do not yet understand `exports`. No ESM build is introduced — `import()` of a CJS package works via the `"default"` fallback.

- **Fastify adapter double-listen guard** — `createFastifyServer` now tracks a `listening` flag and rejects with `"Server is already listening. Call close() first."` if `listen()` is called while the server is already bound, matching the existing behaviour of the Express adapter. The flag is reset on `close()` and also on any bind failure so that a retry after an `EADDRINUSE` error is not blocked by the guard itself.

- **Duplicate route detection** — registering two routes with the same HTTP method and path pattern now throws a `TypeError` immediately at registration time rather than silently overwriting the first route. Three cases are caught: identical static or param patterns (e.g. two `GET /api/users`), conflicting parameter names at the same trie position (e.g. `/:id` then `/:userId`), and duplicate wildcard patterns (e.g. two `GET /files/*`). Routes that share a path but differ in HTTP method, or that share a pattern across different group prefixes, are not affected.

- **Request timeout now aborts in-flight work** — both adapters create an `AbortController` per request and pass it to `withTimeout`. When the deadline expires the controller is aborted before the 408 is sent, so the `AbortSignal` available as `ctx.req.signal` transitions to `aborted: true`. Handlers, middleware, and any downstream code (fetch, database drivers, node:http) that accept a signal are cancelled immediately rather than continuing to consume resources after the client has already received the timeout response. Custom adapters can replicate this behaviour by passing their own `AbortController` as the third argument to `withTimeout`.
- **Radix trie router** — `Router` now builds a per-method trie at registration time. Route matching is `O(d)` in the depth of the path (number of segments) rather than `O(n)` in the total number of registered routes. Static segments always take priority over param segments at the same level, with automatic backtracking when a static branch fails deeper in the tree. The public API (`Router.group`, `Router.match`, `Router.routes`) is unchanged.
- **`HttpMethod` type** — a new exported union type `"GET" | "POST" | "PUT" | "DELETE" | "PATCH" | "HEAD" | "OPTIONS"` replaces the inline literal in `PolicyScope` and is now used for `Route.method` and `RouteInfo.method`. Both `validateGroup` and the router trie normalise method strings to uppercase, so registering a route with `"get"` or matching a request that carries `"get"` both work correctly. Unknown methods (e.g. `"FOOBAR"`) are rejected at registration time with a `TypeError`.
- **Wildcard / catch-all routes** — route paths may now end with `*` (unnamed, captured as `params["*"]`) or `*name` (named, captured as `params["name"]`). A wildcard segment must be the last segment in the pattern; placing it in the middle throws a `TypeError` at registration time. Priority is static > param > wildcard, so more specific routes always win. Each captured segment is URL-decoded individually before being joined with `/`. See `examples/wildcard-routing.ts` for a working demonstration.

## [0.2.3] - 2026-05-15

### Added

- **Request timeout** — both `createExpressServer` and `createFastifyServer` now accept an optional third argument `AdapterOptions`. The `timeout` field (number, milliseconds) sets a per-request deadline: when a handler takes longer than the limit, the adapter rejects with an `HttpError(408, "Request Timeout")`. Default: `30 000 ms`. Set to `0` to disable. `AdapterOptions` and `withTimeout` are exported from the main entry point for use in custom adapters.
- **Pluggable logger** — a `Logger` interface (`{ info, error }`) is now part of the public API. Pass a logger instance through three independent entry points: `new Orvaxis({ logger })` (routes it to the hook system for meta-errors), `createExpressServer / createFastifyServer` third-arg options (`{ logger }`) (routes it to post-response error logging), and `loggerPlugin({ logger })` (routes it to request and error log lines). All three default to `console` when omitted. `Logger` and `OrvaxisOptions` are exported from the main entry point.
- **Request ID propagation** — both adapters now generate a `X-Request-ID` automatically on every request and expose it on `ctx.req.id`. If the incoming request already carries a `X-Request-ID` header (e.g. from an API gateway or upstream service), that value is reused instead of generating a new one. Fastify's native request ID is used as a secondary fallback before falling back to `crypto.randomUUID()`. The header is always present in the response.

### Added

- **`combinedTimeline` in `buildExecutionSummary`** — the summary now includes a `combinedTimeline: UnifiedEvent[]` field that merges user-emitted trace events and internal debug lifecycle entries into a single array sorted by timestamp. Each entry carries `{ kind: "trace" | "debug", name, timestamp, meta }`. `UnifiedEvent` is exported from the main entry point.

### Fixed

- **Request timeouts answered `408`** — a deadline expiring on the server was reported as `408 Request Timeout`, which says the client was slow and invites blind retries. The adapters now answer `503` and the new `timeoutStatus` option sets another status (for example `504`). Clients or alerts that match on `408` must be updated.
- **Error response sanitization** — adapter error responses no longer leak internal error messages to the client when `NODE_ENV=production`. Generic errors return `{ error: "Internal Server Error" }`; `HttpError` messages are always forwarded as-is since they are intentional user-facing responses. Outside production all messages are preserved for debugging. `sanitizeErrorMessage` is exported for custom adapters.
- **Hardcoded secret in example** — `examples/policy-server.ts` now reads the admin key from `process.env.ADMIN_API_KEY` instead of the literal string `"admin-secret"`.

### Changed

- **`loggerPlugin`** — changed from a plain plugin object to a factory function `loggerPlugin(options?)`. Update call sites from `app.register(loggerPlugin)` to `app.register(loggerPlugin())`. Accepts an optional `{ logger?: Logger }` argument to inject a custom logger. Log lines now include method, path, and request ID: `[REQ] GET /api/users req-abc-123` / `[ERR] req-abc-123 Error: …`.

### Chore

- **`.gitattributes`** — added `* text=auto eol=lf` to enforce consistent LF line endings across Windows and Linux development environments, preventing Biome formatter failures in CI.

## [0.2.1] - 2026-05-06

### Added

- **`HttpError`** — new exported class (`extends Error`) for throwing errors with an explicit HTTP status code. Accepts `status`, an optional `message`, and an optional `ErrorOptions` third argument for error chaining (`{ cause }`). Replaces all internal `Object.assign(new Error(), { status })` usages. Supports `instanceof` checks in `onError` hooks.

### Fixed

- **Request timeouts answered `408`** — a deadline expiring on the server was reported as `408 Request Timeout`, which says the client was slow and invites blind retries. The adapters now answer `503` and the new `timeoutStatus` option sets another status (for example `504`). Clients or alerts that match on `408` must be updated.
- **`schemaValidationPlugin`** — `headers` schema validation result is now applied back to `ctx.req.headers`. Previously the parsed/transformed value was discarded.
- **`HookSystem.trigger`** — all hooks in a trigger call now run even when an earlier one throws. The first error is collected and re-thrown after the loop completes, preventing cleanup hooks from being silently skipped.
- **`createExpressServer`** — errors caught after the response is already sent are now logged via `console.error` instead of being silently swallowed. `listen()` now rejects immediately if the server is already listening, and resets the internal reference on bind failure, preventing a leaked server from blocking future calls.
- **`createFastifyServer`** — same silent-error fix applied to the catch block.

### Changed

- Extracted `mergeSafe` and `UNSAFE_KEYS` into `core/utils.ts` to eliminate the duplicate definitions that existed in both `PolicyEngine` and `Runtime`.
- **`peerDependencies`** — Express range updated to `^4.20.0 || ^5.0.0`. The lower bound was raised from `4.19.0` to exclude versions affected by GHSA-rv95-896h-c2vc (Open Redirect) and GHSA-qw6h-vgh9-j6wx (XSS via `response.redirect()`), both fixed in `4.20.0`. Express 5 is now officially supported.
- **`tsconfig.json`** — `module` and `moduleResolution` updated from `CommonJS`/`node` to `node16`, removing the TypeScript 6 deprecation warning.

### Dependencies

- `@biomejs/biome` 1.9.4 → 2.4.14 (major — config migrated via `biome migrate`)
- `@types/express` 4.17.25 → 5.0.6
- `typescript` 5.9.3 → 6.0.3
- `zod` 4.3.6 → 4.4.3

## [0.2.0] - 2026-04-24

### Added

- **Test harness** — `testRequest(app, init)` helper runs the full execution cycle (policies, pipeline, middleware, handler) against an `Orvaxis` instance without an HTTP server. Returns `{ status, body, headers, ctx, error }`. Never throws. New types: `TestRequestInit`, `TestResponse`.
- **Route introspection** — `app.routes()` returns a flat `RouteInfo[]` listing all registered routes with their full path and group prefix, enabling OpenAPI generation and admin tooling.
- **`beforeHandler` / `afterHandler` hooks** — two new lifecycle events that fire immediately before and after the route handler, independent from the global pipeline. `afterHandler` does not fire when the handler throws. New values added to `HookName`.
- **`schemaValidationPlugin`** — opt-in plugin for declarative request validation via a `route.schema` field. Validates and coerces `body`, `params`, and `query`; validates `headers`. Library-agnostic: any object with a `.parse(data)` method works (Zod, TypeBox, custom). Throws status 422 with `field` and `cause` on failure.
- New public types: `SchemaField`, `RouteSchema`, `RouteInfo`, `TestRequestInit`, `TestResponse`.
- `zod` added as devDependency for examples and benchmarks.

### Changed

- `Route` type extended with optional `schema?: RouteSchema` field (backwards-compatible).
- Execution model updated: `beforeHandler` fires at step 7 and `afterHandler` at step 9, wrapping the route handler between middleware and trace finalization.
- Test coverage raised to 100% statements, branches, functions, and lines.

## [0.1.0] - 2026-04-21

### Added

- Initial release
