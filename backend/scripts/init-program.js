#!/usr/bin/env node
// One-time setup after deploying programs/starstone: records which key may write reviews.
//
//   node scripts/init-program.js [ADMIN_PUBKEY]
//
// Signs with ANCHOR_WALLET, which must be the program's upgrade authority. ADMIN_PUBKEY defaults
// to that same wallet (the backend's signer). Safe to re-run: it does nothing if already set up.
import { getProgram, PROGRAM_ID, PublicKey } from "../config/solana/main.js";
import { configPda } from "../services/chainService.js";

const BPF_UPGRADEABLE_LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");

const program = getProgram();
const authority = program.provider.wallet.publicKey;
const admin = process.argv[2] ? new PublicKey(process.argv[2]) : authority;

const existing = await program.account.config.fetchNullable(configPda());
if (existing) {
  console.log(`Already initialized. Admin: ${existing.admin.toBase58()}`);
  process.exit(0);
}

const [programData] = PublicKey.findProgramAddressSync([PROGRAM_ID.toBuffer()], BPF_UPGRADEABLE_LOADER);
const signature = await program.methods
  .initialize(admin)
  .accountsPartial({ config: configPda(), authority, program: PROGRAM_ID, programData })
  .rpc();

console.log(`Initialized program ${PROGRAM_ID.toBase58()}`);
console.log(`  admin:     ${admin.toBase58()}`);
console.log(`  signature: ${signature}`);
