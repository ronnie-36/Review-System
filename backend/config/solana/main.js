import anchor from "@project-serum/anchor";
import fs from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import config from "../env.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const idl = JSON.parse(fs.readFileSync(join(__dirname, "idl.json"), "utf8"));

let program;

// Created on first use (instead of top-level await at import time) so the API can start
// and serve non-chain routes even if the RPC or wallet is unavailable.
export function getProgram() {
  if (!program) {
    const secret = JSON.parse(fs.readFileSync(config.ANCHOR_WALLET, "utf8"));
    const wallet = new anchor.Wallet(anchor.web3.Keypair.fromSecretKey(Uint8Array.from(secret)));
    const connection = new anchor.web3.Connection(config.ANCHOR_PROVIDER_URL, "confirmed");
    const provider = new anchor.AnchorProvider(connection, wallet, { commitment: "confirmed" });
    program = new anchor.Program(idl, new anchor.web3.PublicKey(config.SOLANA_PROGRAM_ID), provider);
  }
  return program;
}

export const { PublicKey, SystemProgram } = anchor.web3;
export const BN = anchor.BN;
