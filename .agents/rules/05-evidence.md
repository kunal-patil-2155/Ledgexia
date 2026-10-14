---
trigger: model_decision
---
# Evidence-Based Completion

Completion claims must distinguish:
- Implemented: code/configuration exists.
- Verified: relevant checks actually passed.
- Accepted: behavior matches the requested acceptance criteria.
- Production-ready: release risks were assessed and required gates passed.

Never collapse these into one unsupported statement such as “everything is fixed.”
Record failed checks, skipped checks, environmental limitations, and unresolved risks.
