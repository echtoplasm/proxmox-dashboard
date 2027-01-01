import React from 'react';
import GuestManager from './GuestManager';

/**
 * Lists the virtual machines of a node with start and stop controls.
 *
 * @param {object} props - Component props.
 * @param {string} [props.nodeName] - Node to lock the manager to; omit it to show a node picker.
 * @returns {React.ReactElement} The VM manager.
 */
function VMManager({ nodeName }) {
  return (
    <GuestManager
      nodeName={nodeName}
      guestType="qemu"
      title="VM Manager"
      guestLabel="VM"
      pluralLabel="VMs"
      emptyMessage="No VMs found on this node."
    />
  );
}

export default VMManager;
