const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];
const BYTES_PER_UNIT_STEP = 1024;

const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 60 * SECONDS_PER_MINUTE;
const SECONDS_PER_DAY = 24 * SECONDS_PER_HOUR;

const MISSING_VALUE = '—';

/**
 * Formats a byte count using the largest fitting binary unit, up to terabytes.
 *
 * @param {number | null | undefined} bytes - Number of bytes.
 * @returns {string} Value with one decimal and its unit, or a dash when there is no value.
 */
export function formatBytes(bytes) {
  if (!bytes && bytes !== 0) return MISSING_VALUE;

  let value = bytes;
  let unitIndex = 0;
  while (value >= BYTES_PER_UNIT_STEP && unitIndex < BYTE_UNITS.length - 1) {
    value /= BYTES_PER_UNIT_STEP;
    unitIndex += 1;
  }
  return `${value.toFixed(1)} ${BYTE_UNITS[unitIndex]}`;
}

/**
 * Formats a duration as days and hours, or as hours and minutes when under a day.
 *
 * @param {number | null | undefined} seconds - Duration in seconds.
 * @returns {string} Formatted duration, or a dash when it is zero or missing.
 */
export function formatUptime(seconds) {
  if (!seconds) return MISSING_VALUE;

  const days = Math.floor(seconds / SECONDS_PER_DAY);
  const hours = Math.floor((seconds % SECONDS_PER_DAY) / SECONDS_PER_HOUR);
  if (days > 0) return `${days}d ${hours}h`;

  const minutes = Math.floor((seconds % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE);
  return `${hours}h ${minutes}m`;
}
