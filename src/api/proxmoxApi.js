/**
 * @typedef {object} ProxmoxNode
 * @property {string} node - Node name.
 * @property {string} status - Node state, e.g. `online` or `offline`.
 * @property {number} [cpu] - CPU load as a fraction between 0 and 1.
 * @property {number} [maxcpu] - Number of CPU cores.
 * @property {number} [mem] - Memory in use, in bytes.
 * @property {number} [maxmem] - Total memory, in bytes.
 * @property {number} [disk] - Root disk space in use, in bytes.
 * @property {number} [maxdisk] - Total root disk space, in bytes.
 * @property {number} [uptime] - Seconds since the node booted.
 */

/**
 * @typedef {object} ProxmoxGuest
 * A virtual machine or container.
 * @property {number | string} vmid - Cluster-wide guest ID.
 * @property {string} [name] - Display name, when one is configured.
 * @property {string} status - Power state, e.g. `running` or `stopped`.
 * @property {number} [cpu] - CPU load as a fraction between 0 and 1.
 * @property {number} [mem] - Memory in use, in bytes.
 * @property {number} [maxmem] - Memory limit, in bytes.
 */

/**
 * @typedef {object} ClusterStatusItem
 * Either the cluster itself or one member node, distinguished by `type`.
 * @property {'cluster' | 'node'} type - Which kind of entry this is.
 * @property {string} name - Cluster or node name.
 * @property {string} [id] - Unique entry ID.
 * @property {number} [nodes] - Number of configured nodes (cluster entry only).
 * @property {number} [version] - Cluster configuration version (cluster entry only).
 * @property {number} [quorate] - 1 when the cluster has quorum (cluster entry only).
 * @property {string} [ip] - Node address (node entries only).
 * @property {number} [online] - 1 when the node is online (node entries only).
 */

/** @typedef {'qemu' | 'lxc'} GuestType */

/** @typedef {'start' | 'stop'} GuestAction */

/**
 * Path segment of the dashboard API that lists each type of guest.
 *
 * @type {Record<GuestType, string>}
 */
const GUEST_LIST_SEGMENTS = { qemu: 'vms', lxc: 'lxc' };

/**
 * Rejects responses that carry an HTTP error status.
 *
 * @param {Response} response - Response to check.
 * @returns {void}
 * @throws {Error} When the status is outside the 2xx range.
 */
function assertSuccessfulResponse(response) {
  if (!response.ok) {
    throw new Error(`Request failed (${response.status})`);
  }
}

/**
 * Loads JSON from the dashboard API.
 *
 * @param {string} path - API path, starting with `/api`.
 * @returns {Promise<any>} The parsed body; callers narrow it to the documented type.
 * @throws {Error} When the request fails, returns an error status, or is not valid JSON.
 */
async function fetchJson(path) {
  const response = await fetch(path);
  assertSuccessfulResponse(response);
  return response.json();
}

/**
 * Loads the cluster entry and its member nodes.
 *
 * @returns {Promise<ClusterStatusItem[]>} Cluster status entries.
 * @throws {Error} When the request fails.
 */
export async function fetchClusterStatus() {
  return fetchJson('/api/cluster/status');
}

/**
 * Loads every node with its current resource usage.
 *
 * @returns {Promise<ProxmoxNode[]>} Nodes, in no particular order.
 * @throws {Error} When the request fails.
 */
export async function fetchNodes() {
  return fetchJson('/api/nodes');
}

/**
 * Loads the guests of one type on a node.
 *
 * @param {string} nodeName - Node whose guests should be listed.
 * @param {GuestType} guestType - Kind of guest to list.
 * @returns {Promise<ProxmoxGuest[]>} Guests, in no particular order.
 * @throws {Error} When the request fails.
 */
export async function fetchGuests(nodeName, guestType) {
  return fetchJson(
    `/api/nodes/${encodeURIComponent(nodeName)}/${GUEST_LIST_SEGMENTS[guestType]}`
  );
}

/**
 * Asks Proxmox to change the power state of a guest.
 *
 * @param {string} nodeName - Node that hosts the guest.
 * @param {GuestType} guestType - Kind of guest.
 * @param {number | string} guestId - ID of the guest.
 * @param {GuestAction} action - Power action to perform.
 * @returns {Promise<void>} Resolves when Proxmox accepts the task, which may still be running.
 * @throws {Error} When the request fails or is refused.
 */
export async function requestGuestAction(nodeName, guestType, guestId, action) {
  const response = await fetch(
    `/api/nodes/${encodeURIComponent(nodeName)}/${guestType}/${guestId}/${action}`,
    { method: 'POST' }
  );
  assertSuccessfulResponse(response);
}
