const assert = require('node:assert/strict');
const { after, before, beforeEach, mock, test } = require('node:test');
const axios = require('axios');

// Explicit values take precedence over .env, so the tests never use real credentials.
Object.assign(process.env, {
  PROXMOX_HOST: 'proxmox.invalid',
  PROXMOX_PORT: '8006',
  PROXMOX_USER: 'test@pam',
  PROXMOX_PASSWORD: 'test-password',
});

const proxmoxLogin = mock.fn();
const proxmoxRequest = mock.fn();
mock.method(axios, 'create', () => ({ post: proxmoxLogin, request: proxmoxRequest }));

// Loaded after the stub above, because server.js creates its Proxmox client on import.
const { app } = require('./server');

let server;
let baseUrl;

/**
 * Sends a request to the dashboard API under test.
 *
 * @param {string} method - HTTP method.
 * @param {string} path - Request path, sent without further encoding.
 * @returns {Promise<{ status: number, body: unknown }>} Response status and parsed JSON body.
 */
async function callApi(method, path) {
  const response = await fetch(`${baseUrl}${path}`, { method });
  return { status: response.status, body: await response.json() };
}

before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => {
    server.once('listening', resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
});

beforeEach(() => {
  mock.method(console, 'log', () => {});
  mock.method(console, 'error', () => {});
  proxmoxLogin.mock.resetCalls();
  proxmoxLogin.mock.mockImplementation(async () => ({
    data: { data: { ticket: 'ticket', CSRFPreventionToken: 'csrf' } },
  }));
  proxmoxRequest.mock.resetCalls();
  proxmoxRequest.mock.mockImplementation(async () => ({ data: { data: 'result' } }));
});

test('forwards guest actions with the ticket and CSRF token', async () => {
  const { status, body } = await callApi('POST', '/api/nodes/pve1/qemu/101/start');

  assert.equal(status, 200);
  assert.equal(body, 'result');
  const [requestConfig] = proxmoxRequest.mock.calls[0].arguments;
  assert.equal(requestConfig.method, 'post');
  assert.equal(requestConfig.url, '/nodes/pve1/qemu/101/status/start');
  assert.deepEqual(requestConfig.headers, {
    Cookie: 'PVEAuthCookie=ticket',
    CSRFPreventionToken: 'csrf',
  });
});

test('lists only guests of the requested type and node', async () => {
  proxmoxRequest.mock.mockImplementation(async () => ({
    data: {
      data: [
        { type: 'qemu', node: 'pve1', vmid: 101, maxcpu: 4 },
        { type: 'qemu', node: 'pve2', vmid: 102, maxcpu: 2 },
        { type: 'lxc', node: 'pve1', vmid: 120, maxcpu: 1 },
      ],
    },
  }));

  const virtualMachines = await callApi('GET', '/api/nodes/pve1/vms');
  const containers = await callApi('GET', '/api/nodes/pve1/lxc');

  assert.deepEqual(virtualMachines.body, [
    { type: 'qemu', node: 'pve1', vmid: 101, maxcpu: 4, cpus: 4 },
  ]);
  assert.deepEqual(containers.body, [{ type: 'lxc', node: 'pve1', vmid: 120, maxcpu: 1 }]);
});

test('logs in again and retries once when the ticket is rejected', async () => {
  proxmoxRequest.mock.mockImplementationOnce(async () => {
    throw Object.assign(new Error('unauthorized'), { response: { status: 401 } });
  });

  const { status } = await callApi('GET', '/api/nodes');

  assert.equal(status, 200);
  assert.equal(proxmoxRequest.mock.callCount(), 2);
  assert.ok(proxmoxLogin.mock.callCount() >= 1);
});

test('refuses to stop the dashboard container', async () => {
  const { status } = await callApi('POST', '/api/nodes/pve1/lxc/120/stop');

  assert.equal(status, 403);
  assert.equal(proxmoxRequest.mock.callCount(), 0);
});

test('rejects path parameters that would reach another Proxmox endpoint', async () => {
  const maliciousRequests = [
    ['POST', '/api/nodes/pve1/lxc/120%2Fstatus%2Fstop%3Fx=/stop'],
    ['POST', '/api/nodes/pve1/lxc/0120/stop'],
    ['POST', '/api/nodes/pve1/lxc/120%0A/stop'],
    ['GET', '/api/nodes/..%2Faccess%2Fusers%3F'],
    ['GET', '/api/nodes/pve1%0A'],
  ];

  for (const [method, path] of maliciousRequests) {
    const { status } = await callApi(method, path);
    assert.equal(status, 400, `${method} ${path}`);
  }
  assert.equal(proxmoxRequest.mock.callCount(), 0);
});

test('passes Proxmox error responses through', async () => {
  proxmoxRequest.mock.mockImplementation(async () => {
    throw Object.assign(new Error('failed'), {
      response: { status: 595, data: { errors: 'no route' } },
    });
  });

  const { status, body } = await callApi('GET', '/api/nodes');

  assert.equal(status, 595);
  assert.deepEqual(body, { error: { errors: 'no route' } });
});

test('does not expose internal addresses when Proxmox is unreachable', async () => {
  proxmoxRequest.mock.mockImplementation(async () => {
    throw new Error('connect ECONNREFUSED 10.9.9.9:8006');
  });

  const { status, body } = await callApi('GET', '/api/nodes');

  assert.equal(status, 500);
  assert.doesNotMatch(body.error, /10\.9\.9\.9/);
});
