import { delimiter } from 'node:path';
import { createBuilder, refExpr, EnvironmentCallbackContext } from './.modules/aspire.js';

const builder = await createBuilder();
const executionContext = await builder.executionContext.get();

const repoRoot = '..';
const postgresDatabase = 'default';
const nodeCommand = process.env.TWENTY_NODE_PATH?.trim() || 'node';
const corepackCommand = process.env.TWENTY_COREPACK_PATH?.trim() || 'corepack';
const nodeBinDirectory = process.env.TWENTY_NODE_BIN_DIR?.trim();
const inheritedPath = process.env.PATH ?? '';
const nodeExecutionPath = nodeBinDirectory ? `${nodeBinDirectory}${delimiter}${inheritedPath}` : undefined;
const dashboardOtlpEndpoint = process.env.ASPIRE_DASHBOARD_OTLP_ENDPOINT_URL?.trim();
const metricsEndpoint = dashboardOtlpEndpoint ? `${dashboardOtlpEndpoint.replace(/\/+$/, '')}/v1/metrics` : undefined;

const postgresPassword = await builder.addParameter('twentyPostgresPassword', { secret: true });
const appSecret = await builder.addParameter('twentyAppSecret', { secret: true });

let postgres = await builder.addPostgres('db', { password: postgresPassword });
postgres = await postgres.withDataVolume();

const database = await postgres.addDatabase(postgresDatabase);
let redis = await builder.addRedis('redis');
redis = await redis.withDataVolume();

if (await executionContext.isRunMode.get()) {
    let install = await builder.addExecutable('install', corepackCommand, repoRoot, ['yarn', 'install', '--immutable']);
    install = await install.withEnvironment('COREPACK_ENABLE_DOWNLOAD_PROMPT', '0');
    if (nodeExecutionPath) {
        install = await install.withEnvironment('PATH', nodeExecutionPath);
    }

    let server = await builder.addExecutable('server', nodeCommand, repoRoot, ['node_modules/nx/bin/nx.js', 'run', 'twenty-server:start:ci']);
    server = await server.withHttpEndpoint({ name: 'http', env: 'NODE_PORT' });
    server = await server.withExternalHttpEndpoints();
    server = await server.withHttpHealthCheck({ path: '/healthz' });
    server = await server.withEnvironment('NODE_ENV', 'development');
    server = await server.withEnvironment('PG_DATABASE_URL', database);
    server = await server.withEnvironment('REDIS_URL', redis);
    server = await server.withEnvironment('APP_SECRET', appSecret);
    server = await server.waitForCompletion(install);
    server = await server.waitFor(postgres);
    server = await server.waitFor(redis);

    if (nodeExecutionPath) {
        server = await server.withEnvironment('PATH', nodeExecutionPath);
    }

    if (metricsEndpoint) {
        server = await server.withEnvironment('METER_DRIVER', 'opentelemetry');
        server = await server.withEnvironment('OTLP_COLLECTOR_METRICS_ENDPOINT_URL', metricsEndpoint);
    }

    let front = await builder.addExecutable('front', nodeCommand, repoRoot, ['node_modules/nx/bin/nx.js', 'run', 'twenty-front:start']);
    front = await front.withHttpEndpoint({ name: 'http', env: 'REACT_APP_PORT' });
    front = await front.withExternalHttpEndpoints();
    front = await front.withEnvironment('NODE_ENV', 'development');
    front = await front.waitForCompletion(install);

    if (nodeExecutionPath) {
        front = await front.withEnvironment('PATH', nodeExecutionPath);
    }

    server = await server.withEnvironmentCallback(async (ctx: EnvironmentCallbackContext) => {
        const serverEndpoint = await server.getEndpoint('http');
        const frontEndpoint = await front.getEndpoint('http');

        await ctx.environmentVariables.set('SERVER_URL', refExpr`${serverEndpoint}`);
        await ctx.environmentVariables.set('FRONTEND_URL', refExpr`${frontEndpoint}`);
    });

    front = await front.withEnvironmentCallback(async (ctx: EnvironmentCallbackContext) => {
        const serverEndpoint = await server.getEndpoint('http');

        await ctx.environmentVariables.set('REACT_APP_SERVER_BASE_URL', refExpr`${serverEndpoint}`);
    });
    front = await front.waitFor(server);

    let worker = await builder.addExecutable('worker', nodeCommand, repoRoot, ['node_modules/nx/bin/nx.js', 'run', 'twenty-server:worker']);
    worker = await worker.withEnvironment('NODE_ENV', 'development');
    worker = await worker.withEnvironment('PG_DATABASE_URL', database);
    worker = await worker.withEnvironment('REDIS_URL', redis);
    worker = await worker.withEnvironment('APP_SECRET', appSecret);
    worker = await worker.withEnvironment('DISABLE_DB_MIGRATIONS', 'true');
    worker = await worker.withEnvironment('DISABLE_CRON_JOBS_REGISTRATION', 'true');
    worker = await worker.waitForCompletion(install);
    worker = await worker.waitFor(postgres);
    worker = await worker.waitFor(redis);
    worker = await worker.waitFor(server);

    if (nodeExecutionPath) {
        worker = await worker.withEnvironment('PATH', nodeExecutionPath);
    }

    worker = await worker.withEnvironmentCallback(async (ctx: EnvironmentCallbackContext) => {
        const serverEndpoint = await server.getEndpoint('http');
        const frontEndpoint = await front.getEndpoint('http');

        await ctx.environmentVariables.set('SERVER_URL', refExpr`${serverEndpoint}`);
        await ctx.environmentVariables.set('FRONTEND_URL', refExpr`${frontEndpoint}`);
    });
}

await builder.build().run();
