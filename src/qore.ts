import { getQorexNative, hasCapability, qorexSignAndBroadcast, type QorexSignAndBroadcastRequest, type QorexSignAndBroadcastResult } from "@qorechain/qorex-types";
import { MsgSend } from "cosmjs-types/cosmos/bank/v1beta1/tx";

export const TESTNET_CHAIN = "qorechain-diana";
export const MEMO_PREFIX = "cuecheck:v1:";
export const TESTNET_TX_LOOKUP = "https://api-testnet.qore.host/cosmos/tx/v1beta1/txs/";
const HYBRID_SIG_TYPE_URL = "/qorechain.pqc.v1.PQCHybridSignature";

export function assertDigest(hash: string): void {
  if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error("The receipt must contain a valid SHA-256 manifest hash.");
}

export function buildAnchorRequest(address: string, manifestHash: string): QorexSignAndBroadcastRequest {
  assertDigest(manifestHash);
  if (!/^qor1[ac-hj-np-z02-9]{38}$/.test(address)) throw new Error("Connect a QoreX native testnet address (qor1…).");
  return {
    chainId: TESTNET_CHAIN,
    messages: [{ typeUrl: "/cosmos.bank.v1beta1.MsgSend", value: Array.from(MsgSend.encode(MsgSend.fromPartial({ fromAddress: address, toAddress: address, amount: [{ denom: "uqor", amount: "1" }] })).finish()) }],
    memo: MEMO_PREFIX + manifestHash,
    gasLimit: 400000,
  };
}

export async function connectWallet(): Promise<string> {
  const native = getQorexNative();
  if (!native) throw new Error("Open this page in QoreX's in-app browser, or install the QoreX browser extension. Select Testnet first.");
  if (!hasCapability(native, "signAndBroadcast")) throw new Error("Update QoreX: this wallet does not expose hybrid signAndBroadcast.");
  await native.enable(TESTNET_CHAIN);
  const key = await native.getKey(TESTNET_CHAIN);
  buildAnchorRequest(key.bech32Address, "0".repeat(64));
  return key.bech32Address;
}

export async function anchorManifest(address: string, manifestHash: string): Promise<QorexSignAndBroadcastResult> {
  const native = getQorexNative();
  if (!native || !hasCapability(native, "signAndBroadcast")) throw new Error("A current QoreX wallet is required.");
  const key = await native.getKey(TESTNET_CHAIN);
  if (key.bech32Address !== address) throw new Error("Your wallet account changed. Connect again before anchoring.");
  const result = await qorexSignAndBroadcast(buildAnchorRequest(address, manifestHash), { native });
  if (result.code !== 0) throw new Error(`QoreChain refused the transaction (code ${result.code}).`);
  if (!/^[a-fA-F0-9]{64}$/.test(result.txHash)) throw new Error("The wallet returned an invalid transaction hash.");
  return result;
}

export interface ConfirmedAnchor { txHash: string; height: string; memo: string; manifestSha256: string; sender: string; hybridLayer: true; chainId: typeof TESTNET_CHAIN }

// Re-read the committed transaction; a wallet response alone is insufficient.
export function inspectCommittedTransaction(raw: unknown, hash: string, manifestHash: string, sender: string): ConfirmedAnchor {
  assertDigest(manifestHash);
  const item = raw as { tx?: { body?: { memo?: string; messages?: Record<string, unknown>[]; extension_options?: Record<string, unknown>[] } }; tx_response?: { txhash?: string; height?: string; code?: number } };
  const tx = item?.tx_response, body = item?.tx?.body;
  if (!tx || tx.code !== 0 || !tx.height || BigInt(tx.height) <= 0n || tx.txhash?.toLowerCase() !== hash.toLowerCase()) throw new Error("The receipt is not a successful committed transaction.");
  if (body?.memo !== MEMO_PREFIX + manifestHash) throw new Error("The committed memo does not match this delivery manifest.");
  const message = body.messages?.[0];
  const coins = message?.amount as { denom?: string; amount?: string }[] | undefined;
  if (body.messages?.length !== 1 || message?.["@type"] !== "/cosmos.bank.v1beta1.MsgSend" || message.from_address !== sender || message.to_address !== sender || coins?.length !== 1 || coins[0].denom !== "uqor" || coins[0].amount !== "1") throw new Error("The committed transaction is not the expected 1-uqor testnet self-transfer.");
  const extensions = body.extension_options || [];
  if (!extensions.some(ext => ext["@type"] === HYBRID_SIG_TYPE_URL && typeof ext.pqc_signature === "string" && ext.pqc_signature.length > 0)) throw new Error("The committed transaction does not expose a hybrid signature layer. Keep this receipt unverified.");
  return { txHash: hash.toUpperCase(), height: tx.height, memo: body.memo, manifestSha256: manifestHash, sender, hybridLayer: true, chainId: TESTNET_CHAIN };
}

export async function confirmAnchor(txHash: string, manifestHash: string, sender: string): Promise<ConfirmedAnchor> {
  if (!/^[a-fA-F0-9]{64}$/.test(txHash)) throw new Error("Invalid transaction hash.");
  // Keep the chain SDK off the local comparison path. No network is needed
  // until the user explicitly anchors or checks a receipt.
  const { createClient, getTx } = await import("@qorechain/sdk");
  const client = createClient({ network: "testnet", endpoints: { rest: new URL("/lcd", window.location.origin).toString() } });
  const block = await client.rest.get<{ block?: { header?: { chain_id?: string } } }>("/cosmos/base/tendermint/v1beta1/blocks/latest");
  if (block.block?.header?.chain_id !== TESTNET_CHAIN) throw new Error("The read endpoint is not QoreChain testnet. Verification stopped.");
  return inspectCommittedTransaction(await getTx(client.rest, txHash), txHash, manifestHash, sender);
}
