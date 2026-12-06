'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { decodeBlock, headerHash } = require('../src/ledger/block-decoder');

let protos = null;
let protosPath = null;
for (const p of ['@hyperledger/fabric-protos', '../../daemon/node_modules/@hyperledger/fabric-protos']) {
  try { protos = require(p); protosPath = require.resolve(p); break; } catch { /* try next */ }
}

test('block decoder reads number, hashes, tx id, creator MSP and validation code from a Fabric block', { skip: !protos && 'fabric-protos not installed' }, () => {
  const { common, msp } = protos;
  const { Timestamp } = require(require.resolve('google-protobuf/google/protobuf/timestamp_pb', { paths: [protosPath] }));
  const sid = new msp.SerializedIdentity(); sid.setMspid('Org2MSP'); sid.setIdBytes(new Uint8Array([1]));
  const sh = new common.SignatureHeader(); sh.setCreator(sid.serializeBinary());
  const ch = new common.ChannelHeader(); ch.setType(3); ch.setTxId('tx-abc-123456'); const ts = new Timestamp(); ts.setSeconds(1796000000); ch.setTimestamp(ts);
  const h = new common.Header(); h.setChannelHeader(ch.serializeBinary()); h.setSignatureHeader(sh.serializeBinary());
  const pl = new common.Payload(); pl.setHeader(h);
  const env = new common.Envelope(); env.setPayload(pl.serializeBinary());
  const block = new common.Block();
  const hd = new common.BlockHeader(); hd.setNumber(9); hd.setPreviousHash(new Uint8Array(32).fill(7)); hd.setDataHash(new Uint8Array(32).fill(8)); block.setHeader(hd);
  const bd = new common.BlockData(); bd.setDataList([env.serializeBinary()]); block.setData(bd);
  const md = new common.BlockMetadata(); md.setMetadataList([new Uint8Array(), new Uint8Array(), new Uint8Array([11])]); block.setMetadata(md);
  const d = decodeBlock(block.serializeBinary(), protos);
  assert.equal(d.number, 9);
  assert.equal(d.previousHash, '07'.repeat(32));
  assert.equal(d.txs[0].txId, 'tx-abc-123456');
  assert.equal(d.txs[0].creatorMsp, 'Org2MSP');
  assert.equal(d.txs[0].validationCode, 'MVCC_READ_CONFLICT');
  assert.equal(d.hash, headerHash(9, new Uint8Array(32).fill(7), new Uint8Array(32).fill(8)));
  assert.equal(d.hash.length, 64);
});
