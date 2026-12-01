import "@xterm/xterm/css/xterm.css";
import "./style.css";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";

document.querySelector("#app").innerHTML = `
  <main class="shell-app">
    <aside class="sidebar">
      <div class="brand">
        <span class="brand-mark">&gt;_</span>
        <span>EZ-Terminal</span>
      </div>
      <div class="sidebar-section">
        <div class="section-label">Session</div>
        <button class="session-row active" id="currentSession">
          <span class="status-dot"></span>
          <span>
            <strong>Local terminal</strong>
            <small id="sessionState">Connecting...</small>
          </span>
        </button>
      </div>
      <button class="new-session" id="newSession" title="New session (Ctrl/⌘+Shift+N)">
        <span>+</span> New session
      </button>
      <div class="sidebar-footer">
        <span class="shield">◆</span>
        <span id="storageLabel">Local only</span>
      </div>
    </aside>

    <section class="workspace">
      <header class="topbar">
        <button class="icon-button menu-button" id="menuButton" aria-label="Toggle sidebar">☰</button>
        <div class="tab">
          <span class="status-dot"></span>
          <span>bash</span>
          <button class="tab-close" id="tabClose" aria-label="Close terminal">×</button>
        </div>
        <div class="top-actions">
          <button class="icon-button text-button" id="fontDown" title="Decrease font size" aria-label="Decrease font size">A−</button>
          <button class="icon-button text-button" id="fontUp" title="Increase font size" aria-label="Increase font size">A+</button>
          <button class="icon-button" id="copyButton" title="Copy selection" aria-label="Copy selection">⧉</button>
          <button class="icon-button" id="clearButton" title="Clear terminal (Ctrl/⌘+L)" aria-label="Clear terminal">⌫</button>
          <button class="icon-button" id="fullscreenButton" title="Toggle fullscreen" aria-label="Toggle fullscreen">⛶</button>
        </div>
      </header>
      <div class="terminal-wrap" id="terminalWrap">
        <div id="terminal"></div>
      </div>
    </section>
  </main>
`;

const terminalElement = document.querySelector("#terminal");
const terminalWrap = document.querySelector("#terminalWrap");
const sessionState = document.querySelector("#sessionState");
const terminal = new Terminal({
  cursorBlink: true,
  cursorStyle: "block",
  fontFamily: '"SFMono-Regular", Consolas, "Liberation Mono", monospace',
  fontSize: Math.min(24, Math.max(10, Number(localStorage.getItem("ez-terminal-font-size")) || 14)),
  lineHeight: 1.35,
  scrollback: 10000,
  theme: {
    background: "#111214",
    foreground: "#e6e8eb",
    cursor: "#f4f4f5",
    cursorAccent: "#111214",
    selectionBackground: "#3a3d43",
    black: "#151619",
    red: "#f87171",
    green: "#86efac",
    yellow: "#fde68a",
    blue: "#93c5fd",
    magenta: "#d8b4fe",
    cyan: "#67e8f9",
    white: "#d4d4d8",
  },
  allowProposedApi: true,
});

const fitAddon = new FitAddon();
terminal.loadAddon(fitAddon);
terminal.open(terminalElement);

let socket;
let reconnectTimer;
let fitFrame;
let reconnectAttempt = 0;
function fit() {
  fitAddon.fit();
  if (socket?.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify({
      type: "resize",
      cols: terminal.cols,
      rows: terminal.rows,
    }));
  }
}

function scheduleFit() {
  if (fitFrame) cancelAnimationFrame(fitFrame);
  fitFrame = requestAnimationFrame(() => {
    fitFrame = undefined;
    fit();
  });
}

function connect() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = undefined;
  }
  if (socket) socket.close();
  sessionState.textContent = "Connecting...";
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  let sessionId = localStorage.getItem("ez-terminal-session");
  if (!sessionId || !/^[a-zA-Z0-9_-]{8,80}$/.test(sessionId)) {
    sessionId = crypto.randomUUID().replaceAll("-", "").slice(0, 24);
    localStorage.setItem("ez-terminal-session", sessionId);
  }
  socket = new WebSocket(`${protocol}//${location.host}/terminal?session=${encodeURIComponent(sessionId)}`);

  socket.addEventListener("open", () => {
    reconnectAttempt = 0;
    sessionState.textContent = "Connected";
    fit();
  });

  socket.addEventListener("message", (event) => {
    let message;
    try {
      message = JSON.parse(event.data);
    } catch {
      return;
    }
    if (message.type === "data") terminal.write(message.data);
    if (message.type === "session") {
      localStorage.setItem("ez-terminal-session", message.id);
    }
    if (message.type === "error") terminal.writeln(`\r\n\x1b[31m${message.message}\x1b[0m`);
    if (message.type === "exit") {
      sessionState.textContent = "Session ended";
    }
  });

  const thisSocket = socket;
  thisSocket.addEventListener("close", () => {
    if (socket !== thisSocket) return;
    sessionState.textContent = "Disconnected";
    if (document.visibilityState === "visible") {
      const delay = Math.min(10000, 1000 * 2 ** reconnectAttempt);
      reconnectAttempt += 1;
      reconnectTimer = setTimeout(connect, delay);
    }
  });
}

terminal.onData((data) => {
  if (socket?.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify({ type: "input", data }));
  }
});

new ResizeObserver(scheduleFit).observe(terminalWrap);
function startNewSession() {
  localStorage.removeItem("ez-terminal-session");
  if (socket) socket.close();
  terminal.clear();
  terminal.reset();
  connect();
}
document.querySelector("#newSession").addEventListener("click", startNewSession);
document.querySelector("#tabClose").addEventListener("click", startNewSession);
document.querySelector("#clearButton").addEventListener("click", () => {
  terminal.clear();
  terminal.focus();
});
document.querySelector("#fontDown").addEventListener("click", () => {
  terminal.options.fontSize = Math.max(10, terminal.options.fontSize - 1);
  localStorage.setItem("ez-terminal-font-size", String(terminal.options.fontSize));
  scheduleFit();
  terminal.focus();
});
document.querySelector("#fontUp").addEventListener("click", () => {
  terminal.options.fontSize = Math.min(24, terminal.options.fontSize + 1);
  localStorage.setItem("ez-terminal-font-size", String(terminal.options.fontSize));
  scheduleFit();
  terminal.focus();
});
document.querySelector("#copyButton").addEventListener("click", async () => {
  const selection = terminal.getSelection();
  if (!selection) {
    sessionState.textContent = "Select text to copy";
    terminal.focus();
    return;
  }
  try {
    const previousState = sessionState.textContent;
    await navigator.clipboard.writeText(selection);
    sessionState.textContent = "Copied";
    setTimeout(() => {
      if (sessionState.textContent === "Copied") sessionState.textContent = previousState;
    }, 1200);
  } catch (error) {
    sessionState.textContent = `Copy failed: ${error.message}`;
  }
});
document.querySelector("#fullscreenButton").addEventListener("click", async () => {
  const workspace = document.querySelector(".workspace");
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else {
      await workspace.requestFullscreen();
    }
    scheduleFit();
    terminal.focus();
  } catch (error) {
    sessionState.textContent = `Fullscreen unavailable: ${error.message}`;
  }
});
document.querySelector("#menuButton").addEventListener("click", () => {
  document.querySelector(".sidebar").classList.toggle("open");
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  if (socket?.readyState === WebSocket.CLOSED || socket?.readyState === WebSocket.CLOSING) connect();
  scheduleFit();
});
document.addEventListener("fullscreenchange", scheduleFit);

terminal.attachCustomKeyEventHandler((event) => {
  if (event.type !== "keydown" || !(event.ctrlKey || event.metaKey)) return true;
  if (event.key.toLowerCase() === "l") {
    event.preventDefault();
    terminal.clear();
    return false;
  }
  if (event.key.toLowerCase() === "n" && event.shiftKey) {
    event.preventDefault();
    startNewSession();
    return false;
  }
  return true;
});

fetch("/api/status")
  .then((response) => response.json())
  .then((status) => {
    document.querySelector("#storageLabel").textContent =
      status.mode === "docker" ? "Docker storage" : "Local host storage";
  })
  .catch((error) => {
    sessionState.textContent = `Status unavailable: ${error.message}`;
  });

connect();
