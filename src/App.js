import React, { useEffect, useState } from 'react';
import './App.css';
import ControlPanel from './components/ControlPanel';
import DetailedDashboard from './components/DetailedDashboard';

// Must match the view breakpoint in App.css.
const MONITOR_QUERY = '(min-width: 1425px)';

const SELECTED_NODE_STORAGE_KEY = 'selectedNode';

/**
 * Tracks whether the viewport is wide enough for the external monitor layout.
 *
 * @returns {boolean} True while the monitor media query matches.
 */
function useIsMonitor() {
  const [isMonitor, setIsMonitor] = useState(() => window.matchMedia(MONITOR_QUERY).matches);

  useEffect(() => {
    const monitorQueryList = window.matchMedia(MONITOR_QUERY);

    /**
     * Stores the new match state after the viewport crosses the breakpoint.
     *
     * @param {MediaQueryListEvent} event - Change event carrying the new match state.
     * @returns {void}
     */
    const handleViewportChange = (event) => setIsMonitor(event.matches);

    monitorQueryList.addEventListener('change', handleViewportChange);
    return () => monitorQueryList.removeEventListener('change', handleViewportChange);
  }, []);

  return isMonitor;
}

/**
 * Root component: shows the touch control panel or the monitor dashboard, by viewport width.
 *
 * The selected node is kept in localStorage so that a selection made on the touch screen also
 * updates dashboards open in other windows of the same browser.
 *
 * @returns {React.ReactElement} The application.
 */
function App() {
  const isMonitor = useIsMonitor();
  const [selectedNode, setSelectedNode] = useState(
    () => localStorage.getItem(SELECTED_NODE_STORAGE_KEY) || null
  );

  useEffect(() => {
    if (selectedNode) {
      localStorage.setItem(SELECTED_NODE_STORAGE_KEY, selectedNode);
    }
  }, [selectedNode]);

  useEffect(() => {
    /**
     * Adopts a node selection made in another window.
     *
     * @param {StorageEvent} event - Storage change; unrelated keys and removals are ignored.
     * @returns {void}
     */
    const handleStorageChange = (event) => {
      if (event.key === SELECTED_NODE_STORAGE_KEY && event.newValue) {
        setSelectedNode(event.newValue);
      }
    };

    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, []);

  return (
    <div className="app">
      {isMonitor ? (
        <DetailedDashboard nodeName={selectedNode} />
      ) : (
        <ControlPanel selectedNode={selectedNode} onSelectNode={setSelectedNode} />
      )}
    </div>
  );
}

export default App;
