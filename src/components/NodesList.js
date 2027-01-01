import React from 'react';
import { fetchNodes } from '../api/proxmoxApi';
import usePolledResource from '../hooks/usePolledResource';
import { formatBytes, formatUptime } from '../utils/formatters';

const REFRESH_INTERVAL_MS = 5000;
const WARNING_THRESHOLD_PERCENT = 70;
const DANGER_THRESHOLD_PERCENT = 90;

/**
 * Chooses the CSS modifier that colors a metric bar by how full it is.
 *
 * @param {number} percent - Usage between 0 and 100.
 * @returns {string} Modifier class, or an empty string for normal usage.
 */
function getBarClassName(percent) {
  if (percent >= DANGER_THRESHOLD_PERCENT) return 'danger';
  if (percent >= WARNING_THRESHOLD_PERCENT) return 'warn';
  return '';
}

/**
 * Shows a labelled usage bar.
 *
 * @param {object} props - Component props.
 * @param {string} props.label - Name of the metric.
 * @param {number} props.percent - Usage percentage; values outside 0 to 100 are clamped.
 * @param {string} props.detail - Text describing the exact usage.
 * @returns {React.ReactElement} The metric row.
 */
function MetricBar({ label, percent, detail }) {
  const clampedPercent = Math.min(100, Math.max(0, percent || 0));
  return (
    <div className="metric-row">
      <div className="metric-label-row">
        <span>{label}</span>
        <span>{detail}</span>
      </div>
      <div className="metric-bar-track">
        <div
          className={`metric-bar-fill ${getBarClassName(clampedPercent)}`}
          style={{ width: `${clampedPercent}%` }}
        />
      </div>
    </div>
  );
}

/**
 * Shows CPU, memory and disk usage per node, refreshed periodically.
 *
 * @param {object} props - Component props.
 * @param {string} [props.nodeName] - Only show this node; omit it to show every node.
 * @returns {React.ReactElement} The node list, or a loading or error message.
 */
function NodesList({ nodeName }) {
  const { data: nodes, error, loading } = usePolledResource(fetchNodes, REFRESH_INTERVAL_MS);

  if (loading) {
    return (
      <div className="state-message">
        <div className="spinner" />
        Loading nodes...
      </div>
    );
  }

  if (error) {
    return <div className="state-message error">Failed to load nodes: {error}</div>;
  }

  const visibleNodes = nodeName ? nodes.filter((node) => node.node === nodeName) : nodes;

  return (
    <div className="fade-in">
      <h2 className="panel-title">{nodeName ? 'Node Metrics' : 'Nodes'}</h2>
      <p className="panel-subtitle">Updates every 5 seconds</p>

      <div className="card-list">
        {visibleNodes.length === 0 && (
          <div className="state-message">
            {nodeName ? `Node "${nodeName}" not found.` : 'No nodes found.'}
          </div>
        )}
        {visibleNodes
          .slice()
          .sort((first, second) => first.node.localeCompare(second.node))
          .map((node) => {
            const cpuPercent = (node.cpu || 0) * 100;
            const memoryPercent = node.maxmem ? (node.mem / node.maxmem) * 100 : 0;
            const diskPercent = node.maxdisk ? (node.disk / node.maxdisk) * 100 : 0;
            const isOnline = node.status === 'online';

            return (
              <div className="card" key={node.node}>
                <div className="card-header">
                  <span className="card-title">{node.node}</span>
                  <span className={`badge ${isOnline ? 'badge-online' : 'badge-offline'}`}>
                    {node.status}
                  </span>
                </div>
                <div className="card-subtitle" style={{ marginBottom: 12 }}>
                  Uptime: {formatUptime(node.uptime)}
                </div>

                <MetricBar
                  label="CPU"
                  percent={cpuPercent}
                  detail={`${cpuPercent.toFixed(0)}% of ${node.maxcpu || '?'} cores`}
                />
                <MetricBar
                  label="Memory"
                  percent={memoryPercent}
                  detail={`${formatBytes(node.mem)} / ${formatBytes(node.maxmem)}`}
                />
                <MetricBar
                  label="Disk"
                  percent={diskPercent}
                  detail={`${formatBytes(node.disk)} / ${formatBytes(node.maxdisk)}`}
                />
              </div>
            );
          })}
      </div>
    </div>
  );
}

export default NodesList;
