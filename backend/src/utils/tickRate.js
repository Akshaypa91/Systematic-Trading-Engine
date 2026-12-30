'use strict';

// Expire on reads too, since a quiet feed receives no writes.
module.exports = function createTickRate() {
  const timestamps = [];
  function expire(now) {
    while (timestamps.length && timestamps[0] <= now - 5000) timestamps.shift();
  }
  return {
    record(now) { expire(now); timestamps.push(now); },
    read(now = Date.now()) { expire(now); return timestamps.length / 5; },
  };
};
