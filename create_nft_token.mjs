import "dotenv/config";
import {
  Client,
  PrivateKey,
  AccountId,
  TokenCreateTransaction,
  TokenType,
  TokenSupplyType,
  Hbar,
} from "@hashgraph/sdk";

function mustEnv(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env var: ${name}`);
  return v.trim();
}

function parsePrivateKey(s) {
  const key = s.trim();
  // DER-encoded private keys often start with 30..
  if (/^30[0-9a-f]{2}/i.test(key)) return PrivateKey.fromStringDer(key);
  // 64-hex (optionally 0x) ECDSA
  if (/^(0x)?[0-9a-f]{64}$/i.test(key)) return PrivateKey.fromStringECDSA(key);
  // fallback (works but may warn)
  return PrivateKey.fromString(key);
}

async function main() {
  const network = mustEnv("HEDERA_NETWORK"); // mainnet
  const operatorId = AccountId.fromString(mustEnv("OPERATOR_ID"));
  const operatorKey = parsePrivateKey(mustEnv("OPERATOR_KEY"));

  const treasuryId = AccountId.fromString(mustEnv("TREASURY_ID"));
  const treasuryKey = parsePrivateKey(mustEnv("TREASURY_KEY"));

  const client =
    network === "mainnet" ? Client.forMainnet() : Client.forTestnet();
  client.setOperator(operatorId, operatorKey);

  const tx = new TokenCreateTransaction()
    .setTokenName("FDAS Phoenix - Frozen Gold (Genesis)")
    .setTokenSymbol("FG2026")
    .setTokenMemo(
      "Genesis NFT collection for FDAS Phoenix Frozen Gold breeding rights & foal provenance"
    )
    .setTokenType(TokenType.NonFungibleUnique)
    .setDecimals(0)
    .setInitialSupply(0)
    .setSupplyType(TokenSupplyType.Finite)
    .setMaxSupply(30)
    .setTreasuryAccountId(treasuryId)
    .setAdminKey(treasuryKey.publicKey)
    .setSupplyKey(treasuryKey.publicKey)
    .setMaxTransactionFee(new Hbar(20));

  const signed = await tx.freezeWith(client).sign(treasuryKey);
  const submit = await signed.execute(client);
  const receipt = await submit.getReceipt(client);

  console.log("✅ TOKEN CREATED");
  console.log("Token ID:", receipt.tokenId.toString());
  console.log("Status:", receipt.status.toString());
}

main().catch((e) => {
  console.error("❌ ERROR:", e?.message || e);
  process.exit(1);
});
