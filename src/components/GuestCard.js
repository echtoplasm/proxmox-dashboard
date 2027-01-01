import React from 'react';
import { formatBytes } from '../utils/formatters';

/** @typedef {import('../api/proxmoxApi').ProxmoxGuest} ProxmoxGuest */
/** @typedef {import('../api/proxmoxApi').GuestAction} GuestAction */

/**
 * Chooses the text of a guest's stop button.
 *
 * @param {boolean} isProtected - Whether the guest may not be stopped from the dashboard.
 * @param {boolean} isStopping - Whether a stop request is in progress.
 * @returns {string} Button text.
 */
function getStopButtonLabel(isProtected, isStopping) {
  if (isProtected) return 'Protected';
  return isStopping ? 'Stopping…' : 'Stop';
}

/**
 * Shows the state of one virtual machine or container, with its power controls.
 *
 * @param {object} props - Component props.
 * @param {ProxmoxGuest} props.guest - Guest to display.
 * @param {string} props.displayName - Name shown as the card title.
 * @param {GuestAction | null} props.pendingAction - Action in progress for this guest, if any.
 * @param {string} [props.protectedReason] - Why the guest may not be stopped. Providing it
 *   disables the stop button and is shown as its tooltip.
 * @param {(action: GuestAction) => void} props.onAction - Called when a power button is pressed.
 * @returns {React.ReactElement} The card.
 */
function GuestCard({ guest, displayName, pendingAction, protectedReason, onAction }) {
  const isRunning = guest.status === 'running';
  const isProtected = Boolean(protectedReason);
  const isStarting = pendingAction === 'start';
  const isStopping = pendingAction === 'stop';

  return (
    <div className="card">
      <div className="card-header">
        <span className="card-title">
          {displayName}
          <span className="card-subtitle">#{guest.vmid}</span>
        </span>
        <span className={`badge ${isRunning ? 'badge-running' : 'badge-stopped'}`}>
          {guest.status}
        </span>
      </div>

      {isRunning && (
        <div className="card-subtitle" style={{ marginBottom: 6 }}>
          CPU {((guest.cpu || 0) * 100).toFixed(0)}% · Mem {formatBytes(guest.mem)} /{' '}
          {formatBytes(guest.maxmem)}
        </div>
      )}

      <div className="btn-row">
        <button
          className="btn btn-start"
          disabled={isRunning || isStarting}
          onClick={() => onAction('start')}
        >
          {isStarting ? 'Starting…' : 'Start'}
        </button>
        <button
          className="btn btn-stop"
          disabled={!isRunning || isStopping || isProtected}
          title={protectedReason}
          onClick={() => onAction('stop')}
        >
          {getStopButtonLabel(isProtected, isStopping)}
        </button>
      </div>
    </div>
  );
}

export default GuestCard;
