# Ledgexia Architectural Specification

## Overview

Ledgexia follows a strictly decoupled 4-layer frontend architecture:

```
+-------------------------------------------------------+
|                       UI Layer                        |
|  (HTML Shells, CSS Components, Toast, Modal, Tables) |
+---------------------------+---------------------------+
                            |
                            v
+-------------------------------------------------------+
|                  Application Logic                    |
|       (App Bootstrap, Client Router, EventBus)        |
+---------------------------+---------------------------+
                            |
                            v
+-------------------------------------------------------+
|                    Business Logic                     |
|  (State Store, Feature Modules, Intelligence Hub)     |
+---------------------------+---------------------------+
                            |
                            v
+-------------------------------------------------------+
|                      Data Layer                       |
|   (Storage Abstraction Engine, localStorage, IndexedDB)|
+-------------------------------------------------------+
```

## State Management (`js/core/state.js`)

Central state is managed by a lightweight `Store` singleton using the Publish/Subscribe pattern:

```js
import { store } from './core/state.js';

// Subscribe to state changes
const unsubscribe = store.subscribe((newState) => {
  console.log('State updated:', newState);
});

// Update state
store.setState({
  settings: { theme: 'light' }
});
```

## Storage Layer (`js/data/storage.js`)

The application does not access `localStorage` directly in UI code. All calls pass through `StorageEngine`:

- `getData(key)`: Synchronous fetch from localStorage cache.
- `setData(key, value)`: Writes to localStorage and shadow-persists to IndexedDB.
- `exportData()`: Produces JSON payload of all state records.
- `importData(payload)`: Restores state payload.
