# CareerLens web client

Use Node 22 and run `npm ci` then `npm run dev` here. Follow the [root setup](../README.md) for the API and database. The default API is http://127.0.0.1:8000. Vite reads public overrides from `.env.local` at startup or build time.

`src/main.jsx` mounts the React app. `src/App.jsx` owns browser history and navigation between workspaces. `src/context/AuthContext.jsx` restores the account. Feature components call `src/services/api`. Preserve the design tokens, responsive layout and both themes. See [API coverage](../docs/api-inventory.md) before adding a client.

Run `npm run lint`, `npm test` and `npm run build`. On a memory-constrained machine use `npm test -- --maxWorkers=2`. Vitest uses a simulated DOM. Check browser permissions, camera, audio and fullscreen separately. Deploy `dist/` with a rewrite to index.html for application routes.
