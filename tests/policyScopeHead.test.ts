import { describe, expect, it } from "vitest"
import { Orvaxis } from "../core/Orvaxis"
import { testRequest } from "../core/testHarness"
import type { Policy, Route } from "../types"

const requireUser: Policy = {
  name: "require-user",
  scope: { method: "GET" },
  evaluate: (ctx) => (ctx.req.headers["x-user"] ? { allow: true } : { allow: false, status: 401 }),
}

function app(routes: Route[]) {
  const calls: string[] = []
  const a = new Orvaxis()
  a.policy(requireUser)
  a.group({
    prefix: "/api",
    routes: routes.map((route) => ({
      ...route,
      handler: (ctx) => {
        calls.push(route.method)
        ctx.res.json({ secret: "payroll" })
      },
    })),
  })
  return { app: a, calls }
}

const get: Route = { method: "GET", path: "/secret", handler: () => {} }

describe("policies scoped to GET and HEAD requests", () => {
  it("applies a GET-scoped policy to a HEAD request served by the GET route", async () => {
    const { app: a, calls } = app([get])

    const head = await testRequest(a, { method: "HEAD", path: "/api/secret" })
    expect(head.status).toBe(401)
    expect(calls).toEqual([])

    const allowed = await testRequest(a, {
      method: "HEAD",
      path: "/api/secret",
      headers: { "x-user": "alice" },
    })
    expect(allowed.status).toBe(200)
    expect(calls).toEqual(["GET"])
  })

  it("counts a GET-scoped policy as covering the GET route", () => {
    const { app: a } = app([get])
    expect(a.unprotectedRoutes()).toEqual([])
  })

  it("does not apply a GET-scoped policy to an explicit HEAD route", async () => {
    const { app: a, calls } = app([get, { method: "HEAD", path: "/secret", handler: () => {} }])

    const head = await testRequest(a, { method: "HEAD", path: "/api/secret" })
    expect(head.status).toBe(200)
    expect(calls).toEqual(["HEAD"])
  })
})
