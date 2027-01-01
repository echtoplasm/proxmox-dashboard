import React, { useCallback, useEffect, useRef, useState } from 'react';
import { fetchGuests, fetchNodes, requestGuestAction } from '../api/proxmoxApi';
import GuestCard from './GuestCard';

/** @typedef {import('../api/proxmoxApi').ProxmoxGuest} ProxmoxGuest */
/** @typedef {import('../api/proxmoxApi').GuestType} GuestType */
/** @typedef {import('../api/proxmoxApi').GuestAction} GuestAction */

const REFRESH_INTERVAL_MS = 5000;

/**
 * @typedef {object} PendingGuestAction
 * @property {ProxmoxGuest['vmid']} guestId - Guest the action applies to.
 * @property {GuestAction} action - Action in progress.
 */

/**
 * Lists one type of guest on a node and lets the user start and stop them.
 *
 * The list refreshes periodically and after every action.
 *
 * @param {object} props - Component props.
 * @param {string} [props.nodeName] - Node to lock the manager to; omit it to show a node picker.
 * @param {GuestType} props.guestType - Kind of guest to manage.
 * @param {string} props.title - Panel heading.
 * @param {string} props.guestLabel - Short label that precedes a guest ID, e.g. `VM`.
 * @param {string} props.pluralLabel - Plural noun used in loading and error messages.
 * @param {string} props.emptyMessage - Text shown when the node has no such guests.
 * @param {Set<number>} [props.protectedGuestIds] - IDs of guests that may not be stopped.
 * @param {string} [props.protectedReason] - Explanation shown for protected guests. Required
 *   when `protectedGuestIds` is given.
 * @returns {React.ReactElement} The manager panel.
 */
function GuestManager({
  nodeName,
  guestType,
  title,
  guestLabel,
  pluralLabel,
  emptyMessage,
  protectedGuestIds,
  protectedReason,
}) {
  const [nodes, setNodes] = useState([]);
  const [pickedNode, setPickedNode] = useState(null);
  const selectedNode = nodeName || pickedNode;
  const currentNodeRef = useRef(selectedNode);
  currentNodeRef.current = selectedNode;
  const [guests, setGuests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [pendingAction, setPendingAction] = useState(
    /** @type {PendingGuestAction | null} */ (null)
  );

  useEffect(() => {
    if (nodeName) return;

    /**
     * Fills the node picker and selects its first node.
     *
     * @returns {Promise<void>} Always resolves; failures are shown in the panel.
     */
    async function loadNodePicker() {
      try {
        const availableNodes = await fetchNodes();
        setNodes(availableNodes);
        if (availableNodes.length > 0) setPickedNode(availableNodes[0].node);
      } catch (requestError) {
        setError(`Failed to load nodes: ${requestError.message}`);
        setLoading(false);
      }
    }

    loadNodePicker();
  }, [nodeName]);

  const refreshGuests = useCallback(async () => {
    if (!selectedNode) return;

    /**
     * Tells whether the node has changed since this refresh began. Such responses are dropped, so
     * guests of the previous node are never shown (or acted on) under the new one.
     *
     * @returns {boolean} True when the response must be ignored.
     */
    const isStale = () => currentNodeRef.current !== selectedNode;

    try {
      const nextGuests = await fetchGuests(selectedNode, guestType);
      if (isStale()) return;
      setGuests(nextGuests);
      setError(null);
    } catch (requestError) {
      if (!isStale()) setError(`Failed to load ${pluralLabel}: ${requestError.message}`);
    } finally {
      if (!isStale()) setLoading(false);
    }
  }, [selectedNode, guestType, pluralLabel]);

  useEffect(() => {
    setLoading(true);
    refreshGuests();
    const refreshTimer = setInterval(refreshGuests, REFRESH_INTERVAL_MS);
    return () => clearInterval(refreshTimer);
  }, [refreshGuests]);

  /**
   * Performs a power action on a guest and then refreshes the list.
   *
   * @param {ProxmoxGuest['vmid']} guestId - Guest to act on.
   * @param {GuestAction} action - Power action to perform.
   * @returns {Promise<void>} Always resolves; failures are shown in the panel.
   */
  async function handleGuestAction(guestId, action) {
    setPendingAction({ guestId, action });
    try {
      await requestGuestAction(selectedNode, guestType, guestId, action);
      await refreshGuests();
    } catch (requestError) {
      setError(`Failed to ${action} ${guestLabel} ${guestId}: ${requestError.message}`);
    } finally {
      setPendingAction(null);
    }
  }

  return (
    <div className="fade-in">
      <h2 className="panel-title">{title}</h2>

      {!nodeName && (
        <div className="node-selector">
          {nodes.map((node) => (
            <button
              key={node.node}
              className={`node-chip ${selectedNode === node.node ? 'active' : ''}`}
              onClick={() => setPickedNode(node.node)}
            >
              {node.node}
            </button>
          ))}
        </div>
      )}

      {loading && (
        <div className="state-message">
          <div className="spinner" />
          Loading {pluralLabel}...
        </div>
      )}

      {!loading && error && <div className="state-message error">{error}</div>}

      {!loading && !error && (
        <div className="card-list">
          {guests.length === 0 && <div className="state-message">{emptyMessage}</div>}
          {guests
            .slice()
            .sort((first, second) => Number(first.vmid) - Number(second.vmid))
            .map((guest) => (
              <GuestCard
                key={guest.vmid}
                guest={guest}
                displayName={guest.name || `${guestLabel} ${guest.vmid}`}
                pendingAction={
                  pendingAction?.guestId === guest.vmid ? pendingAction.action : null
                }
                protectedReason={
                  protectedGuestIds?.has(Number(guest.vmid)) ? protectedReason : undefined
                }
                onAction={(action) => handleGuestAction(guest.vmid, action)}
              />
            ))}
        </div>
      )}
    </div>
  );
}

export default GuestManager;
