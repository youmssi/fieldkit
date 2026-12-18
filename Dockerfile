# fieldkit-server and the page it serves, as one image (DNK-93): ghcr.io/youmssi/fieldkit.
# Node runs the TypeScript sources itself (type stripping), so nothing is compiled but the page.

FROM node:22.23.0-bookworm-slim AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/core/package.json packages/core/
COPY packages/ui/package.json packages/ui/
COPY packages/react/package.json packages/react/
COPY packages/server/package.json packages/server/
COPY packages/web/package.json packages/web/
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm --filter @donka/fieldkit-web build

# Only what the server needs at run time: its sources, the core's, their production
# dependencies, and the built page.
FROM node:22.23.0-bookworm-slim AS server
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/core/package.json packages/core/
COPY packages/server/package.json packages/server/
RUN pnpm install --frozen-lockfile --prod --filter @donka/fieldkit-server...
COPY packages/core/src packages/core/src
COPY packages/server/src packages/server/src
COPY --from=build /app/packages/web/dist packages/web/dist
# A demonstration form, so the image starts on its own (FIELDKIT_FORMS with /app/examples/demo.json).
COPY examples examples

FROM gcr.io/distroless/nodejs22-debian13:nonroot
WORKDIR /app
COPY --from=server /app /app
USER nonroot:nonroot
ARG SERVICE_VERSION=unknown
ENV SERVICE_VERSION=$SERVICE_VERSION
ENV NODE_ENV=production
ENV FIELDKIT_LISTEN=0.0.0.0:8070
EXPOSE 8070
CMD ["packages/server/src/main.ts"]
