import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const dockerfile = read('Dockerfile');
const compose = read('compose.yaml');
const collector = read('deploy/otel/collector.yaml');
const smoke = read('scripts/otel-smoke.sh');
const finalImageSmoke = read('scripts/final-image-agent-smoke.sh');
const keyPrompt = read('scripts/PromptOpenWoofKey.js');
const truenas = read('scripts/truenas.mjs');
const envExample = read('.env.example');
assert(!existsSync(new URL('../scripts/PromptOpenWoofKey.swift', import.meta.url)),
  'The removed Swift key prompt must not return to the repository.');
assert.match(compose, /host_ip: "\$\{EMBEDIFY_BIND_ADDRESS:\?/);
assert.match(compose, /name: \$\{EMBEDIFY_PROXY_NETWORK:\?/);
assert.match(compose, /source: \$\{OPENWOOF_INGEST_KEY_PATH:\?/);
assert.match(envExample, /^EMBEDIFY_BIND_ADDRESS=$/m);
assert.match(envExample, /^EMBEDIFY_PROXY_NETWORK=$/m);
assert.match(envExample, /^OPENWOOF_INGEST_KEY_PATH=$/m);
assert.match(truenas, /keychain-identity/,
  'The operator-side prompt must derive its target from local ignored configuration.');
assert.doesNotMatch(`${compose}\n${envExample}\n${truenas}\n${keyPrompt}`,
  /\b192\.168\.\d{1,3}\.\d{1,3}\b|\/mnt\//,
  'Public deployment sources must not expose machine-specific hosts or host mount paths.');

assert.match(dockerfile, /^FROM otel\/opentelemetry-collector-contrib:0\.165\.0@sha256:e40d61f10c9a617cca1ffd1be4d7e2b3a4b0f0001798ff07e58cabe82e618cea AS collector$/m,
  'Collector build input must be version and digest pinned.');
assert.match(dockerfile, /^FROM eclipse-temurin:25-jdk-alpine-3\.24@sha256:c7c3d0bdf7f2bbc5a05a6712ed334d198360105634ea9adf76fca94f381b1e3f AS jdk$/m,
  'The linked JRE must be built with a digest-pinned musl JDK.');
assert.match(dockerfile, /^FROM bash:5\.3\.20-alpine3\.24@sha256:589adbc588d8ef3c1ec3c68333faf4baf5dccb65d3cb50f6cf3d78cad2d6e1b0 AS runtime$/m,
  'The isolated fixture builder must use a digest-pinned Alpine shell image.');
assert.match(dockerfile, /^FROM alpine:3\.24@sha256:f59abe656b692d901e184be3445e084786602108599d2a51d229c0f5a48c71bf$/m,
  'The minimal musl runtime base must be digest pinned.');
assert.match(dockerfile, /apk add --no-cache ca-certificates-bundle=20261020-r0 libgcc=15\.2\.0-r5 libstdc\+\+=15\.2\.0-r5 zlib=1\.4-r0/,
  'The runtime must pin the fixed certificate bundle, JRE native runtime dependencies, and fixed zlib package with APK metadata.');
assert.match(dockerfile, /ADD --checksum=sha256:[a-f0-9]{64}[\s\\\n]*https:\/\/github\.com\/open-telemetry\/opentelemetry-java-instrumentation\/releases\/download\/v2\.32\.0\/opentelemetry-javaagent\.jar/m,
  'Java agent must be downloaded from the official release with a pinned checksum.');
assert.match(dockerfile, /ENTRYPOINT \["\/opt\/runtime\/bin\/java", "-javaagent:\/opt\/opentelemetry-javaagent\.jar"/,
  'The application must start with the pinned Java agent.');
const agentCopy = 'COPY --from=build --chown=0:0 --chmod=0444 /tmp/opentelemetry-javaagent.jar /opt/opentelemetry-javaagent.jar';
const finalAgentProbe = 'RUN --network=none ["/opt/runtime/bin/java", "-javaagent:/opt/opentelemetry-javaagent.jar", "-version"]';
const agentCopyIndex = dockerfile.indexOf(agentCopy);
const userIndex = dockerfile.indexOf('USER 10001:10001', agentCopyIndex);
const finalAgentProbeIndex = dockerfile.indexOf(finalAgentProbe, userIndex);
const entrypointIndex = dockerfile.indexOf('ENTRYPOINT [', userIndex);
assert(agentCopyIndex >= 0,
  'The root-owned final Java agent must be explicitly readable by the unprivileged app user.');
assert(userIndex > agentCopyIndex && finalAgentProbeIndex > userIndex && entrypointIndex > finalAgentProbeIndex,
  'The final image must load the copied agent as UID 10001 with networking disabled before it is published.');
assert.match(finalImageSmoke, /--network=none[\s\\\n]*--read-only[\s\\\n]*--user 10001:10001[\s\\\n]*--cap-drop=ALL[\s\\\n]*--security-opt=no-new-privileges[\s\\\n]*--pids-limit=128[\s\\\n]*--memory=512m/,
  'The isolated final-image agent smoke must use the production security and resource profile.');
assert.match(finalImageSmoke, /tmpfs-size=16777216,tmpfs-mode=1777,U=true,noexec,nosuid,nodev/,
  'The isolated final-image agent smoke must use the production noexec 16 MiB tmpfs.');
assert.match(finalImageSmoke, /-javaagent:\/opt\/opentelemetry-javaagent\.jar/);
assert.match(finalImageSmoke, /image_ref=\$\{1:\?usage:/,
  'The final-image smoke must accept an already loaded image reference.');
assert.match(finalImageSmoke, /wait_seconds=\$\{2:-120\}/);
assert.match(finalImageSmoke, /wait_seconds > 120/,
  'The final-image startup wait must remain bounded to at most 120 seconds.');
assert.match(finalImageSmoke, /podman run -d --pull=never --platform linux\/amd64 --name/,
  'The full startup smoke must run the preloaded image without pulling or overriding its default entrypoint.');
assert.match(finalImageSmoke, /podman exec "\$container_id" \/opt\/runtime\/bin\/java -cp \/opt\/healthcheck ContainerHealthCheck/,
  'The full startup smoke must poll the image healthcheck under its runtime profile.');
assert.match(finalImageSmoke, /elapsed_seconds=.*app_start_seconds/);
assert.match(finalImageSmoke, /\{\{json \.State\}\}/,
  'Failed startup diagnostics must capture container exit and OOM state before cleanup.');
assert.match(dockerfile, /modules="\$\{modules\},jdk\.crypto\.ec,java\.instrument"/,
  'The reduced runtime must retain the agent module even if app dependencies stop referencing it.');
assert.match(dockerfile, /otelcol-contrib validate --config=\/tmp\/collector\.yaml/,
  'The release build must validate the actual Collector configuration.');
assert.match(dockerfile, /COPY scripts\/OtelSmoke\.java/);
assert.match(dockerfile, /COPY scripts\/otel-smoke\.sh/);
assert.match(dockerfile, /bash \/tmp\/otel-smoke\.sh/,
  'The release build must run isolated runtime telemetry regressions.');
assert.match(dockerfile, /RUN EMBEDIFY_OTEL_SMOKE_APP_JAVA=\/opt\/runtime\/bin\/java/,
  'The isolated smoke must start the app with the actual generated reduced runtime.');
assert(dockerfile.indexOf('jlink \\') < dockerfile.indexOf('RUN EMBEDIFY_OTEL_SMOKE_APP_JAVA='),
  'The app runtime must be generated before its telemetry regression runs.');
assert(smoke.includes('"${EMBEDIFY_OTEL_SMOKE_APP_JAVA:-java}" -javaagent:'),
  'Fixture-only JDK modules must not be required by the shipped app runtime.');
const appHealthWait = smoke.split('wait_for_app_health() {')[1]?.split('\n}\n')[0];
assert(appHealthWait, 'The isolated smoke must retain its application health wait.');
assert.match(appHealthWait, /local deadline=\$\(\(SECONDS \+ 120\)\)/,
  'The application health wait must allow slower private runners up to 120 seconds.');
assert.match(appHealthWait, /read -r -t 1 response/,
  'A stalled local health response must not block the bounded readiness wait.');
assert.match(appHealthWait, /kill -0 "\$app_pid"[\s\S]*?wait "\$app_pid"/,
  'The health wait must fail promptly when the app process exits.');
assert.match(appHealthWait, /"\$response" == 'HTTP\/1\.1 200'\* \|\| "\$response" == 'HTTP\/1\.0 200'\*/,
  'The application health wait must continue to require HTTP 200.');
for (const path of [
  '/opt/otelcol-contrib',
  '/etc/embedify-otel/collector.yaml',
  '/etc/ssl/certs/ca-certificates.crt',
]) assert(dockerfile.includes(path), `The final image is missing ${path}.`);

assert.match(compose, /OTEL_EXPORTER_OTLP_ENDPOINT: http:\/\/otel-collector:4318/);
assert.match(compose, /OTEL_EXPORTER_OTLP_PROTOCOL: http\/protobuf/);
assert.match(compose, /OTEL_SERVICE_NAME: embedify/);
assert.match(compose, /service\.namespace=javadevjt,service\.version=\$\{EMBEDIFY_IMAGE[^\n]+deployment\.environment\.name=production/);
assert.doesNotMatch(compose, /OTEL_EXPORTER_OTLP_HEADERS|OPENWOOF_INGEST_KEY\s*[:=]/,
  'The OpenWoof credential must not be provided through Compose environment variables.');
const collectorService = compose.split(/^  otel-collector:\s*$/m)[1]?.split(/^networks:\s*$/m)[0];
assert(collectorService, 'Compose must define the app-scoped Collector.');
assert.doesNotMatch(collectorService, /^\s+ports:/m, 'Collector receiver ports must remain unpublished.');
assert.match(collectorService, /source: \$\{OPENWOOF_INGEST_KEY_PATH/);
assert.match(collectorService, /target: \/run\/secrets\/openwoof-ingest-key/);
assert.match(collectorService, /read_only: true/);
assert.match(collectorService, /telemetry: null/);
assert.doesNotMatch(collectorService, /proxy:/, 'Collector must not join the public reverse-proxy network.');

assert.match(collector, /scheme: Bearer\n\s+filename: \$\{env:OPENWOOF_INGEST_KEY_FILE\}/,
  'Collector authentication must read the single Bearer credential from the mounted file.');
assert.match(collector, /endpoint: 0\.0\.0\.0:4318/);
assert.match(collector, /endpoint: https:\/\/openwoof\.javadevjt\.tech/);
assert.match(collector, /insecure: false/);
assert.doesNotMatch(collector, /insecure_skip_verify:\s*true|endpoint:\s*http:\/\//i);
const pipelines = collector.split(/^  pipelines:\s*$/m)[1];
assert(pipelines, 'Collector pipelines must be defined.');
for (const signal of ['traces', 'metrics', 'logs']) {
  const pipeline = pipelines.split(new RegExp(`^    ${signal}:\\s*$`, 'm'))[1]?.split(/^    \w+:\s*$/m)[0];
  assert(pipeline, `Collector ${signal} pipeline is required.`);
  assert.match(pipeline, /receivers: \[otlp\]/);
  assert.match(pipeline, /exporters: \[otlphttp\/openwoof\]/);
  assert.match(pipeline, /processors: \[memory_limiter,/);
}
for (const attribute of ['url.full', 'url.original', 'url.query', 'url.path', 'http.url', 'http.target']) {
  assert(collector.includes(`delete_key(attributes, "${attribute}")`), `Collector must remove sensitive ${attribute} fields.`);
}
const metricPolicy = collector.split(/metric_statements:\s*\n/)[1]?.split(/log_statements:\s*\n/)[0];
assert(metricPolicy, 'Collector metric privacy policy must be present.');
for (const attribute of ['server.address', 'server.port', 'network.peer.address', 'network.peer.port', 'net.peer.name', 'net.peer.ip']) {
  assert(metricPolicy.includes(`delete_key(attributes, "${attribute}")`),
    `High-cardinality peer field ${attribute} must not be a metric dimension.`);
}
assert.match(metricPolicy, /context: exemplar/,
  'Metric exemplar filtered attributes need the same targeted privacy policy as datapoints.');
for (const attribute of ['url.full', 'url.original', 'url.query', 'url.path', 'http.url', 'http.target',
  'server.address', 'server.port', 'network.peer.address', 'network.peer.port', 'net.peer.name', 'net.peer.ip']) {
  assert(metricPolicy.includes(`delete_key(exemplar.filtered_attributes, "${attribute}")`),
    `Metric exemplars must remove sensitive ${attribute} fields without dropping the exemplar.`);
}
assert.match(collector, /replace_pattern\(body,/,
  'Log messages must be redacted by targeted URL patterns while retaining their surrounding detail.');
assert.match(collector, /replace_pattern\(attributes\["exception\.message"\]/);
assert.match(collector, /replace_pattern\(attributes\["exception\.stacktrace"\]/);
assert.doesNotMatch(collector, /\(\?:/, 'Collector regular expressions must use RE2-compatible grouping.');
assert.match(collector, /error_mode: propagate/,
  'Collector transformation errors must be visible rather than silently dropping malformed telemetry.');
assert.match(collector, /queue_size: 256/);
assert.match(collector, /max_elapsed_time: 10m/);
assert.doesNotMatch(collector, /delete_key\(.*body|set\(body|"redacted"\) where/,
  'Collector must not delete or replace original log bodies wholesale.');
for (const evidence of [
  'fixture-untraced-log-healthy',
  'fixture-multiline-first',
  'fixture-multiline-second',
  'fixture-redaction-message',
  'http.client.request.duration',
  'http.server.request.duration',
  'Exemplar #0',
  'SMOKE_QUERY',
  'local-agent-export-failure',
  'connection refused',
]) assert(smoke.includes(evidence), `The isolated smoke test must cover ${evidence}.`);

assert.match(keyPrompt, /hiddenAnswer: true/,
  'The OpenWoof key must be entered only through a secure hidden field.');
assert.match(keyPrompt, /--store-keychain/);
assert.match(keyPrompt, /--install-keychain/);
assert.doesNotMatch(keyPrompt, /" -U"|Replace and Install/,
  'The credential helper must preserve existing keys rather than providing an implicit rotation path.');
assert.match(keyPrompt, /throw new Error\("OpenWoof key setup stopped;/,
  'Credential failures must use a fixed nonsecret error and a failing process exit.');
assert.match(keyPrompt, /task\.setStandardInput\(input\)/,
  'Secret handoff to child processes must use a private stdin pipe.');
assert.match(keyPrompt, /task\.setStandardOutput\(output\)/);
assert.match(keyPrompt, /task\.setStandardError\(errorOutput\)/);
assert.match(keyPrompt, /SecItemAdd\(/,
  'New Keychain entries must be created through the native API.');
assert.match(keyPrompt, /SecItemCopyMatching\(/,
  'Keychain reads must address the exact item through the native API.');
assert.doesNotMatch(keyPrompt, /find-generic-password|SecItemUpdate|SecItemDelete/,
  'The ingest helper must not retrieve credentials through subprocess output or change existing entries.');
assert.match(keyPrompt, /install-openwoof-key[\s\S]*?keyBytes/,
  'The retrieved key must be forwarded to TrueNAS only through process stdin.');
assert.doesNotMatch(keyPrompt, /console\.log|console\.write|print\(/,
  'The osascript helper must not print or log the key.');
assert.match(keyPrompt, /return "[^"]*(?:status|installed|cancelled|preserved|stopped)[^"]*"/i,
  'The osascript result must be nonsecret status only.');

console.log('OpenTelemetry build, network, credential, and privacy policy checks passed.');
