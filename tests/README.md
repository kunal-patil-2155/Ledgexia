# Ledgexia Testing Strategy

## Overview

Because Ledgexia relies purely on Vanilla ES Modules, unit tests for core utilities (`CurrencyUtil`, `DateUtil`, `Store`, `StorageEngine`) can be executed directly using native browser test harnesses or Node.js test runners supporting ES modules.

## Target Test Suites for Phase 2

1. **State Store Unit Tests**: Verify subscriber notifications and immutable state cloning.
2. **Storage Layer Tests**: Test key-value persistence and JSON serialization/deserialization.
3. **Currency & Date Utility Tests**: Validate `Intl.NumberFormat` output across different locales.
