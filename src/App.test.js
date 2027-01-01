import React, { act } from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import ClusterStatus from './components/ClusterStatus';
import ContainerManager from './components/ContainerManager';
import VMManager from './components/VMManager';

const GIBIBYTE = 1024 ** 3;

const NODES = [
  { node: 'pve2', status: 'offline' },
  {
    node: 'pve1',
    status: 'online',
    cpu: 0.75,
    maxcpu: 8,
    mem: 4 * GIBIBYTE,
    maxmem: 8 * GIBIBYTE,
    disk: 95 * GIBIBYTE,
    maxdisk: 100 * GIBIBYTE,
    uptime: 90000,
  },
];

const DEFAULT_RESPONSES = {
  '/api/nodes': NODES,
  '/api/nodes/pve1/vms': [
    { vmid: 102, name: 'database', status: 'stopped' },
    { vmid: 101, name: 'web', status: 'running', cpu: 0.5, mem: GIBIBYTE, maxmem: 2 * GIBIBYTE },
  ],
  '/api/nodes/pve1/lxc': [
    { vmid: 121, status: 'running' },
    { vmid: 120, name: 'dashboard', status: 'running' },
  ],
  '/api/cluster/status': [
    { type: 'cluster', name: 'homelab', nodes: 2, version: 7, quorate: 1 },
    { type: 'node', id: 'node/pve1', name: 'pve1', ip: '10.0.0.1', online: 1 },
    { type: 'node', id: 'node/pve2', name: 'pve2', ip: '10.0.0.2', online: 0 },
  ],
};

let container;
let root;

/**
 * Replaces `fetch` with a stub that answers from a path-to-body map.
 *
 * @param {Object<string, unknown>} responses - JSON bodies keyed by request path; any path that
 *   is not listed is answered with HTTP 500.
 * @returns {void}
 */
function stubFetch(responses) {
  global.fetch = jest.fn(async (path) => ({
    ok: path in responses,
    status: path in responses ? 200 : 500,
    json: async () => responses[path],
  }));
}

/**
 * Replaces `matchMedia`, which jsdom does not implement.
 *
 * @param {boolean} matches - Whether the viewport should be reported as monitor-sized.
 * @returns {void}
 */
function stubViewport(matches) {
  window.matchMedia = () => ({
    matches,
    addEventListener: () => {},
    removeEventListener: () => {},
  });
}

/**
 * Renders an element into the test container and waits for its initial requests to settle.
 *
 * @param {React.ReactElement} element - Element to render.
 * @returns {Promise<void>} Resolves once pending effects and state updates are flushed.
 */
async function renderElement(element) {
  await act(async () => {
    root.render(element);
  });
}

/**
 * Finds a rendered button by its exact text.
 *
 * @param {string} text - Exact text content of the button.
 * @param {number} [position=0] - Zero-based position among the buttons with that text.
 * @returns {HTMLButtonElement | undefined} The button, or undefined when there is no match.
 */
function findButton(text, position = 0) {
  return [...container.querySelectorAll('button')].filter(
    (button) => button.textContent === text
  )[position];
}

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  jest.useFakeTimers();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  localStorage.clear();
  stubFetch(DEFAULT_RESPONSES);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = ReactDOM.createRoot(container);
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('App', () => {
  test('lists nodes alphabetically on the touch screen and persists the selection', async () => {
    stubViewport(false);
    await renderElement(<App />);

    const nodeButtons = [...container.querySelectorAll('.node-button')];
    expect(nodeButtons.map((button) => button.textContent)).toEqual(['pve1', 'pve2']);

    await act(async () => {
      nodeButtons[0].click();
    });
    expect(nodeButtons[0].getAttribute('aria-pressed')).toBe('true');
    expect(localStorage.getItem('selectedNode')).toBe('pve1');
  });

  test('keeps the last known nodes on the touch screen when a refresh fails', async () => {
    stubViewport(false);
    await renderElement(<App />);
    stubFetch({});
    await act(async () => {
      jest.advanceTimersByTime(5000);
    });
    expect(container.querySelectorAll('.node-button')).toHaveLength(2);
  });

  test('prompts for a node on the monitor and follows selections from other windows', async () => {
    stubViewport(true);
    await renderElement(<App />);
    expect(container.textContent).toContain('Select a node on the touch control panel.');

    await act(async () => {
      window.dispatchEvent(
        new StorageEvent('storage', { key: 'selectedNode', newValue: 'pve1' })
      );
    });
    expect(container.querySelector('h1').textContent).toBe('pve1');
    expect(container.textContent).toContain('Uptime: 1d 1h');
    expect(container.textContent).toContain('75% of 8 cores');
    expect(container.textContent).toContain('4.0 GB / 8.0 GB');
    expect(container.querySelectorAll('.metric-bar-fill.warn')).toHaveLength(1);
    expect(container.querySelectorAll('.metric-bar-fill.danger')).toHaveLength(1);
  });
});

describe('ClusterStatus', () => {
  test('summarises quorum and membership', async () => {
    await renderElement(<ClusterStatus />);
    expect(container.textContent).toContain('homelab');
    expect(container.textContent).toContain('Quorum OK');
    expect(
      [...container.querySelectorAll('.stat-value')].map((value) => value.textContent)
    ).toEqual(['2', '1', 'Yes']);
  });

  test('reports a failed request', async () => {
    stubFetch({});
    await renderElement(<ClusterStatus />);
    expect(container.textContent).toBe('Failed to load cluster status: Request failed (500)');
  });
});

describe('VMManager', () => {
  test('sorts VMs by ID and enables only the action that applies', async () => {
    await renderElement(<VMManager nodeName="pve1" />);
    expect(
      [...container.querySelectorAll('.card-title')].map((title) => title.textContent)
    ).toEqual(['web#101', 'database#102']);
    expect(container.textContent).toContain('CPU 50% · Mem 1.0 GB / 2.0 GB');
    expect(findButton('Start', 0).disabled).toBe(true);
    expect(findButton('Stop', 0).disabled).toBe(false);
    expect(findButton('Start', 1).disabled).toBe(false);
    expect(findButton('Stop', 1).disabled).toBe(true);
  });

  test('posts the stop action and then refreshes the list', async () => {
    stubFetch({ ...DEFAULT_RESPONSES, '/api/nodes/pve1/qemu/101/stop': 'UPID' });
    await renderElement(<VMManager nodeName="pve1" />);
    await act(async () => {
      findButton('Stop').click();
    });
    expect(fetch.mock.calls).toEqual([
      ['/api/nodes/pve1/vms'],
      ['/api/nodes/pve1/qemu/101/stop', { method: 'POST' }],
      ['/api/nodes/pve1/vms'],
    ]);
  });

  test('names the action and VM when an action fails', async () => {
    await renderElement(<VMManager nodeName="pve1" />);
    await act(async () => {
      findButton('Stop').click();
    });
    expect(container.textContent).toContain('Failed to stop VM 101: Request failed (500)');
  });

  test('selects the first node when none is given and allows switching', async () => {
    stubFetch({ ...DEFAULT_RESPONSES, '/api/nodes/pve2/vms': [] });
    await renderElement(<VMManager />);
    expect(container.querySelector('.node-chip.active').textContent).toBe('pve2');
    expect(container.textContent).toContain('No VMs found on this node.');
    await act(async () => {
      findButton('pve1').click();
    });
    expect(container.textContent).toContain('web#101');
  });

  test('ignores a response that arrives after the node has changed', async () => {
    let resolveSlowRequest;
    const slowRequest = new Promise((resolve) => {
      resolveSlowRequest = resolve;
    });
    global.fetch = jest.fn(async (path) => ({
      ok: true,
      status: 200,
      json: async () => (path === '/api/nodes/slow/vms' ? slowRequest : []),
    }));
    await renderElement(<VMManager nodeName="slow" />);
    await renderElement(<VMManager nodeName="pve1" />);
    await act(async () => {
      resolveSlowRequest([{ vmid: 900, name: 'wrong-node', status: 'running' }]);
    });
    expect(container.textContent).not.toContain('wrong-node');
  });
});

describe('ContainerManager', () => {
  test('protects the dashboard container from being stopped', async () => {
    await renderElement(<ContainerManager nodeName="pve1" />);
    expect(findButton('Protected').disabled).toBe(true);
    expect(findButton('Protected').title).toBe('This container runs the dashboard');
    expect(findButton('Stop').disabled).toBe(false);
    expect(container.textContent).toContain('CT 121#121');
  });

  test('reports a failed container request', async () => {
    stubFetch({});
    await renderElement(<ContainerManager nodeName="pve1" />);
    expect(container.textContent).toContain(
      'Failed to load containers: Request failed (500)'
    );
  });
});
