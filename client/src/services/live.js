export function connectLive(onRun) {
  const token = localStorage.getItem("pdc_token");
  if (!token) return () => {};
  const apiBase = import.meta.env.VITE_API_URL || "http://localhost:4000/api";
  const base = new URL(apiBase, window.location.href);
  const protocol = base.protocol === "https:" ? "wss:" : "ws:";
  const ws = new WebSocket(`${protocol}//${base.host}/ws?token=${encodeURIComponent(token)}`);
  ws.onmessage = event => { try { const data = JSON.parse(event.data); if (data.type === "run:update") onRun?.(data.run); } catch {} };
  return () => ws.close();
}
