import React from 'react';
import GuestManager from './GuestManager';

// Containers that must never be stopped: CT 120 runs the dashboard itself.
// The server enforces this too; keep in sync with DASHBOARD_CONTAINER_ID in server.js.
const PROTECTED_CONTAINER_IDS = new Set([120]);

/**
 * Lists the containers of a node with start and stop controls.
 *
 * @param {object} props - Component props.
 * @param {string} [props.nodeName] - Node to lock the manager to; omit it to show a node picker.
 * @returns {React.ReactElement} The container manager.
 */
function ContainerManager({ nodeName }) {
  return (
    <GuestManager
      nodeName={nodeName}
      guestType="lxc"
      title="Containers"
      guestLabel="CT"
      pluralLabel="containers"
      emptyMessage="No containers on this node."
      protectedGuestIds={PROTECTED_CONTAINER_IDS}
      protectedReason="This container runs the dashboard"
    />
  );
}

export default ContainerManager;
