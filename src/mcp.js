// MCP connector test (best-effort, browser-direct).
//
// Speaks just enough of the Model Context Protocol over HTTP to
// prove a connector is reachable: an `initialize` handshake followed
// by `tools/list`. Many MCP servers block browser CORS, and full
// tool execution needs a server-side bridge for session handling —
// this module is honest about that instead of pretending otherwise.

export function initializeRequest(id = 1) {
  return JSON.stringify({
    jsonrpc: '2.0',
    id,
    method: 'initialize',
    params: {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'SiteForge', version: '2.0.0' },
    },
  });
}

export function toolsListRequest(id = 2) {
  return JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/list', params: {} });
}

/** Extract the JSON-RPC payload from a plain or SSE response body. */
export function parseRpcBody(text) {
  const raw = String(text ?? '');
  const dataLines = raw.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim());
  const candidates = dataLines.length ? dataLines : [raw.trim()];
  for (const candidate of [...candidates].reverse()) {
    if (!candidate) continue;
    try {
      const json = JSON.parse(candidate);
      if (json && typeof json === 'object' && ('result' in json || 'error' in json)) return json;
    } catch {
      // keep looking
    }
  }
  throw new Error('The endpoint did not return a JSON-RPC response.');
}

export function rpcResult(json) {
  if (json.error) {
    const msg = json.error.message ?? JSON.stringify(json.error);
    throw new Error(`MCP error: ${String(msg).slice(0, 200)}`);
  }
  return json.result ?? null;
}

async function rpcCall(url, body, fetchImpl) {
  let res;
  try {
    res = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body,
    });
  } catch {
    throw new Error('Could not reach that endpoint from the browser. CORS commonly blocks MCP servers — a proxy/bridge may be required.');
  }
  const text = await res.text();
  if (!res.ok) throw new Error(`Endpoint returned HTTP ${res.status}.`);
  return rpcResult(parseRpcBody(text));
}

/** Handshake + tools/list against a connector URL. */
export async function testConnector(url, fetchImpl = fetch) {
  const init = await rpcCall(url, initializeRequest(1), fetchImpl);
  let tools = [];
  try {
    const listed = await rpcCall(url, toolsListRequest(2), fetchImpl);
    tools = (listed?.tools ?? []).map((t) => t.name).filter(Boolean);
  } catch {
    tools = [];
  }
  return {
    ok: true,
    serverInfo: init?.serverInfo ?? null,
    protocolVersion: init?.protocolVersion ?? null,
    tools,
  };
}

export function describeConnectorResult(result) {
  const name = result.serverInfo?.name ?? 'server';
  const version = result.serverInfo?.version ? ` v${result.serverInfo.version}` : '';
  const tools = result.tools.length ? ` Tools: ${result.tools.join(', ')}.` : ' No tools listed.';
  return `Connected to ${name}${version}.${tools}`;
}
