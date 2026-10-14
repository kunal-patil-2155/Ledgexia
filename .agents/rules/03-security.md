---
trigger: model_decision
---
# Security and Safety

- Never expose secrets, credentials, tokens, private keys, or sensitive data.
- Never weaken authentication, authorization, validation, sandboxing, security headers, database rules, or access controls merely to make a test pass.
- Treat client-side checks as UX controls, not the final authorization boundary where a server/data layer exists.
- Inspect authorization/IDOR, injection, XSS, CSRF where applicable, unsafe file handling, secret exposure, dependency risk, insecure configuration, and logging of sensitive data when relevant.
- Production/destructive operations require explicit human approval when the action can cause irreversible impact.
- Prefer least privilege and development/staging environments for experiments.
