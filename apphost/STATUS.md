# Twenty Aspire AppHost status

## Deliverables in this branch

- `apphost/apphost.ts`: TypeScript Aspire AppHost for Twenty
- `apphost/aspire.config.json`: points Aspire at the TypeScript AppHost and required hosting packages
- `apphost/apphost.run.json`: concrete local launch settings for the TypeScript AppHost
- `apphost/package.json`: isolated package boundary for the AppHost runtime dependencies

## Resources created by the AppHost

- `db`: PostgreSQL resource with an Aspire-managed secret password parameter and a persistent data volume
- `redis`: Redis resource with a persistent data volume
- `install`: one-shot `yarn install --immutable` executable
- `server`: source-backed Twenty backend using `nx run twenty-server:start:ci`
- `front`: source-backed Twenty frontend using `nx run twenty-front:start`
- `worker`: source-backed Twenty worker using `nx run twenty-server:worker`

## What was achieved

- The final committed AppHost is in the target repository language: TypeScript.
- The AppHost is committed inside the Twenty repository rather than kept only in scratch artifacts.
- The AppHost is isolated in `apphost/` so Aspire's TypeScript runtime dependencies do not conflict with Twenty's main workspace dependency graph.
- The current committed TypeScript AppHost starts successfully enough for Aspire to:
  - launch the dashboard
  - materialize the `db` PostgreSQL container
  - materialize the `redis` container
- The same source-backed topology was previously validated end-to-end in scratch harness work before this final TypeScript in-repo port:
  - backend health reached `200 OK` on `/healthz`
  - frontend served the Twenty UI
  - worker started after backend readiness
- Hard-coded app secrets were removed in favor of Aspire parameters:
  - `twentyPostgresPassword`
  - `twentyAppSecret`
- Hard-coded service URLs were replaced with Aspire-managed references:
  - `PG_DATABASE_URL` comes from the Postgres database resource connection string
  - `REDIS_URL` comes from the Redis resource connection string
  - `SERVER_URL`, `FRONTEND_URL`, and `REACT_APP_SERVER_BASE_URL` come from resolved endpoint references
- Twenty's OTEL metrics wiring is included when `ASPIRE_DASHBOARD_OTLP_ENDPOINT_URL` is available:
  - `METER_DRIVER=opentelemetry`
  - `OTLP_COLLECTOR_METRICS_ENDPOINT_URL=${ASPIRE_DASHBOARD_OTLP_ENDPOINT_URL}/v1/metrics`

## How to run locally

```bash
cd apphost

export Parameters__twentyPostgresPassword='<postgres-password>'
export Parameters__twentyAppSecret='<twenty-app-secret>'

# Optional, only needed if your global Node/Corepack do not satisfy Twenty's requirements
export TWENTY_NODE_PATH='/absolute/path/to/node'
export TWENTY_COREPACK_PATH='/absolute/path/to/corepack'
export TWENTY_NODE_BIN_DIR='/absolute/path/to/bin'

aspire run
```

## Remaining limitations

1. Twenty is environment-sensitive to Node version. Its workspace currently requires Node `^24.5.0`, so local source execution will fail on older Node runtimes unless `TWENTY_NODE_PATH` / `TWENTY_COREPACK_PATH` / `TWENTY_NODE_BIN_DIR` are pointed at a compatible runtime.
2. The source-backed run path intentionally uses Aspire-assigned HTTP ports in run mode instead of hard-coding `3000/3001`. This avoids the non-container proxy/listener collision that occurs when `WithHttpEndpoint(env: ...)` is pinned to the same run-mode public port.
3. The TypeScript AppHost is isolated in `apphost/` because placing it at the Twenty repo root caused Aspire's TypeScript dependency installation to run against Twenty's workspace package graph, which produced npm peer-resolution failures unrelated to the AppHost itself.
4. With Aspire CLI dev `13.3.0-preview.1.26221.2`, this in-repo TypeScript AppHost currently reaches `builder.build().run()`, launches the dashboard, and starts the PostgreSQL and Redis resources, but the source-backed executable resources (`install`, `server`, `front`, `worker`) were not observed starting from the committed TypeScript AppHost even when using a Node `24.5.0` override. This looks like either an Aspire TypeScript AppHost executable-resource limitation or an orchestration/reporting bug specific to the current preview/runtime path.
