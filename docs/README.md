# immish-photosort documentation

[Get started](../README.md#get-started) · [Environment variables](environment-variables.md) · [Sorting photos together](sorting.md) · [Deployment and operations](operations.md) · [Cloudflare Access](cloudflare-access.md)

## For contributors and coding agents

- [Project specification](specification/PhotoSort-Specification-Agent.md) covers the expected behavior and implementation constraints.
- [Development and testing](development.md) covers the stack, local demo, integration tests and Docker releases.
- [Verification and remaining limits](verification.md) records the test matrix and known limitations.
- [Immich OpenAPI schema](immich.json) is the pinned input for [the client generator](../generate.mjs).

Use the disposable test stacks for destructive scenarios. Keep user libraries and demo volumes separate.
