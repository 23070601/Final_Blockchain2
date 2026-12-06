'use strict';
/**
 * Giải mã khối Fabric (protobuf) trả về từ hệ thống chaincode qscc, dùng @hyperledger/fabric-protos.
 * Tách riêng thành hàm thuần để kiểm thử được bằng khối tự dựng.
 */
const crypto = require('crypto');

const hex = (u8) => Buffer.from(u8 || []).toString('hex');

// ---- ASN.1 DER tối giản để tính băm tiêu đề khối theo chuẩn Fabric: SHA256(SEQUENCE{INTEGER number, OCTET prev, OCTET data})
function derLen(n) {
  if (n < 0x80) return Buffer.from([n]);
  const bytes = [];
  while (n > 0) { bytes.unshift(n & 0xff); n >>= 8; }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}
const derWrap = (tag, body) => Buffer.concat([Buffer.from([tag]), derLen(body.length), body]);
function derInteger(n) {
  let b = [];
  let v = BigInt(n);
  if (v === 0n) b = [0];
  while (v > 0n) { b.unshift(Number(v & 0xffn)); v >>= 8n; }
  if (b[0] & 0x80) b.unshift(0);
  return derWrap(0x02, Buffer.from(b));
}
function headerHash(number, previousHash, dataHash) {
  const seq = derWrap(0x30, Buffer.concat([derInteger(number), derWrap(0x04, Buffer.from(previousHash)), derWrap(0x04, Buffer.from(dataHash))]));
  return crypto.createHash('sha256').update(seq).digest('hex');
}

const VALIDATION = { 0: 'VALID', 1: 'NIL_ENVELOPE', 2: 'BAD_PAYLOAD', 3: 'BAD_COMMON_HEADER', 4: 'BAD_CREATOR_SIGNATURE', 5: 'INVALID_ENDORSER_TRANSACTION', 6: 'INVALID_CONFIG_TRANSACTION', 7: 'UNSUPPORTED_TX_PAYLOAD', 8: 'BAD_PROPOSAL_TXID', 9: 'DUPLICATE_TXID', 10: 'ENDORSEMENT_POLICY_FAILURE', 11: 'MVCC_READ_CONFLICT', 12: 'PHANTOM_READ_CONFLICT', 13: 'UNKNOWN_TX_TYPE', 14: 'TARGET_CHAIN_NOT_FOUND', 15: 'MARSHAL_TX_ERROR', 16: 'NIL_TXACTION', 17: 'EXPIRED_CHAINCODE', 18: 'CHAINCODE_VERSION_CONFLICT', 19: 'BAD_HEADER_EXTENSION', 20: 'BAD_CHANNEL_HEADER', 21: 'BAD_RESPONSE_PAYLOAD', 22: 'BAD_RWSET', 23: 'ILLEGAL_WRITESET', 24: 'INVALID_WRITESET', 254: 'NOT_VALIDATED', 255: 'INVALID_OTHER_REASON' };

function tsToIso(ts) {
  if (!ts) return null;
  return new Date(Number(ts.getSeconds()) * 1000 + Math.floor(ts.getNanos() / 1e6)).toISOString();
}

function decodeBlock(bytes, protos = require('@hyperledger/fabric-protos')) {
  const { common, peer, msp } = protos;
  const block = common.Block.deserializeBinary(bytes);
  const header = block.getHeader();
  const number = Number(header.getNumber());
  const previousHash = header.getPreviousHash_asU8();
  const dataHash = header.getDataHash_asU8();
  const filter = (block.getMetadata() && block.getMetadata().getMetadataList()[2]) || new Uint8Array();
  const txs = [];
  block.getData().getDataList_asU8().forEach((envBytes, idx) => {
    const tx = { txId: null, validationCode: VALIDATION[filter[idx]] || 'UNKNOWN', function: null, creatorMsp: null, endorsers: [], timestamp: null, type: null };
    try {
      const env = common.Envelope.deserializeBinary(envBytes);
      const payload = common.Payload.deserializeBinary(env.getPayload_asU8());
      const ch = common.ChannelHeader.deserializeBinary(payload.getHeader().getChannelHeader_asU8());
      tx.txId = ch.getTxId() || null;
      tx.type = ch.getType();
      tx.timestamp = tsToIso(ch.getTimestamp());
      const sh = common.SignatureHeader.deserializeBinary(payload.getHeader().getSignatureHeader_asU8());
      tx.creatorMsp = msp.SerializedIdentity.deserializeBinary(sh.getCreator_asU8()).getMspid();
      if (tx.type === 3) { // ENDORSER_TRANSACTION
        const t = peer.Transaction.deserializeBinary(payload.getData_asU8());
        const action = t.getActionsList()[0];
        const ccPayload = peer.ChaincodeActionPayload.deserializeBinary(action.getPayload_asU8());
        tx.endorsers = ccPayload.getAction().getEndorsementsList().map((e) => msp.SerializedIdentity.deserializeBinary(e.getEndorser_asU8()).getMspid());
        const prp = peer.ProposalResponsePayload.deserializeBinary(ccPayload.getAction().getProposalResponsePayload_asU8());
        const cca = peer.ChaincodeAction.deserializeBinary(prp.getExtension_asU8());
        if (cca.getEvents_asU8().length) {
          const ev = peer.ChaincodeEvent.deserializeBinary(cca.getEvents_asU8());
          tx.eventName = ev.getEventName();
        }
        // Tên hàm: tham số đầu tiên của ChaincodeInvocationSpec trong ChaincodeProposalPayload
        const cpp = peer.ChaincodeProposalPayload.deserializeBinary(ccPayload.getChaincodeProposalPayload_asU8());
        const spec = peer.ChaincodeInvocationSpec.deserializeBinary(cpp.getInput_asU8());
        const argsList = spec.getChaincodeSpec().getInput().getArgsList_asU8();
        if (argsList.length) tx.function = Buffer.from(argsList[0]).toString('utf8');
      }
    } catch {
      // Giao dịch cấu hình hoặc cấu trúc không nhận dạng được: giữ các trường đã giải mã
    }
    txs.push(tx);
  });
  return {
    number,
    previousHash: hex(previousHash),
    dataHash: hex(dataHash),
    hash: headerHash(number, previousHash, dataHash),
    timestamp: txs.find((t) => t.timestamp)?.timestamp || null,
    txs
  };
}

function decodeChainInfo(bytes, protos = require('@hyperledger/fabric-protos')) {
  const info = protos.common.BlockchainInfo.deserializeBinary(bytes);
  return { height: Number(info.getHeight()), currentHash: hex(info.getCurrentblockhash_asU8()), previousHash: hex(info.getPreviousblockhash_asU8()) };
}

module.exports = { decodeBlock, decodeChainInfo, headerHash };
