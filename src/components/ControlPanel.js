import React from 'react';
import { Server } from 'lucide-react';
import { fetchNodes } from '../api/proxmoxApi';
import usePolledResource from '../hooks/usePolledResource';

const REFRESH_INTERVAL_MS = 5000;

/**
 * Touch screen view: one large button per node, with a live status dot.
 *
 * The last known nodes stay usable when a refresh fails, so the error is only displayed when
 * there is nothing else to show.
 *
 * @param {object} props - Component props.
 * @param {string | null} props.selectedNode - Name of the currently selected node, if any.
 * @param {(nodeName: string) => void} props.onSelectNode - Called with the name of a tapped node.
 * @returns {React.ReactElement} The control panel.
 */
function ControlPanel({ selectedNode, onSelectNode }) {
  const { data: nodes, error, loading } = usePolledResource(fetchNodes, REFRESH_INTERVAL_MS);

  return (
    <div className="control-panel">
      <main className="control-panel-content">
        {loading && (
          <div className="state-message">
            <div className="spinner" />
            Loading nodes...
          </div>
        )}

        {!loading && error && !nodes && (
          <div className="state-message error">Failed to load nodes: {error}</div>
        )}

        {nodes && (
          <div className="node-grid fade-in">
            {nodes
              .slice()
              .sort((first, second) => first.node.localeCompare(second.node))
              .map(node => {
                const isOnline = node.status === 'online';
                const isSelected = node.node === selectedNode;

                return (
                  <button
                    key={node.node}
                    className={`node-button ${isSelected ? 'selected' : ''}`}
                    aria-pressed={isSelected}
                    onClick={() => onSelectNode(node.node)}
                  >
                    <span
                      className={`status-dot ${isOnline ? 'online' : 'offline'}`}
                      title={node.status}
                    />
                    <span className="node-button-icon">
                      <Server size={48} strokeWidth={1.75} aria-hidden="true" />
                    </span>
                    <span className="node-button-name">{node.node}</span>
                  </button>
                );
              })}
          </div>
        )}
      </main>
    </div>
  );
}

export default ControlPanel;
