import { WebSocketServer, WebSocket } from "ws";
import jwt from "jsonwebtoken";
let wss;
export function attachLive(server) {
  wss = new WebSocketServer({ noServer: true });
  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname !== "/ws") return socket.destroy();
    try {
      const token = url.searchParams.get("token");
      const user = jwt.verify(token || "", process.env.JWT_SECRET);
      wss.handleUpgrade(req, socket, head, ws => { ws.userId = String(user.id); wss.emit("connection", ws); });
    } catch { socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n"); socket.destroy(); }
  });
  wss.on("connection", ws => ws.send(JSON.stringify({ type: "connected", at: new Date().toISOString() })));
  return wss;
}
export function publishRun(run) {
  if (!wss || !run) return;
  const payload = JSON.stringify({ type: "run:update", run });
  for (const client of wss.clients) if (client.readyState === WebSocket.OPEN && client.userId === String(run.userId)) client.send(payload);
}
