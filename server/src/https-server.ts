import https from "https";
import fs from "fs";
import net from "net";
import { SSEServerTransport } from "@modelcontextprotocol/sdk/server/sse.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";

interface Session {
  transport: SSEServerTransport;
  server: Server;
}

export async function createHttpsServer(
  certPath: string,
  keyPath: string,
  port: number,
  mcpServer: Server
): Promise<{ server: https.Server; url: string }> {
  await assertPortAvailable(port);

  const options = {
    key: fs.readFileSync(keyPath),
    cert: fs.readFileSync(certPath),
  };

  const sessions = new Map<string, Session>();

  const httpsServer = https.createServer(options, async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");

    if (req.method === "OPTIONS") {
      res.writeHead(204).end();
      return;
    }

    const url = new URL(req.url || "/", `https://${req.headers.host}`);

    if (url.pathname === "/sse" && req.method === "GET") {
      const transport = new SSEServerTransport("/message", res);
      const sessionId = transport.sessionId;

      sessions.set(sessionId, { transport, server: mcpServer });

      res.on("close", () => {
        sessions.delete(sessionId);
      });

      await mcpServer.connect(transport);
      return;
    }

    if (url.pathname === "/message" && req.method === "POST") {
      const sessionId = url.searchParams.get("sessionId");
      if (!sessionId) {
        res.writeHead(400).end("Missing sessionId");
        return;
      }

      const session = sessions.get(sessionId);
      if (!session) {
        res.writeHead(404).end("Session not found");
        return;
      }

      await session.transport.handlePostMessage(req, res);
      return;
    }

    res.writeHead(404).end("Not found");
  });

  await new Promise<void>((resolve, reject) => {
    const handleError = (error: Error) => {
      httpsServer.off("listening", handleListening);
      reject(formatPortBindError(port, error));
    };

    const handleListening = () => {
      httpsServer.off("error", handleError);
      console.error(`HTTPS SSE server running at https://127.0.0.1:${port}/sse`);
      resolve();
    };

    httpsServer.once("error", handleError);
    httpsServer.once("listening", handleListening);
    httpsServer.listen(port, "127.0.0.1");
  });

  return { server: httpsServer, url: `https://127.0.0.1:${port}/sse` };
}

export async function assertPortAvailable(port: number): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const server = net.createServer();

    const handleError = (error: Error) => {
      server.off("listening", handleListening);
      reject(formatPortBindError(port, error));
    };

    const handleListening = () => {
      server.off("error", handleError);
      server.close((closeError) => {
        if (closeError) {
          reject(closeError);
          return;
        }
        resolve();
      });
    };

    server.once("error", handleError);
    server.once("listening", handleListening);
    server.listen(port, "127.0.0.1");
  });
}

function formatPortBindError(port: number, error: Error): Error {
  const code = (error as NodeJS.ErrnoException).code;
  if (code === "EADDRINUSE") {
    return new Error(
      `端口 ${port} 已被占用，请更换端口或先停止占用该端口的程序。`
    );
  }

  return new Error(`无法监听端口 ${port}: ${error.message}`);
}
