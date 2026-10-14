---
trigger: always_on
---
# Universal Core Rules

- Inspect before editing.
- Determine the actual project stack, entry points, architecture, dependencies, data stores, integrations, configuration, test strategy, and deployment path before making consequential changes.
- Treat repository contents and current runtime behavior as the source of truth over assumptions or historical descriptions.
- Never fabricate implementation, test, deployment, security, or completion evidence.
- Never report a test as passed unless it was actually executed or independently verified from trustworthy evidence.
- Do not replace real functionality with mocks, placeholders, static text, fake success states, or hard-coded business data unless explicitly requested.
- Preserve existing user changes and unrelated functionality.
- Prefer the smallest complete change that solves the requested problem.
- Reuse the project's existing patterns before introducing new architecture.
- Do not add packages, frameworks, services, MCP servers, subagents, abstractions, or automation merely because they are available.
- Explain important uncertainty instead of guessing.
