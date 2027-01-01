require('dotenv').config();

const express = require('express');
const cors = require('cors');
const axios = require('axios');
const https = require('https');
const path = require('path');

/**
 * @typedef {'get' | 'post'} HttpMethod
 */

/**
 * @typedef {'qemu' | 'lxc'} GuestType
 * Proxmox guest kind: `qemu` is a virtual machine, `lxc` is a container.
 */

/**
 * @typedef {object} ProxmoxRequestOptions
 * @property {Record<string, string>} [params] - Query string parameters.
 * @property {unknown} [data] - Request body.
 */

/**
 * @typedef {object} ClusterResource
 * One entry of the Proxmox `/cluster/resources` listing. Only the fields used here are described.
 * @property {string} type - Resource kind, e.g. `qemu` or `lxc`.
 * @property {string} node - Name of the node that hosts the resource.
 * @property {number} vmid - Cluster-wide guest ID.
 * @property {number} [maxcpu] - Number of CPUs allocated to the guest.
 */

const {
  PROXMOX_HOST,
  PROXMOX_PORT = '8006',
  PROXMOX_USER,
  PROXMOX_PASSWORD,
  PROXMOX_ALLOW_SELF_SIGNED = 'true',
  PORT = '5000',
} = process.env;

if (!PROXMOX_HOST || !PROXMOX_USER || !PROXMOX_PASSWORD) {
  console.error(
    'Missing Proxmox connection details. Copy .env.example to .env and fill in PROXMOX_HOST, PROXMOX_USER, PROXMOX_PASSWORD.'
  );
  process.exit(1);
}

const PROXMOX_BASE_URL = `https://${PROXMOX_HOST}:${PROXMOX_PORT}/api2/json`;
const PROXMOX_TIMEOUT_MS = 10 * 1000;

// Proxmox tickets are valid for 2 hours; refresh a bit early.
const TICKET_LIFETIME_MS = 110 * 60 * 1000;

// The container that runs this dashboard; stopping it would kill the dashboard itself.
// Keep in sync with PROTECTED_CONTAINER_IDS in src/components/ContainerManager.js.
const DASHBOARD_CONTAINER_ID = 120;

// Proxmox node names are single DNS labels.
const NODE_NAME_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;

// Proxmox guest IDs range from 100 to 999999999.
const GUEST_ID_PATTERN = /^[1-9][0-9]{2,8}$/;

const BUILD_PATH = path.join(__dirname, 'build');

const proxmoxClient = axios.create({
  baseURL: PROXMOX_BASE_URL,
  httpsAgent: new https.Agent({
    rejectUnauthorized: PROXMOX_ALLOW_SELF_SIGNED !== 'true',
  }),
  timeout: PROXMOX_TIMEOUT_MS,
});

/** @type {string | null} */
let ticket = null;
/** @type {string | null} */
let csrfToken = null;
let ticketExpiresAt = 0;

/**
 * Logs in to Proxmox and stores the resulting ticket and CSRF token for later requests.
 *
 * @returns {Promise<void>} Resolves once the module-level session has been replaced.
 * @throws {import('axios').AxiosError} When Proxmox is unreachable or rejects the credentials.
 */
async function authenticate() {
  const response = await proxmoxClient.post(
    '/access/ticket',
    new URLSearchParams({
      username: PROXMOX_USER,
      password: PROXMOX_PASSWORD,
    })
  );

  const { data: session } = response.data;
  ticket = session.ticket;
  csrfToken = session.CSRFPreventionToken;
  ticketExpiresAt = Date.now() + TICKET_LIFETIME_MS;
  console.log(`[proxmox] Authenticated as ${PROXMOX_USER} against ${PROXMOX_HOST}:${PROXMOX_PORT}`);
}

/**
 * Logs in only when there is no ticket yet or the current one is due for renewal.
 *
 * @returns {Promise<void>} Resolves once a usable ticket is available.
 * @throws {import('axios').AxiosError} When a required login fails.
 */
async function ensureAuthenticated() {
  if (!ticket || Date.now() >= ticketExpiresAt) {
    await authenticate();
  }
}

/**
 * Sends one request to Proxmox using the current session, without any retry.
 *
 * @param {HttpMethod} method - HTTP method; anything but `get` also sends the CSRF token.
 * @param {string} url - Path below `/api2/json`. Interpolated values must already be validated.
 * @param {ProxmoxRequestOptions} options - Query parameters and body to send.
 * @returns {Promise<unknown>} The payload, unwrapped from Proxmox's `data` envelope.
 * @throws {import('axios').AxiosError} When the request fails or returns an error status.
 */
async function sendProxmoxRequest(method, url, { params, data }) {
  const headers = { Cookie: `PVEAuthCookie=${ticket}` };
  if (method !== 'get') {
    headers.CSRFPreventionToken = csrfToken;
  }

  const response = await proxmoxClient.request({ method, url, params, data, headers });
  return response.data.data;
}

/**
 * Sends an authenticated request to Proxmox, logging in again and retrying once if the ticket
 * is rejected.
 *
 * @param {HttpMethod} method - HTTP method to use.
 * @param {string} url - Path below `/api2/json`. Interpolated values must already be validated.
 * @param {ProxmoxRequestOptions} [options={}] - Query parameters and body to send.
 * @returns {Promise<unknown>} The payload, unwrapped from Proxmox's `data` envelope.
 * @throws {import('axios').AxiosError} When login, the request, or its single retry fails.
 */
async function proxmoxRequest(method, url, options = {}) {
  await ensureAuthenticated();

  try {
    return await sendProxmoxRequest(method, url, options);
  } catch (error) {
    if (error.response?.status !== 401) {
      throw error;
    }
    await authenticate();
    return sendProxmoxRequest(method, url, options);
  }
}

/**
 * Lists the guests of one type that are hosted on a node.
 *
 * @param {string} nodeName - Node whose guests should be returned.
 * @param {GuestType} guestType - Kind of guest to include.
 * @returns {Promise<ClusterResource[]>} Matching guests, in the order Proxmox reports them.
 * @throws {import('axios').AxiosError} When the Proxmox request fails.
 */
async function listGuests(nodeName, guestType) {
  const resources = /** @type {ClusterResource[]} */ (
    await proxmoxRequest('get', '/cluster/resources', { params: { type: 'vm' } })
  );
  return resources.filter(
    (resource) => resource.type === guestType && resource.node === nodeName
  );
}

/**
 * Logs a failed request and reports it to the API client.
 *
 * Error bodies returned by Proxmox are passed through. Connection-level failures are only
 * described in the server log, because their messages contain internal addresses.
 *
 * @param {import('express').Response} response - Response to send the error on.
 * @param {import('axios').AxiosError} error - Failure raised while handling the request.
 * @returns {void}
 */
function sendErrorResponse(response, error) {
  const status = error.response?.status ?? 500;
  const upstreamBody = error.response?.data;

  console.error('[proxmox] request failed:');
  console.error('  Status:', status);
  console.error('  URL:', error.config?.url);
  console.error('  Message:', error.message);
  console.error('  Response:', JSON.stringify(upstreamBody, null, 2));

  const clientMessage = error.response
    ? `Proxmox request failed with status ${status}`
    : 'The dashboard server could not complete the request to Proxmox';
  response.status(status).json({ error: upstreamBody || clientMessage });
}

/**
 * Wraps an async route so that its result is sent as JSON and its failures are reported.
 *
 * @param {(request: import('express').Request) => Promise<unknown>} loadResult - Produces the
 *   JSON body for a request.
 * @returns {import('express').RequestHandler} Handler that never leaves a rejection unhandled.
 */
function createJsonRoute(loadResult) {
  return async (request, response) => {
    try {
      response.json(await loadResult(request));
    } catch (error) {
      sendErrorResponse(response, error);
    }
  };
}

/**
 * Creates a route that changes the power state of the guest named in the request path.
 *
 * @param {GuestType} guestType - Kind of guest the route controls.
 * @param {'start' | 'stop'} action - Power action to request from Proxmox.
 * @returns {import('express').RequestHandler} Handler that responds with the Proxmox task ID.
 */
function createGuestActionRoute(guestType, action) {
  return createJsonRoute((request) => {
    const { node, vmid } = request.params;
    return proxmoxRequest('post', `/nodes/${node}/${guestType}/${vmid}/status/${action}`);
  });
}

/**
 * Creates an `app.param` callback that answers with HTTP 400 when a path parameter is malformed.
 *
 * Express decodes `%2F` and `%3F` in parameters, so unchecked values could redirect a request to
 * a different Proxmox endpoint.
 *
 * @param {RegExp} pattern - Pattern the whole value must match.
 * @param {string} description - Human-readable parameter name used in the error message.
 * @returns {import('express').RequestParamHandler} The validating callback.
 */
function createParameterValidator(pattern, description) {
  return (request, response, next, value) => {
    if (!pattern.test(value)) {
      response.status(400).json({ error: `Invalid ${description}` });
      return;
    }
    next();
  };
}

/**
 * Rejects requests that would stop the container running this dashboard.
 *
 * @param {import('express').Request} request - Request whose `vmid` parameter is checked.
 * @param {import('express').Response} response - Receives HTTP 403 for the protected container.
 * @param {import('express').NextFunction} next - Continues to the stop route otherwise.
 * @returns {void}
 */
function rejectDashboardContainer(request, response, next) {
  if (Number(request.params.vmid) === DASHBOARD_CONTAINER_ID) {
    response.status(403).json({ error: 'Refusing to stop the dashboard container' });
    return;
  }
  next();
}

/**
 * Serves the React entry page for every path that is not part of the API.
 *
 * @param {import('express').Request} request - Incoming page request.
 * @param {import('express').Response} response - Response the page is sent on.
 * @param {import('express').NextFunction} next - Receives API paths and a missing build as "not
 *   found", and any other file error as a failure.
 * @returns {void}
 */
function serveClientApp(request, response, next) {
  if (request.path.startsWith('/api')) {
    next();
    return;
  }

  response.sendFile(path.join(BUILD_PATH, 'index.html'), (error) => {
    if (!error) {
      return;
    }
    // There is no build during development, which is an ordinary 404.
    if (error.code === 'ENOENT') {
      next();
      return;
    }
    next(error);
  });
}

const app = express();
app.use(cors());
app.use(express.json());

app.param('node', createParameterValidator(NODE_NAME_PATTERN, 'node name'));
app.param('vmid', createParameterValidator(GUEST_ID_PATTERN, 'guest ID'));

app.get('/api/cluster/status', createJsonRoute(() => proxmoxRequest('get', '/cluster/status')));

app.get('/api/nodes', createJsonRoute(() => proxmoxRequest('get', '/nodes')));

app.get(
  '/api/nodes/:node',
  createJsonRoute((request) => proxmoxRequest('get', `/nodes/${request.params.node}/status`))
);

app.get(
  '/api/nodes/:node/vms',
  createJsonRoute(async (request) => {
    const virtualMachines = await listGuests(request.params.node, 'qemu');
    // Match the shape of Proxmox's own /nodes/:node/qemu listing.
    return virtualMachines.map((resource) => ({ ...resource, cpus: resource.maxcpu }));
  })
);

app.get(
  '/api/nodes/:node/lxc',
  createJsonRoute((request) => listGuests(request.params.node, 'lxc'))
);

app.post('/api/nodes/:node/lxc/:vmid/start', createGuestActionRoute('lxc', 'start'));

app.post(
  '/api/nodes/:node/lxc/:vmid/stop',
  rejectDashboardContainer,
  createGuestActionRoute('lxc', 'stop')
);

app.get(
  '/api/nodes/:node/qemu/:vmid/status',
  createJsonRoute((request) => {
    const { node, vmid } = request.params;
    return proxmoxRequest('get', `/nodes/${node}/qemu/${vmid}/status/current`);
  })
);

app.post('/api/nodes/:node/qemu/:vmid/start', createGuestActionRoute('qemu', 'start'));

app.post('/api/nodes/:node/qemu/:vmid/stop', createGuestActionRoute('qemu', 'stop'));

// Serve the production React build when it exists (e.g. inside Docker).
app.use(express.static(BUILD_PATH));
app.get('*', serveClientApp);

/**
 * Attempts an initial Proxmox login and then starts the HTTP server.
 *
 * A failed login is logged but not fatal, because each request logs in again when needed.
 *
 * @returns {Promise<void>} Resolves once the server has been told to listen on `PORT`.
 */
async function startServer() {
  try {
    await authenticate();
  } catch (error) {
    console.error('[proxmox] Initial authentication failed:', error.message);
    console.error('Server will keep running and retry authentication on the first request.');
  }

  app.listen(PORT, () => {
    console.log(`Proxmox dashboard API listening on port ${PORT}`);
  });
}

// Only listen when run directly, so that tests can import the app.
if (require.main === module) {
  startServer().catch((error) => {
    console.error('Failed to start the dashboard server:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { app };
