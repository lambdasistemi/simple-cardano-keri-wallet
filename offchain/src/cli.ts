#!/usr/bin/env node
import { usage } from "./usage.js";

const args = process.argv.slice(2);

if (args.length === 1 && args[0] === "--help") {
  process.stdout.write(usage);
} else {
  const command = args[0];
  if (command === "balance" || command === "pay") {
    process.stderr.write(`sckw ${command}: not available in this version\n\n`);
  }
  process.stderr.write(usage);
  process.exitCode = 2;
}
