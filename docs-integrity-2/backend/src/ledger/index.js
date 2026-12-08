'use strict';

const CODES = ['FORBIDDEN_ROLE', 'FORBIDDEN_SAME_ORG', 'NOT_FOUND', 'ALREADY_EXISTS', 'INVALID_STATE', 'INVALID_ARGUMENT', 'HASH_MISMATCH', 'CHUNK_INCOMPLETE'];

/** Bọc ledger để lỗi chaincode luôn mang thuộc tính .code (mock và gateway cùng một hành vi). */
function tagErrors(ledger) {
  const wrap = (fn) => async (...a) => {
    try {
      return await fn.apply(ledger, a);
    } catch (err) {
      if (err && !err.code) {
        const m = /^([A-Z_]+):/.exec(String(err.message || ''));
        if (m && CODES.includes(m[1])) err.code = m[1];
      }
      throw err;
    }
  };
  ledger.submit = wrap(ledger.submit);
  ledger.evaluate = wrap(ledger.evaluate);
  return ledger;
}

function createLedger(cfg) {
  if (cfg.ledgerMode === 'mock') {
    const { MockLedger } = require('./mock');
    return tagErrors(new MockLedger({ chaincodeName: cfg.chaincodeName, channelName: cfg.channelName }));
  }
  const { GatewayLedger } = require('./gateway');
  return tagErrors(new GatewayLedger(cfg));
}

module.exports = { createLedger, tagErrors };
