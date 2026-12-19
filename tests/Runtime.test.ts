import { describe, expect, it, vi } from "vitest"
import { createMockResponse } from "../core/mockResponse"
import { Runtime } from "../core/Runtime"
import { schemaValidationPlugin } from "../plugins/schemaValidationPlugin"
import type { Group, Middleware, OrvaxisContext, OrvaxisRequest, Policy } from "../types"

function makeReq(path: string, method = "GET"): OrvaxisRequest {
  return { path, method, url: path, headers: {} }
}

function makeRes() {
  return createMockResponse()
}

function makeGroup(
  prefix: string,
  opts: {
    path?: string
    method?: string
    handler?: (ctx: OrvaxisContext) => void
    middleware?: Middleware[]
    policies?: Policy[]
    groupMiddleware?: Middleware[]
    groupPolicies?: Policy[]
  } = {}
): Group {
  return {
    prefix,
    middleware: opts.groupMiddleware,
    policies: opts.groupPolicies,
    routes: [
      {
        method: (opts.method ?? "GET") as import("../types").HttpMethod,
        path: opts.path ?? "/resource",
        handler:
          opts.handler ??
          (async (ctx) => {
            ctx.state.handled = true
          }),
        middleware: opts.middleware,
        policies: opts.policies,
      },
    ],
  }
}

describe("Runtime", () => {
  describe("policy validation phases", () => {
    it("runs post-validation policies after schema coercion and pre-validation policies", async () => {
      const runtime = new Runtime()
      runtime.addPlugin(schemaValidationPlugin)
      const order: string[] = []
      runtime.policies.register({
        name: "auth",
        evaluate: () => {
          order.push("auth")
          return { allow: true }
        },
      })
      runtime.policies.register({
        name: "ownership",
        phase: "postValidation",
        requires: ["body"],
        evaluate: (ctx) => {
          order.push("ownership")
          expect(ctx.req.body).toEqual({ id: 42 })
          return { allow: true }
        },
      })
      runtime.router.group({
        prefix: "/api",
        routes: [
          {
            method: "POST",
            path: "/items",
            schema: { body: { parse: () => ({ id: 42 }) } },
            handler: () => {
              order.push("handler")
            },
          },
        ],
      })

      await runtime.execute({ ...makeReq("/api/items", "POST"), body: { id: "42" } }, makeRes())
      expect(order).toEqual(["auth", "ownership", "handler"])
    })

    it("stops before post-validation policies when schema validation fails", async () => {
      const runtime = new Runtime()
      runtime.addPlugin(schemaValidationPlugin)
      const post = vi.fn(() => ({ allow: true as const }))
      runtime.policies.register({
        name: "ownership",
        phase: "postValidation",
        requires: ["body"],
        evaluate: post,
      })
      runtime.router.group({
        prefix: "/api",
        routes: [
          {
            method: "POST",
            path: "/items",
            schema: {
              body: {
                parse: () => {
                  throw new Error("invalid")
                },
              },
            },
            handler: vi.fn(),
          },
        ],
      })

      await expect(
        runtime.execute({ ...makeReq("/api/items", "POST"), body: {} }, makeRes())
      ).rejects.toMatchObject({ status: 422 })
      expect(post).not.toHaveBeenCalled()
    })

    it("rejects post-validation policies without a registered validator", async () => {
      const runtime = new Runtime()
      const post = vi.fn(() => ({ allow: true as const }))
      runtime.policies.register({
        name: "ownership",
        phase: "postValidation",
        requires: ["body"],
        evaluate: post,
      })
      runtime.router.group({
        prefix: "/api",
        routes: [
          {
            method: "POST",
            path: "/items",
            schema: { body: { parse: (x) => x } },
            handler: vi.fn(),
          },
        ],
      })

      await expect(
        runtime.execute({ ...makeReq("/api/items", "POST"), body: {} }, makeRes())
      ).rejects.toMatchObject({
        status: 500,
        message: expect.stringContaining("schemaValidationPlugin"),
      })
      expect(post).not.toHaveBeenCalled()
    })

    it("rejects policies whose required field has no route schema", async () => {
      const runtime = new Runtime()
      runtime.addPlugin(schemaValidationPlugin)
      const post = vi.fn(() => ({ allow: true as const }))
      runtime.policies.register({
        name: "ownership",
        phase: "postValidation",
        requires: ["body"],
        evaluate: post,
      })
      runtime.router.group({
        prefix: "/api",
        routes: [{ method: "POST", path: "/items", handler: vi.fn() }],
      })

      await expect(
        runtime.execute({ ...makeReq("/api/items", "POST"), body: {} }, makeRes())
      ).rejects.toMatchObject({ status: 500, message: expect.stringContaining("route schema") })
      expect(post).not.toHaveBeenCalled()
    })
  })

  describe("route matching", () => {
    it("throws 404 when no route matches", async () => {
      const runtime = new Runtime()
      const err = await runtime.execute(makeReq("/unknown"), makeRes()).catch((e) => e)
      expect(err.message).toContain("Not Found")
      expect(err.status).toBe(404)
    })

    it("includes the path in the 404 message in non-production", async () => {
      vi.stubEnv("NODE_ENV", "development")
      const runtime = new Runtime()
      const err = await runtime.execute(makeReq("/api/missing"), makeRes()).catch((e) => e)
      expect(err.message).toBe("Not Found: /api/missing")
      vi.unstubAllEnvs()
    })

    it("omits the path from the 404 message in production", async () => {
      vi.stubEnv("NODE_ENV", "production")
      const runtime = new Runtime()
      const err = await runtime.execute(makeReq("/api/missing"), makeRes()).catch((e) => e)
      expect(err.message).toBe("Not Found")
      vi.unstubAllEnvs()
    })

    it("throws 405 when path is registered but method does not match", async () => {
      const runtime = new Runtime()
      runtime.router.group(makeGroup("/api"))

      const err = await runtime
        .execute(makeReq("/api/resource", "DELETE"), makeRes())
        .catch((e) => e)
      expect(err.status).toBe(405)
      expect(err.message).toBe("Method Not Allowed")
    })

    it("sets Allow header listing registered methods on 405", async () => {
      const runtime = new Runtime()
      runtime.router.group(makeGroup("/api"))

      const res = makeRes()
      await runtime.execute(makeReq("/api/resource", "DELETE"), res).catch(() => {})
      expect(res.sentHeaders.Allow).toContain("GET")
      expect(res.sentHeaders.Allow).toContain("HEAD")
    })

    it("includes HEAD in Allow header when GET is registered", async () => {
      const runtime = new Runtime()
      runtime.router.group(makeGroup("/api"))

      const res = makeRes()
      await runtime.execute(makeReq("/api/resource", "POST"), res).catch(() => {})
      const allow = res.sentHeaders.Allow as string
      expect(allow).toContain("HEAD")
    })

    it("responds 204 for OPTIONS preflight on a known path", async () => {
      const runtime = new Runtime()
      runtime.router.group(makeGroup("/api"))

      const res = makeRes()
      const ctx = await runtime.execute(makeReq("/api/resource", "OPTIONS"), res)
      expect(res.statusCode).toBe(204)
      expect(res.ended).toBe(true)
      expect(ctx.error).toBeUndefined()
    })

    it("populates ctx.meta.allowedMethods for OPTIONS preflight", async () => {
      const runtime = new Runtime()
      runtime.router.group(makeGroup("/api"))

      const res = makeRes()
      const ctx = await runtime.execute(makeReq("/api/resource", "OPTIONS"), res)
      expect(ctx.meta.allowedMethods).toContain("GET")
      expect(ctx.meta.allowedMethods).toContain("HEAD")
    })

    it("fires onRequest and afterPipeline hooks for OPTIONS preflight", async () => {
      const runtime = new Runtime()
      runtime.router.group(makeGroup("/api"))
      const fired: string[] = []
      runtime.hooks.on("onRequest", async () => {
        fired.push("onRequest")
      })
      runtime.hooks.on("afterPipeline", async () => {
        fired.push("afterPipeline")
      })

      await runtime.execute(makeReq("/api/resource", "OPTIONS"), makeRes())
      expect(fired).toEqual(["onRequest", "afterPipeline"])
    })

    it("respects a response sent by a hook during OPTIONS preflight", async () => {
      const runtime = new Runtime()
      runtime.router.group(makeGroup("/api"))
      runtime.hooks.on("onRequest", async (ctx) => {
        ctx.res.status(403).json({ error: "Forbidden" })
      })

      const res = makeRes()
      await runtime.execute(makeReq("/api/resource", "OPTIONS"), res)
      expect(res.statusCode).toBe(403)
    })

    it("still throws 404 for a completely unknown path regardless of method", async () => {
      const runtime = new Runtime()
      runtime.router.group(makeGroup("/api"))

      const err = await runtime
        .execute(makeReq("/nonexistent", "DELETE"), makeRes())
        .catch((e) => e)
      expect(err.status).toBe(404)
    })

    it("triggers onNotFound hook before throwing 404", async () => {
      const runtime = new Runtime()
      const fn = vi.fn()
      runtime.hooks.on("onNotFound", fn)

      await runtime.execute(makeReq("/unknown"), makeRes()).catch(() => {})
      expect(fn).toHaveBeenCalledOnce()
    })

    it("triggers onMethodNotAllowed hook before throwing 405", async () => {
      const runtime = new Runtime()
      runtime.router.group(makeGroup("/api"))
      const fn = vi.fn()
      runtime.hooks.on("onMethodNotAllowed", fn)

      await runtime.execute(makeReq("/api/resource", "DELETE"), makeRes()).catch(() => {})
      expect(fn).toHaveBeenCalledOnce()
    })

    it("skips 404 error when onNotFound hook sends a response", async () => {
      const runtime = new Runtime()
      runtime.hooks.on("onNotFound", (ctx) => {
        ctx.res.status(302).json({ redirectTo: "/home" })
      })

      const res = makeRes()
      const ctx = await runtime.execute(makeReq("/unknown"), res)
      expect(res.statusCode).toBe(302)
      expect(ctx.error).toBeUndefined()
    })

    it("skips 405 error when onMethodNotAllowed hook sends a response", async () => {
      const runtime = new Runtime()
      runtime.router.group(makeGroup("/api"))
      runtime.hooks.on("onMethodNotAllowed", (ctx) => {
        ctx.res.status(302).json({ redirectTo: "/home" })
      })

      const res = makeRes()
      const ctx = await runtime.execute(makeReq("/api/resource", "DELETE"), res)
      expect(res.statusCode).toBe(302)
      expect(ctx.error).toBeUndefined()
    })

    it("exposes ctx.meta.allowedMethods inside onMethodNotAllowed hook", async () => {
      const runtime = new Runtime()
      runtime.router.group(makeGroup("/api"))
      let captured: string[] | undefined
      runtime.hooks.on("onMethodNotAllowed", (ctx) => {
        captured = ctx.meta.allowedMethods as string[]
      })

      await runtime.execute(makeReq("/api/resource", "DELETE"), makeRes()).catch(() => {})
      expect(captured).toContain("GET")
      expect(captured).toContain("HEAD")
    })

    it("fires afterPipeline when onNotFound hook sends a response", async () => {
      const runtime = new Runtime()
      const afterPipeline = vi.fn()
      runtime.hooks.on("onNotFound", (ctx) => {
        ctx.res.status(404).json({ error: "custom not found" })
      })
      runtime.hooks.on("afterPipeline", afterPipeline)

      await runtime.execute(makeReq("/unknown"), makeRes())
      expect(afterPipeline).toHaveBeenCalledOnce()
    })

    it("fires afterPipeline when onMethodNotAllowed hook sends a response", async () => {
      const runtime = new Runtime()
      const afterPipeline = vi.fn()
      runtime.hooks.on("onMethodNotAllowed", (ctx) => {
        ctx.res.status(405).json({ error: "custom method not allowed" })
      })
      runtime.hooks.on("afterPipeline", afterPipeline)
      runtime.router.group(makeGroup("/api"))

      await runtime.execute(makeReq("/api/resource", "DELETE"), makeRes())
      expect(afterPipeline).toHaveBeenCalledOnce()
    })

    it("triggers onError hook with 405 error", async () => {
      const runtime = new Runtime()
      runtime.router.group(makeGroup("/api"))
      const onError = vi.fn()
      runtime.hooks.on("onError", onError)

      await runtime.execute(makeReq("/api/resource", "DELETE"), makeRes()).catch(() => {})
      expect(onError).toHaveBeenCalledOnce()
      const err = onError.mock.calls[0][1] as { status: number }
      expect(err.status).toBe(405)
    })

    it("executes the matching route handler", async () => {
      const runtime = new Runtime()
      runtime.router.group(makeGroup("/api"))

      const ctx = await runtime.execute(makeReq("/api/resource"), makeRes())
      expect(ctx.state.handled).toBe(true)
    })

    it("stores the route match in ctx.meta.route", async () => {
      const runtime = new Runtime()
      runtime.router.group(makeGroup("/api"))

      const ctx = await runtime.execute(makeReq("/api/resource"), makeRes())
      expect(ctx.meta.route).toBeDefined()
      expect(ctx.meta.route?.route.path).toBe("/resource")
    })
  })

  describe("policies", () => {
    it("blocks when a global policy denies", async () => {
      const runtime = new Runtime()
      runtime.router.group(makeGroup("/api"))
      runtime.policies.register({
        name: "blocker",
        evaluate: async () => ({ allow: false, reason: "denied" }),
      })

      const err = await runtime.execute(makeReq("/api/resource"), makeRes()).catch((e) => e)
      expect(err.message).toBe("denied")
    })

    it("blocks when a group policy denies", async () => {
      const runtime = new Runtime()
      runtime.router.group(
        makeGroup("/api", {
          groupPolicies: [
            { name: "gp", evaluate: async () => ({ allow: false, reason: "group-denied" }) },
          ],
        })
      )

      const err = await runtime.execute(makeReq("/api/resource"), makeRes()).catch((e) => e)
      expect(err.message).toBe("group-denied")
      expect(err.status).toBe(403)
    })

    it("blocks when a route policy denies", async () => {
      const runtime = new Runtime()
      runtime.router.group(
        makeGroup("/api", {
          policies: [
            { name: "rp", evaluate: async () => ({ allow: false, reason: "route-denied" }) },
          ],
        })
      )

      const err = await runtime.execute(makeReq("/api/resource"), makeRes()).catch((e) => e)
      expect(err.message).toBe("route-denied")
    })

    it("uses custom status from policy result when provided", async () => {
      const runtime = new Runtime()
      runtime.router.group(makeGroup("/api"))
      runtime.policies.register({
        name: "auth",
        evaluate: async () => ({ allow: false, reason: "Unauthorized", status: 401 }),
      })

      const err = await runtime.execute(makeReq("/api/resource"), makeRes()).catch((e) => e)
      expect(err.message).toBe("Unauthorized")
      expect(err.status).toBe(401)
    })

    it("defaults to 403 when policy result has no status", async () => {
      const runtime = new Runtime()
      runtime.router.group(makeGroup("/api"))
      runtime.policies.register({
        name: "blocker",
        evaluate: async () => ({ allow: false, reason: "Forbidden" }),
      })

      const err = await runtime.execute(makeReq("/api/resource"), makeRes()).catch((e) => e)
      expect(err.status).toBe(403)
    })

    it("merges modify data from global policy into ctx.meta", async () => {
      const runtime = new Runtime()
      runtime.router.group(makeGroup("/api"))
      runtime.policies.register({
        name: "enricher",
        evaluate: async () => ({ allow: true, modify: { userId: 99 } }),
      })

      const ctx = await runtime.execute(makeReq("/api/resource"), makeRes())
      expect(ctx.meta.userId).toBe(99)
    })

    it("merges modify data from group policy into ctx.meta", async () => {
      const runtime = new Runtime()
      runtime.router.group(
        makeGroup("/api", {
          groupPolicies: [
            { name: "gp", evaluate: async () => ({ allow: true, modify: { fromGroup: true } }) },
          ],
        })
      )

      const ctx = await runtime.execute(makeReq("/api/resource"), makeRes())
      expect(ctx.meta.fromGroup).toBe(true)
    })

    it("merges modify data from route policy into ctx.meta", async () => {
      const runtime = new Runtime()
      runtime.router.group(
        makeGroup("/api", {
          policies: [
            { name: "rp", evaluate: async () => ({ allow: true, modify: { fromRoute: true } }) },
          ],
        })
      )

      const ctx = await runtime.execute(makeReq("/api/resource"), makeRes())
      expect(ctx.meta.fromRoute).toBe(true)
    })

    it("applies scope filtering to group and route policies", async () => {
      const runtime = new Runtime()
      const evaluated: string[] = []
      runtime.router.group(
        makeGroup("/api", {
          groupPolicies: [
            {
              name: "group-scope-match",
              scope: { path: "/api", method: "GET" },
              evaluate: async () => {
                evaluated.push("group-match")
                return { allow: true }
              },
            },
            {
              name: "group-scope-skip",
              scope: { path: "/admin" },
              evaluate: async () => {
                evaluated.push("group-skip")
                return { allow: true }
              },
            },
          ],
          policies: [
            {
              name: "route-scope-match",
              scope: { method: "GET" },
              evaluate: async () => {
                evaluated.push("route-match")
                return { allow: true }
              },
            },
            {
              name: "route-scope-skip",
              scope: { method: "POST" },
              evaluate: async () => {
                evaluated.push("route-skip")
                return { allow: true }
              },
            },
          ],
        })
      )

      await runtime.execute(makeReq("/api/resource"), makeRes())
      expect(evaluated).toEqual(["group-match", "route-match"])
    })

    it("runs policy layers global, group, route, with priority and stable ties inside each layer", async () => {
      const runtime = new Runtime()
      const order: string[] = []
      const record = (name: string, priority = 0): Policy => ({
        name,
        priority,
        evaluate: async () => {
          order.push(name)
          return { allow: true }
        },
      })
      runtime.policies.register(record("global-tie-1"))
      runtime.policies.register(record("global-high", 10))
      runtime.policies.register(record("global-tie-2"))
      runtime.router.group(
        makeGroup("/api", {
          groupPolicies: [record("group-tie-1"), record("group-high", 10), record("group-tie-2")],
          policies: [record("route-tie-1"), record("route-high", 10), record("route-tie-2")],
        })
      )

      await runtime.execute(makeReq("/api/resource"), makeRes())

      expect(order).toEqual([
        "global-high",
        "global-tie-1",
        "global-tie-2",
        "group-high",
        "group-tie-1",
        "group-tie-2",
        "route-high",
        "route-tie-1",
        "route-tie-2",
      ])
    })
  })

  describe("hooks", () => {
    it.each(["onRequest", "beforePipeline", "beforeHandler"] as const)(
      "%s stops application phases after a hook sends a response",
      async (hookName) => {
        const runtime = new Runtime()
        const handler = vi.fn()
        const afterHandler = vi.fn()
        const afterPipeline = vi.fn()
        runtime.router.group(makeGroup("/api", { handler }))
        runtime.hooks.on(hookName, (ctx) => ctx.res.status(201).json({ stopped: true }))
        runtime.hooks.on("afterHandler", afterHandler)
        runtime.hooks.on("afterPipeline", afterPipeline)

        const ctx = await runtime.execute(makeReq("/api/resource"), makeRes())

        expect(handler).not.toHaveBeenCalled()
        expect(afterHandler).not.toHaveBeenCalled()
        expect(afterPipeline).toHaveBeenCalledOnce()
        expect(ctx.meta.trace?.endTime).toBeDefined()
      }
    )

    it("triggers onRequest hook", async () => {
      const runtime = new Runtime()
      runtime.router.group(makeGroup("/api"))
      const fn = vi.fn()
      runtime.hooks.on("onRequest", fn)

      await runtime.execute(makeReq("/api/resource"), makeRes())
      expect(fn).toHaveBeenCalledOnce()
    })

    it("triggers beforePipeline hook", async () => {
      const runtime = new Runtime()
      runtime.router.group(makeGroup("/api"))
      const fn = vi.fn()
      runtime.hooks.on("beforePipeline", fn)

      await runtime.execute(makeReq("/api/resource"), makeRes())
      expect(fn).toHaveBeenCalledOnce()
    })

    it("triggers afterPipeline hook after handler", async () => {
      const runtime = new Runtime()
      const order: string[] = []

      runtime.router.group(
        makeGroup("/api", {
          handler: async () => {
            order.push("handler")
          },
        })
      )
      runtime.hooks.on("afterPipeline", async () => {
        order.push("afterPipeline")
      })

      await runtime.execute(makeReq("/api/resource"), makeRes())
      expect(order).toEqual(["handler", "afterPipeline"])
    })

    it("triggers beforeHandler hook before the route handler", async () => {
      const order: string[] = []
      const runtime = new Runtime()
      runtime.router.group(
        makeGroup("/api", {
          handler: async () => {
            order.push("handler")
          },
        })
      )
      runtime.hooks.on("beforeHandler", async () => {
        order.push("beforeHandler")
      })

      await runtime.execute(makeReq("/api/resource"), makeRes())
      expect(order).toEqual(["beforeHandler", "handler"])
    })

    it("triggers afterHandler hook after the route handler", async () => {
      const order: string[] = []
      const runtime = new Runtime()
      runtime.router.group(
        makeGroup("/api", {
          handler: async () => {
            order.push("handler")
          },
        })
      )
      runtime.hooks.on("afterHandler", async () => {
        order.push("afterHandler")
      })

      await runtime.execute(makeReq("/api/resource"), makeRes())
      expect(order).toEqual(["handler", "afterHandler"])
    })

    it("fires hooks in order: beforeHandler → handler → afterHandler → afterPipeline", async () => {
      const order: string[] = []
      const runtime = new Runtime()
      runtime.router.group(
        makeGroup("/api", {
          handler: async () => {
            order.push("handler")
          },
        })
      )
      runtime.hooks.on("beforeHandler", async () => {
        order.push("beforeHandler")
      })
      runtime.hooks.on("afterHandler", async () => {
        order.push("afterHandler")
      })
      runtime.hooks.on("afterPipeline", async () => {
        order.push("afterPipeline")
      })

      await runtime.execute(makeReq("/api/resource"), makeRes())
      expect(order).toEqual(["beforeHandler", "handler", "afterHandler", "afterPipeline"])
    })

    it("afterHandler does not fire when the handler throws", async () => {
      const runtime = new Runtime()
      const afterHandler = vi.fn()
      runtime.hooks.on("afterHandler", afterHandler)
      runtime.router.group(
        makeGroup("/api", {
          handler: async () => {
            throw new Error("boom")
          },
        })
      )

      await runtime.execute(makeReq("/api/resource"), makeRes()).catch(() => {})
      expect(afterHandler).not.toHaveBeenCalled()
    })

    it("triggers onError hook and re-throws on error", async () => {
      const runtime = new Runtime()
      const onError = vi.fn()
      runtime.hooks.on("onError", onError)

      const err = await runtime.execute(makeReq("/nope"), makeRes()).catch((e) => e)
      expect(onError).toHaveBeenCalledOnce()
      expect(err.message).toContain("Not Found")
    })

    it("finalizes a trace before onError runs", async () => {
      const runtime = new Runtime()
      let captured: OrvaxisContext | undefined
      runtime.hooks.on("onError", (ctx) => {
        captured = ctx
      })

      await runtime.execute(makeReq("/missing"), makeRes()).catch(() => {})

      expect(captured?.meta.trace).toMatchObject({
        outcome: "error",
        responseSentAtRuntimeEnd: false,
        responseCompletedAtRuntimeEnd: false,
      })
      expect(captured?.meta.trace?.endTime).toBeDefined()
      expect(captured?.meta.trace?.events.at(-1)?.type).toBe("RUNTIME_ERROR")
    })

    it.each(["policy", "middleware", "beforePipeline", "handler"] as const)(
      "finalizes failures raised in the %s phase",
      async (phase) => {
        const runtime = new Runtime()
        const failure = new Error(`${phase} failed`)
        const afterPipeline = vi.fn()
        let captured: OrvaxisContext | undefined
        runtime.router.group(
          makeGroup("/api", {
            handler: async () => {
              if (phase === "handler") throw failure
            },
          })
        )
        if (phase === "policy") {
          runtime.policies.register({
            name: "failing",
            evaluate: () => {
              throw failure
            },
          })
        }
        if (phase === "middleware")
          runtime.pipeline.use(() => {
            throw failure
          })
        if (phase === "beforePipeline")
          runtime.hooks.on("beforePipeline", () => {
            throw failure
          })
        runtime.hooks.on("onError", (ctx) => {
          captured = ctx
        })
        runtime.hooks.on("afterPipeline", afterPipeline)

        await expect(runtime.execute(makeReq("/api/resource"), makeRes())).rejects.toBe(failure)

        expect(captured?.meta.trace?.outcome).toBe("error")
        expect(captured?.meta.trace?.endTime).toBeDefined()
        expect(captured?.meta.trace?.events.at(-1)?.type).toBe("RUNTIME_ERROR")
        expect(afterPipeline).not.toHaveBeenCalled()
      }
    )

    it("preserves the request error when an onError hook and its logger throw", async () => {
      const original = new Error("original request failure")
      const runtime = new Runtime({
        logger: {
          info() {},
          error() {
            throw new Error("logger failed")
          },
        },
      })
      runtime.router.group(
        makeGroup("/api", {
          handler: async () => {
            throw original
          },
        })
      )
      runtime.hooks.on("onError", () => {
        throw new Error("cleanup failed")
      })

      await expect(runtime.execute(makeReq("/api/resource"), makeRes())).rejects.toBe(original)
    })

    it("marks a request failed if an afterPipeline hook throws", async () => {
      const runtime = new Runtime()
      const failure = new Error("completion hook failed")
      let captured: OrvaxisContext | undefined
      runtime.router.group(makeGroup("/api"))
      runtime.hooks.on("afterPipeline", () => {
        throw failure
      })
      runtime.hooks.on("onError", (ctx) => {
        captured = ctx
      })

      await expect(runtime.execute(makeReq("/api/resource"), makeRes())).rejects.toBe(failure)

      expect(captured?.meta.trace?.outcome).toBe("error")
      expect(captured?.meta.trace?.endTime).toBeDefined()
    })

    it("records runtime completion separately from an unfinished stream response", async () => {
      const runtime = new Runtime()
      let captured: OrvaxisContext | undefined
      runtime.router.group(
        makeGroup("/api", {
          handler: async (ctx) => {
            ctx.res.write("event: open\\n\\n")
          },
        })
      )
      runtime.hooks.on("afterPipeline", (ctx) => {
        captured = ctx
      })

      await runtime.execute(makeReq("/api/resource"), makeRes())

      expect(captured?.meta.trace).toMatchObject({
        outcome: "success",
        responseSentAtRuntimeEnd: true,
        responseCompletedAtRuntimeEnd: false,
      })
      expect(captured?.meta.trace?.endTime).toBeDefined()
    })

    it("sets ctx.error when an error occurs", async () => {
      const runtime = new Runtime()
      let capturedCtx: OrvaxisContext | undefined

      runtime.hooks.on("onError", (ctx) => {
        capturedCtx = ctx
      })

      await runtime.execute(makeReq("/nope"), makeRes()).catch(() => {})
      expect(capturedCtx?.error).toBeDefined()
      expect(capturedCtx?.error?.message).toContain("Not Found")
    })
  })

  describe("pipeline and middleware", () => {
    it("runs global pipeline middleware", async () => {
      const runtime = new Runtime()
      runtime.router.group(makeGroup("/api"))
      const fn = vi.fn<Middleware>(async (_ctx, next) => next())
      runtime.pipeline.use(fn)

      await runtime.execute(makeReq("/api/resource"), makeRes())
      expect(fn).toHaveBeenCalledOnce()
    })

    it("runs group middleware before route middleware", async () => {
      const order: string[] = []
      const runtime = new Runtime()

      runtime.router.group(
        makeGroup("/api", {
          groupMiddleware: [
            async (_ctx, next) => {
              order.push("group")
              await next()
            },
          ],
          middleware: [
            async (_ctx, next) => {
              order.push("route")
              await next()
            },
          ],
        })
      )

      await runtime.execute(makeReq("/api/resource"), makeRes())
      expect(order).toEqual(["group", "route"])
    })

    it("runs global pipeline before group middleware", async () => {
      const order: string[] = []
      const runtime = new Runtime()

      runtime.pipeline.use(async (_ctx, next) => {
        order.push("global")
        await next()
      })
      runtime.router.group(
        makeGroup("/api", {
          groupMiddleware: [
            async (_ctx, next) => {
              order.push("group")
              await next()
            },
          ],
        })
      )

      await runtime.execute(makeReq("/api/resource"), makeRes())
      expect(order).toEqual(["global", "group"])
    })

    it("stops later phases when global middleware omits next()", async () => {
      const runtime = new Runtime()
      const handler = vi.fn()
      const afterPipeline = vi.fn()
      runtime.pipeline.use(async () => {})
      runtime.router.group(makeGroup("/api", { handler }))
      runtime.hooks.on("afterPipeline", afterPipeline)

      const ctx = await runtime.execute(makeReq("/api/resource"), makeRes())

      expect(handler).not.toHaveBeenCalled()
      expect(afterPipeline).toHaveBeenCalledOnce()
      expect(ctx.meta.trace?.endTime).toBeDefined()
    })

    it.each(["global", "group", "route"] as const)(
      "stops later phases when %s middleware sends a response, even if it calls next()",
      async (layer) => {
        const runtime = new Runtime()
        const handler = vi.fn()
        const afterPipeline = vi.fn()
        const stop: Middleware = async (ctx, next) => {
          ctx.res.status(202).json({ stopped: true })
          await next()
        }
        if (layer === "global") runtime.pipeline.use(stop)
        runtime.router.group(
          makeGroup("/api", {
            handler,
            groupMiddleware: layer === "group" ? [stop] : undefined,
            middleware: layer === "route" ? [stop] : undefined,
          })
        )
        runtime.hooks.on("afterPipeline", afterPipeline)

        const res = makeRes()
        const ctx = await runtime.execute(makeReq("/api/resource"), res)

        expect(res.statusCode).toBe(202)
        expect(handler).not.toHaveBeenCalled()
        expect(afterPipeline).toHaveBeenCalledOnce()
        expect(ctx.meta.trace?.endTime).toBeDefined()
      }
    )
  })

  describe("param routing", () => {
    it("exposes matched params on ctx.meta.route.params", async () => {
      const runtime = new Runtime()
      runtime.router.group({
        prefix: "/users",
        routes: [
          {
            method: "GET",
            path: "/:id",
            handler: async (ctx) => {
              ctx.state.handled = true
            },
          },
        ],
      })

      const ctx = await runtime.execute(makeReq("/users/42"), makeRes())
      expect(ctx.meta.route?.params).toEqual({ id: "42" })
    })
  })

  describe("tracer", () => {
    it("attaches a completed trace to ctx.meta.trace", async () => {
      const runtime = new Runtime()
      runtime.router.group(makeGroup("/api"))

      const ctx = await runtime.execute(makeReq("/api/resource"), makeRes())
      expect(ctx.meta.trace).toBeDefined()
      expect(ctx.meta.trace?.endTime).toBeDefined()
    })

    it("uses req.id as requestId when available", async () => {
      const runtime = new Runtime()
      runtime.router.group(makeGroup("/api"))

      const req = { ...makeReq("/api/resource"), id: "my-custom-id" }
      const ctx = await runtime.execute(req, makeRes())
      expect(ctx.meta.trace?.requestId).toBe("my-custom-id")
    })
  })

  describe("debugger", () => {
    it("populates debug timeline when debugger is enabled", async () => {
      const runtime = new Runtime()
      runtime.debugger.enable()
      runtime.router.group(makeGroup("/api"))

      const ctx = await runtime.execute(makeReq("/api/resource"), makeRes())
      expect(ctx.meta.debug?.timeline.length).toBeGreaterThan(0)
    })

    it("does not populate debug timeline when debugger is disabled", async () => {
      const runtime = new Runtime()
      runtime.router.group(makeGroup("/api"))

      const ctx = await runtime.execute(makeReq("/api/resource"), makeRes())
      expect(ctx.meta.debug).toBeUndefined()
    })
  })

  describe("policy edge cases", () => {
    it("uses a generic fallback that does not name the policy when a group policy denies without reason", async () => {
      const runtime = new Runtime()
      runtime.router.group(
        makeGroup("/api", {
          groupPolicies: [{ name: "silent-blocker", evaluate: async () => ({ allow: false }) }],
        })
      )

      const err = await runtime.execute(makeReq("/api/resource"), makeRes()).catch((e) => e)
      expect(err.message).toBe("Forbidden")
      expect(err.message).not.toContain("silent-blocker")
      expect((err as { policyName?: string }).policyName).toBe("silent-blocker")
      expect(err.status).toBe(403)
    })

    it("propagates custom status from a group policy deny", async () => {
      const runtime = new Runtime()
      runtime.router.group(
        makeGroup("/api", {
          groupPolicies: [
            {
              name: "auth",
              evaluate: async () => ({ allow: false, reason: "Unauthorized", status: 401 }),
            },
          ],
        })
      )

      const err = await runtime.execute(makeReq("/api/resource"), makeRes()).catch((e) => e)
      expect(err.message).toBe("Unauthorized")
      expect(err.status).toBe(401)
    })

    it("respects priority ordering among group policies", async () => {
      const order: string[] = []
      const runtime = new Runtime()
      runtime.router.group(
        makeGroup("/api", {
          groupPolicies: [
            // Two unprioritised + one prioritised forces the sort comparator to be called with
            // (a=defined, b=undefined) AND (a=undefined, b=defined), covering both ?? branches.
            {
              name: "np-1",
              evaluate: async () => {
                order.push("np-1")
                return { allow: true }
              },
            },
            {
              name: "high",
              priority: 10,
              evaluate: async () => {
                order.push("high")
                return { allow: true }
              },
            },
            {
              name: "np-2",
              evaluate: async () => {
                order.push("np-2")
                return { allow: true }
              },
            },
          ],
        })
      )

      await runtime.execute(makeReq("/api/resource"), makeRes())
      expect(order[0]).toBe("high")
    })

    it("does not copy unsafe prototype-pollution keys from group policy modify", async () => {
      const runtime = new Runtime()
      runtime.router.group(
        makeGroup("/api", {
          groupPolicies: [
            {
              name: "polluter",
              evaluate: async () => ({
                allow: true,
                // "constructor" is an own enumerable key — blocked by UNSAFE_KEYS in mergeSafe
                modify: { constructor: "evil", safe: "yes" },
              }),
            },
          ],
        })
      )

      const ctx = await runtime.execute(makeReq("/api/resource"), makeRes())
      expect((ctx.meta as Record<string, unknown>).safe).toBe("yes")
      expect(Object.hasOwn(ctx.meta, "constructor")).toBe(false)
    })
  })

  describe("middleware chain guard", () => {
    it("ignores redundant next() calls (double-next guard)", async () => {
      const handlerCallCount = { n: 0 }
      const runtime = new Runtime()

      runtime.router.group({
        prefix: "/api",
        routes: [
          {
            method: "GET",
            path: "/resource",
            middleware: [
              async (_ctx, next) => {
                await next()
                await next()
              },
            ],
            handler: async () => {
              handlerCallCount.n++
            },
          },
        ],
      })

      await runtime.execute(makeReq("/api/resource"), makeRes())
      expect(handlerCallCount.n).toBe(1)
    })
  })
})
