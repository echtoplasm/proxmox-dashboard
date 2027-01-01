import { useEffect, useState } from 'react';

/**
 * @template Resource
 * @typedef {object} PolledResource
 * @property {Resource | null} data - Most recent successful result; kept when a refresh fails.
 * @property {string | null} error - Message of the latest failure, cleared by the next success.
 * @property {boolean} loading - True until the first request settles.
 */

/**
 * Loads a resource when the component mounts and refreshes it at a fixed interval.
 *
 * Failures are returned and also logged, since callers may keep showing older data.
 *
 * @template Resource
 * @param {() => Promise<Resource>} fetchResource - Loads the resource. Must keep the same identity
 *   between renders, because a new function restarts polling.
 * @param {number} intervalMs - Delay between refreshes, in milliseconds.
 * @returns {PolledResource<Resource>} Current state of the resource.
 */
function usePolledResource(fetchResource, intervalMs) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let isCancelled = false;

    /**
     * Loads the resource once and stores the outcome, unless the component has unmounted.
     *
     * @returns {Promise<void>} Always resolves; failures are stored in `error`.
     */
    async function refreshResource() {
      try {
        const nextData = await fetchResource();
        if (!isCancelled) {
          setData(nextData);
          setError(null);
        }
      } catch (requestError) {
        console.error('Failed to refresh dashboard data:', requestError);
        if (!isCancelled) setError(requestError.message);
      } finally {
        if (!isCancelled) setLoading(false);
      }
    }

    refreshResource();
    const refreshTimer = setInterval(refreshResource, intervalMs);
    return () => {
      isCancelled = true;
      clearInterval(refreshTimer);
    };
  }, [fetchResource, intervalMs]);

  return { data, error, loading };
}

export default usePolledResource;
