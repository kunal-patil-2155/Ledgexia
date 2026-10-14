---
trigger: model_decision
---
# Adaptive Workflow

Choose process depth from project risk, not project name.

LOW RISK: small/local/simple change → inspect → change → targeted verification.
MEDIUM RISK: multiple files, user-facing behavior, data flow, integration → baseline → plan → implement → automated/manual verification → regression.
HIGH RISK: authentication, authorization, payments, sensitive data, migrations, production infrastructure, destructive operations, security controls, or major refactors → detailed plan → isolated work if useful → adversarial verification → regression → human review before irreversible action.

Do not impose heavyweight ceremony on low-risk work.
Do not use a lightweight workflow for high-risk work.
