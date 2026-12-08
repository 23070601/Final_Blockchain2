'use strict';

class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const bad = (msg, details) => new AppError(400, 'BAD_REQUEST', msg, details);
const unauthorized = (msg = 'Missing or invalid credentials') => new AppError(401, 'UNAUTHORIZED', msg);
const forbidden = (msg = 'You do not have permission to perform this action') => new AppError(403, 'FORBIDDEN', msg);
const notFound = (msg = 'Not found') => new AppError(404, 'NOT_FOUND', msg);
const conflict = (msg) => new AppError(409, 'CONFLICT', msg);

const CHAINCODE_STATUS = {
  FORBIDDEN_ROLE: 403,
  FORBIDDEN_SAME_ORG: 403,
  NOT_FOUND: 404,
  ALREADY_EXISTS: 409,
  INVALID_STATE: 409,
  HASH_MISMATCH: 409,
  CHUNK_INCOMPLETE: 409,
  INVALID_ARGUMENT: 400,
  FABRIC_UNAVAILABLE: 503
};

// English messages for chaincode error codes (the raw chaincode text is kept in details.rawMessage)
const CHAINCODE_MESSAGE = {
  FORBIDDEN_ROLE: 'Rejected by the chaincode: your Fabric identity role is not allowed to perform this action',
  FORBIDDEN_SAME_ORG: 'Rejected by the chaincode (two-person rule): the approver must belong to a different organization than the proposer',
  NOT_FOUND: 'Rejected by the chaincode: the requested item does not exist on the ledger',
  ALREADY_EXISTS: 'Rejected by the chaincode: the item already exists',
  INVALID_STATE: 'Rejected by the chaincode: the item is not in a state that allows this action',
  HASH_MISMATCH: 'Rejected by the chaincode: the submitted hash does not match the recomputed hash',
  CHUNK_INCOMPLETE: 'Rejected by the chaincode: the uploaded chunks are incomplete',
  INVALID_ARGUMENT: 'Rejected by the chaincode: invalid argument',
  FABRIC_UNAVAILABLE: 'The Fabric network is currently unreachable'
};

function ledgerAppError(code, rawMessage) {
  return new AppError(CHAINCODE_STATUS[code], code === 'FABRIC_UNAVAILABLE' ? 'FABRIC_UNAVAILABLE' : 'CHAINCODE_REJECTED', CHAINCODE_MESSAGE[code], {
    chaincodeCode: code,
    rawMessage: String(rawMessage || '').replace(new RegExp(`^${code}:\\s*`), '')
  });
}

/** Convert chaincode/gateway errors into AppError with an English message and the original chaincode code. */
function fromLedgerError(err) {
  if (err instanceof AppError) return err;
  const code = err && err.code;
  if (code && CHAINCODE_STATUS[code]) return ledgerAppError(code, err.message);
  const m = err && /^(FORBIDDEN_ROLE|FORBIDDEN_SAME_ORG|NOT_FOUND|ALREADY_EXISTS|INVALID_STATE|HASH_MISMATCH|CHUNK_INCOMPLETE|INVALID_ARGUMENT):\s*(.*)$/s.exec(String(err.message || ''));
  if (m) return ledgerAppError(m[1], m[2]);
  return err;
}

module.exports = { AppError, bad, unauthorized, forbidden, notFound, conflict, fromLedgerError };
