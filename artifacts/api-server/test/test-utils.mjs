import { createServer } from "node:http";
import app from "../dist/app.mjs";

let server;
let baseUrl = "";

export function createTestApp() {
  if (!server) {
    server = createServer(app);
    return new Promise((resolve) => {
      server.listen(0, "127.0.0.1", () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve({ inject: injectHelper });
      });
    });
  }
  return { inject: injectHelper };
}

async function injectHelper(options) {
  const res = await fetch(`${baseUrl}${options.url}`, {
    method: options.method,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
    body: options.payload ? JSON.stringify(options.payload) : undefined,
  });
  return {
    statusCode: res.status,
    body: await res.text(),
  };
}

export async function closeTestServer() {
  if (server) {
    try {
      server.closeAllConnections?.();
    } catch {
      // closeAllConnections may not exist on older Node versions.
    }
    await new Promise((resolve) => server.close(resolve));
    server = null;
  }
}
