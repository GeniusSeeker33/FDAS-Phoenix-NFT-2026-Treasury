import "dotenv/config";
import {
  Client,
  PrivateKey,
  AccountId,
  TokenMintTransaction,
  TokenId,
  Hbar,
  TransactionId,
  TokenInfoQuery,
} from "@hashgraph/sdk";

function mustEnv(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env var: ${name}`);
  return v.trim();
}

function parsePrivateKey(s) {
  const key = s.trim();
  if (/^30[0-9a-f]{2}/i.test(key)) return PrivateKey.fromStringDer(key);
  if (/^(0x)?[0-9a-f]{64}$/i.test(key)) return PrivateKey.fromStringECDSA(key);
  return PrivateKey.fromString(key);
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function isTransient(msg) {
  return (
    msg.includes("BUSY") ||
    msg.includes("TIMEOUT") ||
    msg.includes("UNAVAILABLE") ||
    msg.includes("Grpc") ||
    msg.includes("max attempts") ||
    msg.includes("TRANSACTION_EXPIRED") ||
    msg.includes("Received HTTP status code 503")
  );
}

async function getTotalSupply(client, tokenId) {
  const info = await new TokenInfoQuery().setTokenId(tokenId).execute(client);
  // totalSupply is Long in many SDK versions
  const n = typeof info.totalSupply?.toNumber === "function"
    ? info.totalSupply.toNumber()
    : Number(info.totalSupply);
  return n;
}

function buildMetadataUris(metadataCid, startIndexInclusive, endIndexInclusive) {
  // start/end are 1-based indexes for your JSON files
  const metadata = [];
  for (let i = startIndexInclusive; i <= endIndexInclusive; i++) {
    const file = `FDAS_Phoenix_WarPony_${pad2(i)}.json`;
    const uri = `ipfs://${metadataCid}/${file}`;
    metadata.push(Buffer.from(uri));
  }
  return metadata;
}

async function mintBatch({ client, operatorId, treasuryKey, tokenId, metadataBuffers, maxTries = 10 }) {
  for (let attempt = 1; attempt <= maxTries; attempt++) {
    try {
      const tx = new TokenMintTransaction()
        .setTokenId(tokenId)
        .setMetadata(metadataBuffers)
        .setTransactionId(TransactionId.generate(operatorId))
        .setMaxTransactionFee(new Hbar(25));

      const signed = await tx.freezeWith(client).sign(treasuryKey);
      const submit = await signed.execute(client);
      const receipt = await submit.getReceipt(client);

      console.log("✅ Batch minted. Status:", receipt.status.toString());
      if (receipt.serials?.length) {
        console.log("Serials:", receipt.serials.map((s) => s.toString()).join(", "));
      }
      return receipt;
    } catch (e) {
      const msg = String(e?.message || e);
      if (!isTransient(msg)) throw e;

      const wait = 1500 * attempt;
      console.log(`⚠️ Transient error (batch try ${attempt}/${maxTries}): ${msg}`);
      console.log(`↻ Recreating tx and retrying in ${wait}ms...`);
      await sleep(wait);
    }
  }
  throw new Error("Batch retries exhausted due to network BUSY/UNAVAILABLE. Try again shortly.");
}

async function main() {
  const network = mustEnv("HEDERA_NETWORK"); // "mainnet" or "testnet"
  const operatorId = AccountId.fromString(mustEnv("OPERATOR_ID"));
  const operatorKey = parsePrivateKey(mustEnv("OPERATOR_KEY"));
  const treasuryKey = parsePrivateKey(mustEnv("TREASURY_KEY"));

  const client = network === "mainnet" ? Client.forMainnet() : Client.forTestnet();
  client.setOperator(operatorId, operatorKey);

  // (Optional) If supported by your SDK, these can help reduce “max attempts” pain.
  // Safe to keep; if not supported they’ll just throw and we ignore.
  try { client.setMaxAttempts(20); } catch {}
  try { client.setRequestTimeout(120000); } catch {}

  const TOKEN_ID = TokenId.fromString("0.0.10244983");
  const METADATA_CID = "bafybeig4grfcel44amqkgl34m64tyf7ijziemqeiirn5bsbzgbt44fmkqi";
  const TOTAL = 30;
  const BATCH_SIZE = 5;

  console.log("Using network:", network);
  console.log("Token:", TOKEN_ID.toString());
  console.log("Metadata CID:", METADATA_CID);

  // Safety: detect how many already minted
  let supply = await getTotalSupply(client, TOKEN_ID);
  console.log("Current totalSupply:", supply);

  if (supply >= TOTAL) {
    console.log("✅ Nothing to mint. Total supply already", supply);
    return;
  }

  while (supply < TOTAL) {
    const nextIndex = supply + 1; // 1-based file number to mint next
    const remaining = TOTAL - supply;
    const countThisBatch = Math.min(BATCH_SIZE, remaining);
    const endIndex = nextIndex + countThisBatch - 1;

    console.log(`\nMinting metadata files #${pad2(nextIndex)} to #${pad2(endIndex)}...`);

    const metadataBuffers = buildMetadataUris(METADATA_CID, nextIndex, endIndex);

    await mintBatch({
      client,
      operatorId,
      treasuryKey,
      tokenId: TOKEN_ID,
      metadataBuffers,
      maxTries: 10,
    });

    // Refresh supply after each successful batch
    supply = await getTotalSupply(client, TOKEN_ID);
    console.log("Updated totalSupply:", supply);
  }

  console.log("\n🎉 DONE. Total supply is now 30.");
}

main().catch((e) => {
  console.error("❌ ERROR:", e?.message || e);
  process.exit(1);
});




