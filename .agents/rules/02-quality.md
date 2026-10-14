---
trigger: model_decision
---
# Quality Gates

For meaningful work, establish:
1. What was requested.
2. What currently exists.
3. What changed.
4. What was verified.
5. What remains uncertain.

Verification should use the project's real tools whenever practical: build, type/lint/static checks, unit/integration tests, browser/device tests, API tests, database checks, security checks, performance checks, or manual acceptance checks.

A passing test suite does not automatically prove the feature is correct. Verify the actual acceptance criteria and critical user journey.
